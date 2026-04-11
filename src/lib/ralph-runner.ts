// ============================================================
// ralph-runner.ts — Node.js iteration engine replacing ralph.sh
// Spawns claude CLI in a loop, one iteration per user story
// ============================================================

import { spawn, ChildProcess } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";

// --------------- Types ---------------

export interface RalphStory {
  id: string;
  title: string;
  priority: number;
  passes: boolean;
}

export interface RalphPrd {
  project: string;
  description: string;
  branchName: string;
  userStories: RalphStory[];
}

export interface RalphProgress {
  project: string;
  description: string;
  stories: Array<{ id: string; title: string; passes: boolean }>;
  completed: number;
  total: number;
}

export interface RalphRunnerCallbacks {
  onIterationStart?: (iteration: number, storyId: string, storyTitle: string) => void;
  onStreamEvent?: (event: Record<string, unknown>) => void;
  onIterationEnd?: (iteration: number, success: boolean) => void;
  onComplete?: (allDone: boolean) => void;
  onProgressUpdate?: (progress: RalphProgress) => void;
}

// --------------- Runner ---------------

const RALPH_PROMPT =
  "按照 scripts/ralph/CLAUDE.md 的指示，读取 scripts/ralph/prd.json 并完成下一个 passes: false 的 user story。完成后更新 prd.json 和 progress.txt。";

export class RalphRunner {
  private stopped = false;
  private currentProcess: ChildProcess | null = null;
  private callbacks: RalphRunnerCallbacks;

  constructor(callbacks: RalphRunnerCallbacks = {}) {
    this.callbacks = callbacks;
  }

  async start(projectPath: string, maxIterations: number): Promise<void> {
    this.stopped = false;

    for (let iteration = 1; iteration <= maxIterations; iteration++) {
      if (this.stopped) break;

      // 1. Read prd.json to find next story
      const prd = await this.readPrd(projectPath);
      if (!prd) {
        this.callbacks.onComplete?.(false);
        return;
      }

      const nextStory = this.findNextStory(prd);
      if (!nextStory) {
        // All stories done
        this.emitProgress(prd, projectPath);
        this.callbacks.onComplete?.(true);
        return;
      }

      // 2. Notify iteration start
      this.callbacks.onIterationStart?.(iteration, nextStory.id, nextStory.title);

      // 3. Spawn claude and wait for completion
      const success = await this.runClaude(projectPath);

      if (this.stopped) break;

      // 4. Re-read prd.json to check progress
      const updatedPrd = await this.readPrd(projectPath);

      // 5. Determine if the story was completed
      let storyCompleted = false;
      if (updatedPrd) {
        const story = updatedPrd.userStories.find((s) => s.id === nextStory.id);
        storyCompleted = story?.passes === true;
        this.emitProgress(updatedPrd, projectPath);
      }

      // 6. Notify iteration end
      this.callbacks.onIterationEnd?.(iteration, success && storyCompleted);

      // 7. Check if all done
      if (updatedPrd && this.allStoriesDone(updatedPrd)) {
        this.callbacks.onComplete?.(true);
        return;
      }
    }

    // Reached max iterations
    if (!this.stopped) {
      this.callbacks.onComplete?.(false);
    }
  }

  stop(): void {
    this.stopped = true;
    if (this.currentProcess) {
      try {
        // Kill the entire process group
        if (this.currentProcess.pid) {
          process.kill(-this.currentProcess.pid, "SIGTERM");
        }
      } catch {
        try {
          this.currentProcess.kill("SIGTERM");
        } catch {
          // Process may have already exited
        }
      }
      this.currentProcess = null;
    }
  }

  // --------------- Private ---------------

  private async readPrd(projectPath: string): Promise<RalphPrd | null> {
    try {
      const prdPath = path.join(projectPath, "scripts", "ralph", "prd.json");
      const content = await readFile(prdPath, "utf-8");
      return JSON.parse(content) as RalphPrd;
    } catch {
      return null;
    }
  }

  private findNextStory(prd: RalphPrd): RalphStory | null {
    const pending = prd.userStories
      .filter((s) => !s.passes)
      .sort((a, b) => a.priority - b.priority);
    return pending[0] ?? null;
  }

  private allStoriesDone(prd: RalphPrd): boolean {
    return prd.userStories.every((s) => s.passes);
  }

  private emitProgress(prd: RalphPrd, projectPath: string): void {
    const progress: RalphProgress = {
      project: prd.project,
      description: prd.description,
      stories: prd.userStories.map((s) => ({
        id: s.id,
        title: s.title,
        passes: s.passes,
      })),
      completed: prd.userStories.filter((s) => s.passes).length,
      total: prd.userStories.length,
    };
    this.callbacks.onProgressUpdate?.(progress);
  }

  private runClaude(projectPath: string): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      if (this.stopped) {
        resolve(false);
        return;
      }

      const child = spawn(
        "claude",
        [
          "-p",
          RALPH_PROMPT,
          "--output-format",
          "stream-json",
          "--verbose",
          "--include-partial-messages",
          "--dangerously-skip-permissions",
        ],
        {
          cwd: projectPath,
          detached: true,
          stdio: ["ignore", "pipe", "pipe"],
        }
      );

      this.currentProcess = child;

      let stdoutRemainder = "";

      child.stdout?.on("data", (data: Buffer) => {
        const text = stdoutRemainder + data.toString();
        const lines = text.split("\n");
        // Last element may be incomplete — save for next chunk
        stdoutRemainder = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const json = JSON.parse(line);
            this.handleStreamLine(json);
          } catch {
            // Not valid JSON — ignore
          }
        }
      });

      child.stderr?.on("data", () => {
        // stderr is ignored for structured output
      });

      child.on("close", (code) => {
        // Flush any remaining stdout
        if (stdoutRemainder.trim()) {
          try {
            const json = JSON.parse(stdoutRemainder);
            this.handleStreamLine(json);
          } catch {
            // ignore
          }
        }
        stdoutRemainder = "";
        this.currentProcess = null;
        resolve(code === 0);
      });

      child.on("error", () => {
        this.currentProcess = null;
        resolve(false);
      });
    });
  }

  private handleStreamLine(json: Record<string, unknown>): void {
    const type = json.type as string | undefined;
    if (!type) return;

    if (type === "stream_event") {
      const event = json.event as Record<string, unknown> | undefined;
      if (event) {
        this.callbacks.onStreamEvent?.(event);
      }
    }
    // Forward tool results from "user" type events
    if (type === "user") {
      this.callbacks.onStreamEvent?.({
        type: "tool_result_event",
        ...json,
      });
    }
    // result events and other types are consumed internally
    // but we still forward the raw event for observability
    if (type === "result") {
      // Forward as a synthetic stream event so the frontend can display stats
      this.callbacks.onStreamEvent?.({
        type: "ralph_result",
        ...json,
      });
    }
  }
}
