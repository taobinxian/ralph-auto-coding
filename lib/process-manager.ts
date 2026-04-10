import { spawn, ChildProcess } from "node:child_process";
import { v4 as uuidv4 } from "uuid";

export interface TaskInfo {
  taskId: string;
  projectPath: string;
  pid: number | undefined;
  startTime: number;
  status: "running" | "stopped" | "completed";
}

interface InternalTask extends TaskInfo {
  process: ChildProcess;
}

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

    const task: InternalTask = {
      taskId,
      projectPath,
      pid: child.pid,
      startTime: Date.now(),
      status: "running",
      process: child,
    };

    this.tasks.set(taskId, task);

    child.on("close", (code) => {
      const t = this.tasks.get(taskId);
      if (t) {
        // If status is already "stopped", keep it; otherwise mark completed
        if (t.status === "running") {
          t.status = code === 0 ? "completed" : "completed";
        }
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

// Singleton instance
export const processManager = new ProcessManager();
