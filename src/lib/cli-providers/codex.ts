import type { SpawnOptions } from "node:child_process";
import type { CliProvider, CliRunOpts, RalphEvent } from "./types";
import { defaultSpawnOptions } from "./types";

type CodexItemKind = "command_execution" | "mcp_tool_call" | "agent_message" | "other";

export class CodexProvider implements CliProvider {
  readonly name = "codex" as const;
  readonly binary = "codex";

  private nextBlockIndex = 0;
  private itemIdToBlockIndex: Map<string, number> = new Map();

  reset(): void {
    this.nextBlockIndex = 0;
    this.itemIdToBlockIndex.clear();
  }

  buildArgs(prompt: string, opts: CliRunOpts): string[] {
    const args = ["exec", "--json", "--skip-git-repo-check"];
    if (opts.skipPermissions) {
      args.push("--dangerously-bypass-approvals-and-sandbox");
    }
    args.push(prompt);
    return args;
  }

  buildSpawnOptions(opts: CliRunOpts): SpawnOptions {
    return defaultSpawnOptions(opts);
  }

  parseLine(line: string): RalphEvent[] {
    const trimmed = line.trim();
    if (!trimmed) return [];

    let json: Record<string, unknown>;
    try {
      json = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      return [];
    }

    const type = json.type;
    if (typeof type !== "string") return [];

    if (type === "turn.completed") return [this.buildResult(json, true)];
    if (type === "turn.failed") return [this.buildResult(json, false)];
    if (type === "error") return [this.buildResult(json, false)];

    if (type === "item.started") return this.handleItemStarted(json);
    if (type === "item.completed") return this.handleItemCompleted(json);

    return [{ kind: "raw", provider: "codex", payload: json }];
  }

  isTurnEnd(event: RalphEvent): "success" | "error" | null {
    if (event.kind !== "result") return null;
    return event.success ? "success" : "error";
  }

  private buildResult(json: Record<string, unknown>, success: boolean): RalphEvent {
    const usageRaw = json.usage;
    const usage: Record<string, number> | undefined =
      typeof usageRaw === "object" && usageRaw !== null
        ? (usageRaw as Record<string, number>)
        : undefined;

    if (success) {
      return { kind: "result", success: true, ...(usage ? { usage } : {}) };
    }

    const rawError = json.error ?? json.message ?? "Codex run failed";
    const error = typeof rawError === "string" ? rawError : JSON.stringify(rawError);
    return { kind: "result", success: false, error, ...(usage ? { usage } : {}) };
  }

  private handleItemStarted(json: Record<string, unknown>): RalphEvent[] {
    const item = json.item as Record<string, unknown> | undefined;
    if (!item) return [{ kind: "raw", provider: "codex", payload: json }];

    const id = typeof item.id === "string" ? item.id : "";
    const kind = classifyItem(item.type);

    if (kind === "command_execution") {
      const index = this.allocateIndex(id);
      const command = typeof item.command === "string" ? item.command : "";
      // stream-parser ignores content_block.input — input is built purely from
      // input_json_delta events. Emit start + delta so the UI's ToolCallBlock
      // renders the command string.
      return [
        {
          kind: "block_start",
          index,
          block: { type: "tool_use", id, name: "shell", input: {} },
        },
        {
          kind: "block_delta",
          index,
          delta: {
            type: "input_json_delta",
            partial_json: JSON.stringify({ command }),
          },
        },
      ];
    }

    if (kind === "mcp_tool_call") {
      const index = this.allocateIndex(id);
      const name = typeof item.name === "string" ? item.name : "";
      const argsVal = item.arguments;
      const input =
        typeof argsVal === "object" && argsVal !== null
          ? (argsVal as Record<string, unknown>)
          : {};
      return [
        {
          kind: "block_start",
          index,
          block: { type: "tool_use", id, name, input: {} },
        },
        {
          kind: "block_delta",
          index,
          delta: {
            type: "input_json_delta",
            partial_json: JSON.stringify(input),
          },
        },
      ];
    }

    return [{ kind: "raw", provider: "codex", payload: json }];
  }

  private handleItemCompleted(json: Record<string, unknown>): RalphEvent[] {
    const item = json.item as Record<string, unknown> | undefined;
    if (!item) return [{ kind: "raw", provider: "codex", payload: json }];

    const id = typeof item.id === "string" ? item.id : "";
    const kind = classifyItem(item.type);

    if (kind === "command_execution") {
      const events: RalphEvent[] = [];
      const recorded = this.itemIdToBlockIndex.get(id);
      if (recorded !== undefined) {
        events.push({ kind: "block_stop", index: recorded });
        this.itemIdToBlockIndex.delete(id);
      }
      // Real Codex schema: item.completed command_execution has
      // {aggregated_output, exit_code, status:"completed"|...}
      const content =
        typeof item.aggregated_output === "string"
          ? item.aggregated_output
          : typeof item.output === "string"
          ? item.output
          : "";
      const isError = isItemError(item);
      events.push({ kind: "tool_result", toolUseId: id, content, isError });
      return events;
    }

    if (kind === "mcp_tool_call") {
      const events: RalphEvent[] = [];
      const recorded = this.itemIdToBlockIndex.get(id);
      if (recorded !== undefined) {
        events.push({ kind: "block_stop", index: recorded });
        this.itemIdToBlockIndex.delete(id);
      }
      const resultRaw = item.result ?? item.output;
      let content: string | unknown[] = "";
      if (typeof resultRaw === "string") content = resultRaw;
      else if (Array.isArray(resultRaw)) content = resultRaw;
      else if (resultRaw !== undefined && resultRaw !== null) content = JSON.stringify(resultRaw);
      events.push({
        kind: "tool_result",
        toolUseId: id,
        content: content as string | Array<Record<string, unknown>>,
        isError: isItemError(item),
      });
      return events;
    }

    if (kind === "agent_message") {
      const index = this.allocateIndex(id);
      const text = typeof item.text === "string" ? item.text : "";
      return [
        { kind: "block_start", index, block: { type: "text", text: "" } },
        { kind: "block_delta", index, delta: { type: "text_delta", text } },
        { kind: "block_stop", index },
      ];
    }

    return [{ kind: "raw", provider: "codex", payload: json }];
  }

  private allocateIndex(itemId: string): number {
    const index = this.nextBlockIndex;
    this.nextBlockIndex += 1;
    if (itemId) this.itemIdToBlockIndex.set(itemId, index);
    return index;
  }
}

function classifyItem(raw: unknown): CodexItemKind {
  if (raw === "command_execution") return "command_execution";
  if (raw === "mcp_tool_call") return "mcp_tool_call";
  if (raw === "agent_message") return "agent_message";
  return "other";
}

/**
 * Determine whether a completed Codex item represents a failure.
 *
 * Codex's actual status values include "completed" (success), "failed", etc.
 * The more reliable signal for shell commands is `exit_code`: when present,
 * non-zero means failure. We fall back to explicit failure status strings
 * only when exit_code is absent.
 */
function isItemError(item: Record<string, unknown>): boolean {
  const exitCode = item.exit_code;
  if (typeof exitCode === "number") return exitCode !== 0;
  const status = typeof item.status === "string" ? item.status : "";
  if (!status) return false;
  return status === "failed" || status === "error";
}
