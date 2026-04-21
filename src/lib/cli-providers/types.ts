import type { SpawnOptions } from "node:child_process";

export type ProviderName = "claude" | "codex";

export type BlockInit =
  | { type: "text"; text: string }
  | { type: "thinking"; thinking: string }
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> };

export type BlockDelta =
  | { type: "text_delta"; text: string }
  | { type: "thinking_delta"; thinking: string }
  | { type: "input_json_delta"; partial_json: string };

export type ToolResultContent =
  | string
  | Array<{ type: "text"; text: string } | Record<string, unknown>>;

export type RalphEvent =
  | { kind: "block_start"; index: number; block: BlockInit }
  | { kind: "block_delta"; index: number; delta: BlockDelta }
  | { kind: "block_stop"; index: number }
  | { kind: "tool_result"; toolUseId: string; content: ToolResultContent; isError: boolean }
  | { kind: "message_start" }
  | { kind: "result"; success: boolean; error?: string; usage?: Record<string, number> }
  | { kind: "raw"; provider: ProviderName; payload: Record<string, unknown> };

export interface CliRunOpts {
  cwd: string;
  skipPermissions: boolean;
}

export interface CliProvider {
  readonly name: ProviderName;
  readonly binary: string;
  buildArgs(prompt: string, opts: CliRunOpts): string[];
  buildSpawnOptions(opts: CliRunOpts): SpawnOptions;
  parseLine(line: string): RalphEvent[];
  isTurnEnd(event: RalphEvent): "success" | "error" | null;
  /**
   * Reset per-iteration state. Runner MUST call this before each spawn so
   * providers with stateful block-index allocators (e.g. Codex) start fresh.
   * Stateless providers should implement as a no-op.
   */
  reset?(): void;
}

/** Shared default spawn options for CLI providers: piped stdio + detached for process-group kill. */
export function defaultSpawnOptions(opts: CliRunOpts): SpawnOptions {
  return {
    cwd: opts.cwd,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  };
}

export function isBlockStart(e: RalphEvent): e is Extract<RalphEvent, { kind: "block_start" }> {
  return e.kind === "block_start";
}

export function isBlockDelta(e: RalphEvent): e is Extract<RalphEvent, { kind: "block_delta" }> {
  return e.kind === "block_delta";
}

export function isBlockStop(e: RalphEvent): e is Extract<RalphEvent, { kind: "block_stop" }> {
  return e.kind === "block_stop";
}

export function isToolResult(e: RalphEvent): e is Extract<RalphEvent, { kind: "tool_result" }> {
  return e.kind === "tool_result";
}

export function isMessageStart(e: RalphEvent): e is Extract<RalphEvent, { kind: "message_start" }> {
  return e.kind === "message_start";
}

export function isResult(e: RalphEvent): e is Extract<RalphEvent, { kind: "result" }> {
  return e.kind === "result";
}

export function isRaw(e: RalphEvent): e is Extract<RalphEvent, { kind: "raw" }> {
  return e.kind === "raw";
}
