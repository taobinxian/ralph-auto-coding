import type { SpawnOptions } from "node:child_process";
import type {
  BlockDelta,
  BlockInit,
  CliProvider,
  CliRunOpts,
  RalphEvent,
  ToolResultContent,
} from "./types";
import { defaultSpawnOptions } from "./types";

const STREAM_EVENT = "stream_event";
const USER_EVENT = "user";
const RESULT_EVENT = "result";

export class ClaudeProvider implements CliProvider {
  readonly name = "claude" as const;
  readonly binary = "claude";

  buildArgs(prompt: string, opts: CliRunOpts): string[] {
    const args = [
      "-p",
      prompt,
      "--output-format",
      "stream-json",
      "--verbose",
      "--include-partial-messages",
    ];
    if (opts.skipPermissions) {
      args.push("--dangerously-skip-permissions");
    }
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

    if (type === STREAM_EVENT) return this.parseStreamEvent(json);
    if (type === USER_EVENT) return this.parseUserMessage(json);
    if (type === RESULT_EVENT) return [this.parseResult(json)];

    return [{ kind: "raw", provider: "claude", payload: json }];
  }

  isTurnEnd(event: RalphEvent): "success" | "error" | null {
    if (event.kind !== "result") return null;
    return event.success ? "success" : "error";
  }

  private parseStreamEvent(json: Record<string, unknown>): RalphEvent[] {
    const event = json.event as Record<string, unknown> | undefined;
    if (!event || typeof event !== "object") {
      return [{ kind: "raw", provider: "claude", payload: json }];
    }

    const eventType = event.type;
    if (typeof eventType !== "string") {
      return [{ kind: "raw", provider: "claude", payload: event }];
    }

    if (eventType === "message_start") {
      return [{ kind: "message_start" }];
    }

    if (eventType === "content_block_start") {
      const index = event.index;
      const cb = event.content_block as Record<string, unknown> | undefined;
      if (typeof index !== "number" || !cb) {
        return [{ kind: "raw", provider: "claude", payload: event }];
      }
      const block = toBlockInit(cb);
      if (!block) return [{ kind: "raw", provider: "claude", payload: event }];
      return [{ kind: "block_start", index, block }];
    }

    if (eventType === "content_block_delta") {
      const index = event.index;
      const rawDelta = event.delta as Record<string, unknown> | undefined;
      if (typeof index !== "number" || !rawDelta) {
        return [{ kind: "raw", provider: "claude", payload: event }];
      }
      const delta = toBlockDelta(rawDelta);
      if (!delta) return [{ kind: "raw", provider: "claude", payload: event }];
      return [{ kind: "block_delta", index, delta }];
    }

    if (eventType === "content_block_stop") {
      const index = event.index;
      if (typeof index !== "number") {
        return [{ kind: "raw", provider: "claude", payload: event }];
      }
      return [{ kind: "block_stop", index }];
    }

    return [{ kind: "raw", provider: "claude", payload: event }];
  }

  private parseUserMessage(json: Record<string, unknown>): RalphEvent[] {
    const message = json.message as Record<string, unknown> | undefined;
    const content = message?.content;
    if (!Array.isArray(content)) return [];

    const events: RalphEvent[] = [];
    for (const item of content) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      if (rec.type !== "tool_result") continue;
      const toolUseId = typeof rec.tool_use_id === "string" ? rec.tool_use_id : "";
      const isError = typeof rec.is_error === "boolean" ? rec.is_error : false;
      const c = rec.content;
      let contentValue: ToolResultContent;
      if (typeof c === "string") contentValue = c;
      else if (Array.isArray(c)) contentValue = c as ToolResultContent;
      else contentValue = "";
      events.push({ kind: "tool_result", toolUseId, content: contentValue, isError });
    }
    return events;
  }

  private parseResult(json: Record<string, unknown>): RalphEvent {
    const isError = json.is_error === true;
    const usage = typeof json.usage === "object" && json.usage !== null
      ? (json.usage as Record<string, number>)
      : undefined;
    if (isError) {
      const rawError = json.result ?? json.error ?? "Claude run failed";
      const error = typeof rawError === "string" ? rawError : JSON.stringify(rawError);
      return { kind: "result", success: false, error, ...(usage ? { usage } : {}) };
    }
    return { kind: "result", success: true, ...(usage ? { usage } : {}) };
  }
}

function toBlockInit(cb: Record<string, unknown>): BlockInit | null {
  const t = cb.type;
  if (t === "text") {
    return { type: "text", text: typeof cb.text === "string" ? cb.text : "" };
  }
  if (t === "thinking") {
    return {
      type: "thinking",
      thinking: typeof cb.thinking === "string" ? cb.thinking : "",
    };
  }
  if (t === "tool_use") {
    return {
      type: "tool_use",
      id: typeof cb.id === "string" ? cb.id : "",
      name: typeof cb.name === "string" ? cb.name : "",
      input:
        typeof cb.input === "object" && cb.input !== null
          ? (cb.input as Record<string, unknown>)
          : {},
    };
  }
  return null;
}

function toBlockDelta(d: Record<string, unknown>): BlockDelta | null {
  const t = d.type;
  if (t === "text_delta") {
    return { type: "text_delta", text: typeof d.text === "string" ? d.text : "" };
  }
  if (t === "thinking_delta") {
    return {
      type: "thinking_delta",
      thinking: typeof d.thinking === "string" ? d.thinking : "",
    };
  }
  if (t === "input_json_delta") {
    return {
      type: "input_json_delta",
      partial_json: typeof d.partial_json === "string" ? d.partial_json : "",
    };
  }
  return null;
}
