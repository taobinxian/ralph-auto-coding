// ============================================================
// ralph-runner.ts — Node.js iteration engine replacing ralph.sh
// Spawns a CLI provider (claude / codex / ...) in a loop, one iteration per user story
// ============================================================

import { spawn as realSpawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { CliProvider, ProviderName, RalphEvent } from "./cli-providers/types";
import { consumeProviderStream } from "./cli-providers/stream-consumer";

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
  cli?: ProviderName;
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
  onStreamEvent?: (event: RalphEvent) => void;
  onIterationEnd?: (iteration: number, success: boolean) => void;
  onComplete?: (allDone: boolean) => void;
  onProgressUpdate?: (progress: RalphProgress) => void;
}

export type SpawnFn = (
  command: string,
  args: readonly string[],
  options: SpawnOptions,
) => ChildProcess;

export interface RalphRunnerOptions extends RalphRunnerCallbacks {
  provider: CliProvider;
  /** Injectable spawn for testing. Defaults to node:child_process.spawn. */
  spawnFn?: SpawnFn;
}

// --------------- Runner ---------------

const RALPH_PROMPT =
  "按照 scripts/ralph/CLAUDE.md 的指示，读取 scripts/ralph/prd.json 并完成下一个 passes: false 的 user story。完成后更新 prd.json 和 progress.txt。";

export class RalphRunner {
  private stopped = false;
  private currentProcess: ChildProcess | null = null;
  private callbacks: RalphRunnerCallbacks;
  private provider: CliProvider;
  private spawnFn: SpawnFn;

  constructor(options: RalphRunnerOptions) {
    this.provider = options.provider;
    this.spawnFn = options.spawnFn ?? realSpawn;
    this.callbacks = {
      onIterationStart: options.onIterationStart,
      onStreamEvent: options.onStreamEvent,
      onIterationEnd: options.onIterationEnd,
      onComplete: options.onComplete,
      onProgressUpdate: options.onProgressUpdate,
    };
  }

  async start(projectPath: string, maxIterations: number): Promise<void> {
    this.stopped = false;

    for (let iteration = 1; iteration <= maxIterations; iteration++) {
      if (this.stopped) break;

      const prd = await this.readPrd(projectPath);
      if (!prd) {
        this.callbacks.onComplete?.(false);
        return;
      }

      const nextStory = this.findNextStory(prd);
      if (!nextStory) {
        this.emitProgress(prd);
        this.callbacks.onComplete?.(true);
        return;
      }

      this.callbacks.onIterationStart?.(iteration, nextStory.id, nextStory.title);

      const success = await this.runCli(projectPath);

      if (this.stopped) break;

      const updatedPrd = await this.readPrd(projectPath);

      let storyCompleted = false;
      if (updatedPrd) {
        const story = updatedPrd.userStories.find((s) => s.id === nextStory.id);
        storyCompleted = story?.passes === true;
        this.emitProgress(updatedPrd);
      }

      this.callbacks.onIterationEnd?.(iteration, success && storyCompleted);

      if (updatedPrd && this.allStoriesDone(updatedPrd)) {
        this.callbacks.onComplete?.(true);
        return;
      }
    }

    if (!this.stopped) {
      this.callbacks.onComplete?.(false);
    }
  }

  stop(): void {
    this.stopped = true;
    if (this.currentProcess) {
      try {
        if (this.currentProcess.pid) {
          process.kill(-this.currentProcess.pid, "SIGTERM");
        }
      } catch {
        try {
          this.currentProcess.kill("SIGTERM");
        } catch {
          // already exited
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

  private emitProgress(prd: RalphPrd): void {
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

  private runCli(projectPath: string): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      if (this.stopped) {
        resolve(false);
        return;
      }

      // Reset per-iteration provider state (e.g. Codex block-index allocator).
      this.provider.reset?.();

      const runOpts = { cwd: projectPath, skipPermissions: true };
      const args = this.provider.buildArgs(RALPH_PROMPT, runOpts);
      const spawnOpts = this.provider.buildSpawnOptions(runOpts);

      let child: ChildProcess;
      try {
        child = this.spawnFn(this.provider.binary, args, spawnOpts);
      } catch {
        resolve(false);
        return;
      }

      this.currentProcess = child;

      const consumePromise = child.stdout
        ? consumeProviderStream(child.stdout, this.provider, (event) => {
            this.callbacks.onStreamEvent?.(event);
          })
        : Promise.resolve({ turnEnd: null as "success" | "error" | null, eventsEmitted: 0 });

      child.stderr?.on("data", () => {
        // stderr ignored for structured output
      });

      child.on("close", async () => {
        let turnEnd: "success" | "error" | null = null;
        try {
          const result = await consumePromise;
          turnEnd = result.turnEnd;
        } catch {
          turnEnd = "error";
        }
        this.currentProcess = null;
        // Turn-end signal is authoritative (per block-oriented design):
        // 'success' → true; 'error' or null (abnormal) → false
        resolve(turnEnd === "success");
      });

      child.on("error", () => {
        this.currentProcess = null;
        resolve(false);
      });
    });
  }
}
