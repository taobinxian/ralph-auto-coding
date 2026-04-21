import { v4 as uuidv4 } from "uuid";
import type { WebSocket } from "ws";
import type { TaskInfo, WsMessage } from "@/types";
import { RalphRunner } from "@/lib/ralph-runner";
import { createProvider } from "@/lib/cli-providers";
import { isCodexDisabled, readPrdCli } from "@/lib/cli-detect";
import type { ProviderName } from "@/lib/cli-providers/types";

interface InternalTask extends TaskInfo {
  runner: RalphRunner | null;
  subscribers: Set<WebSocket>;
  outputBuffer: string[];
  exitCode: number | null;
}

const MAX_BUFFER_LINES = 1000;

async function resolveCliName(projectPath: string): Promise<ProviderName> {
  const info = await readPrdCli(projectPath);
  if (info.invalidCli) {
    throw new Error(`Invalid prd.json cli field: ${info.invalidCli}`);
  }
  if (info.cliName === "codex" && isCodexDisabled()) {
    throw new Error(
      "codex CLI is disabled via RALPH_DISABLE_CODEX env var. Unset the env var or change prd.json cli to 'claude'.",
    );
  }
  return info.cliName;
}

class ProcessManager {
  private tasks = new Map<string, InternalTask>();

  async start(projectPath: string, maxIterations?: number): Promise<string> {
    const cliName = await resolveCliName(projectPath);
    const provider = createProvider(cliName);

    const taskId = uuidv4();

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

    const runner = new RalphRunner({
      provider,
      onIterationStart: (iteration, storyId, storyTitle) => {
        this.broadcastEvent(task, {
          type: "iteration-start",
          iteration,
          storyId,
          storyTitle,
          timestamp: Date.now(),
        });
      },
      onStreamEvent: (event) => {
        this.broadcastEvent(task, {
          type: "stream-event",
          event,
          timestamp: Date.now(),
        });
      },
      onIterationEnd: (iteration, success) => {
        this.broadcastEvent(task, {
          type: "iteration-end",
          iteration,
          success,
          timestamp: Date.now(),
        });
      },
      onComplete: (allDone) => {
        const t = this.tasks.get(taskId);
        if (t) {
          t.exitCode = allDone ? 0 : 1;
          if (t.status === "running") {
            t.status = "completed";
          }
          this.broadcastEvent(t, {
            type: "exit",
            code: allDone ? 0 : 1,
            timestamp: Date.now(),
          });
        }
      },
      onProgressUpdate: (progress) => {
        this.broadcastEvent(task, {
          type: "progress-update",
          progress,
          timestamp: Date.now(),
        });
      },
    });

    const task: InternalTask = {
      taskId,
      projectPath,
      pid: undefined,
      startTime: Date.now(),
      status: "running",
      runner,
      subscribers: new Set(),
      outputBuffer: [],
      exitCode: null,
    };

    this.tasks.set(taskId, task);

    // Start the runner asynchronously
    runner.start(projectPath, maxIterations ?? 10).catch(() => {
      const t = this.tasks.get(taskId);
      if (t && t.status === "running") {
        t.status = "completed";
        t.exitCode = 1;
        this.broadcastEvent(t, {
          type: "exit",
          code: 1,
          timestamp: Date.now(),
        });
      }
    });

    return taskId;
  }

  private appendToBuffer(task: InternalTask, text: string): void {
    task.outputBuffer.push(text);
    // Trim to max buffer size
    if (task.outputBuffer.length > MAX_BUFFER_LINES) {
      task.outputBuffer = task.outputBuffer.slice(-MAX_BUFFER_LINES);
    }
  }

  private broadcastEvent(task: InternalTask, message: WsMessage): void {
    // Store serialized event in output buffer for replay
    this.appendToBuffer(task, JSON.stringify(message));
    this.broadcast(task, message);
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
    task.exitCode = task.exitCode ?? 130; // 130 = SIGINT-ish convention for user stop

    if (task.runner) {
      task.runner.stop();
    }

    // Broadcast exit so UI can move out of "executing" state.
    this.broadcastEvent(task, {
      type: "exit",
      code: task.exitCode,
      timestamp: Date.now(),
    });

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
