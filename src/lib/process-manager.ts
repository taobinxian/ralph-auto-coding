import { spawn, ChildProcess } from "node:child_process";
import { v4 as uuidv4 } from "uuid";
import type { WebSocket } from "ws";
import type { TaskInfo, WsMessage } from "@/types";

interface InternalTask extends TaskInfo {
  process: ChildProcess;
  subscribers: Set<WebSocket>;
  outputBuffer: string[];
  exitCode: number | null;
}

const MAX_BUFFER_LINES = 1000;

class ProcessManager {
  private tasks = new Map<string, InternalTask>();

  start(projectPath: string, maxIterations?: number): string {
    const taskId = uuidv4();
    const args = ["--tool", "claude"];
    if (maxIterations !== undefined) {
      args.push(String(maxIterations));
    }

    const scriptPath = "scripts/ralph/ralph.sh";
    const child = spawn("bash", [scriptPath, ...args], {
      cwd: projectPath,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    // Clear old non-running task buffers when starting a new task
    for (const [id, oldTask] of this.tasks) {
      if (oldTask.status !== "running") {
        oldTask.outputBuffer = [];
        for (const ws of oldTask.subscribers) {
          ws.close();
        }
        oldTask.subscribers.clear();
        this.tasks.delete(id);
      }
    }

    const task: InternalTask = {
      taskId,
      projectPath,
      pid: child.pid,
      startTime: Date.now(),
      status: "running",
      process: child,
      subscribers: new Set(),
      outputBuffer: [],
      exitCode: null,
    };

    this.tasks.set(taskId, task);

    // Listen to stdout and broadcast to subscribers
    child.stdout?.on("data", (data: Buffer) => {
      const text = data.toString();
      this.appendToBuffer(task, text);
      this.broadcast(task, { type: "stdout", data: text, timestamp: Date.now() });
    });

    // Listen to stderr and broadcast to subscribers
    child.stderr?.on("data", (data: Buffer) => {
      const text = data.toString();
      this.appendToBuffer(task, text);
      this.broadcast(task, { type: "stderr", data: text, timestamp: Date.now() });
    });

    child.on("close", (code) => {
      const t = this.tasks.get(taskId);
      if (t) {
        t.exitCode = code ?? 1;
        if (t.status === "running") {
          t.status = "completed";
        }
        this.broadcast(t, { type: "exit", code: code ?? 1, timestamp: Date.now() });
      }
    });

    child.on("error", () => {
      const t = this.tasks.get(taskId);
      if (t && t.status === "running") {
        t.status = "completed";
      }
    });

    return taskId;
  }

  private appendToBuffer(task: InternalTask, text: string): void {
    const lines = text.split("\n");
    for (const line of lines) {
      task.outputBuffer.push(line);
    }
    // Trim to max buffer size
    if (task.outputBuffer.length > MAX_BUFFER_LINES) {
      task.outputBuffer = task.outputBuffer.slice(-MAX_BUFFER_LINES);
    }
  }

  private broadcast(task: InternalTask, message: WsMessage): void {
    const data = JSON.stringify(message);
    for (const ws of task.subscribers) {
      if (ws.readyState === 1) { // WebSocket.OPEN
        ws.send(data);
      } else {
        task.subscribers.delete(ws);
      }
    }
  }

  subscribe(taskId: string, ws: WebSocket): boolean {
    const task = this.tasks.get(taskId);
    if (!task) return false;

    // Send replay of buffered output
    if (task.outputBuffer.length > 0) {
      const replayMsg: WsMessage = {
        type: "replay",
        lines: task.outputBuffer,
        timestamp: Date.now(),
      };
      ws.send(JSON.stringify(replayMsg));
    }

    task.subscribers.add(ws);

    // If task already finished, send exit status to the new subscriber
    if (task.status !== "running" && task.exitCode !== null) {
      const exitMsg: WsMessage = {
        type: "exit",
        code: task.exitCode,
        timestamp: Date.now(),
      };
      ws.send(JSON.stringify(exitMsg));
    }

    return true;
  }

  unsubscribe(taskId: string, ws: WebSocket): void {
    const task = this.tasks.get(taskId);
    if (task) {
      task.subscribers.delete(ws);
    }
  }

  stop(taskId: string): boolean {
    const task = this.tasks.get(taskId);
    if (!task || task.status !== "running") {
      return false;
    }

    task.status = "stopped";

    // Kill the entire process group using negative pid
    if (task.pid) {
      try {
        process.kill(-task.pid, "SIGTERM");
      } catch {
        // Process may have already exited
        try {
          task.process.kill("SIGTERM");
        } catch {
          // ignore
        }
      }
    }

    return true;
  }

  getAll(): TaskInfo[] {
    return Array.from(this.tasks.values()).map(
      ({ taskId, projectPath, pid, startTime, status }) => ({
        taskId,
        projectPath,
        pid,
        startTime,
        status,
      })
    );
  }

  getTask(taskId: string): InternalTask | undefined {
    return this.tasks.get(taskId);
  }
}

// Singleton instance — use globalThis to ensure the same instance is shared
// between server.ts (tsx runtime) and Next.js API routes (bundler runtime)
const globalKey = "__ralph_process_manager__";

export const processManager: ProcessManager =
  ((globalThis as Record<string, unknown>)[globalKey] as ProcessManager) ??
  (((globalThis as Record<string, unknown>)[globalKey] = new ProcessManager()) as ProcessManager);
