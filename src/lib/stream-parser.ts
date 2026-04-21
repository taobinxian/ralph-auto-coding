// ============================================================
// stream-parser.ts — 流式事件解析引擎
// 将 Claude CLI 的 stream-json 原始事件转换为可渲染的 ChatBlock 数组
// ============================================================

import type { BlockInit, RalphEvent } from "@/lib/cli-providers/types";

// --------------- Types ---------------

export interface ThinkingBlock {
  type: "thinking";
  content: string;
  isComplete: boolean;
}

export interface TextBlock {
  type: "text";
  content: string;
  isComplete: boolean;
}

export interface ToolUseBlock {
  type: "tool_use";
  toolName: string;
  toolId: string;
  input: string;
  isComplete: boolean;
}

export interface ToolResultBlock {
  type: "tool_result";
  toolId: string;
  content: string;
  isError: boolean;
}

export type ChatBlock = ThinkingBlock | TextBlock | ToolUseBlock | ToolResultBlock;

export interface SessionStats {
  durationMs: number;
  totalCostUsd: number;
  inputTokens: number;
  outputTokens: number;
  toolCallCount: number;
  filesChanged: Map<string, "created" | "modified" | "read">;
}

// --------------- Parsers ---------------

/**
 * parseStreamEvent — 处理 content_block_start / content_block_delta / content_block_stop 事件
 *
 * 纯函数：接收当前 blocks 和一个 stream event，返回新的 blocks 数组。
 * event 结构来自 Claude CLI --include-partial-messages 输出的 stream_event.event 字段。
 */
/**
 * messageOffset: number of non-tool_result blocks already present from previous messages.
 * Each new message_start resets the content_block index to 0, but our blocks array is cumulative.
 * The caller must track this offset and pass it in.
 */
export function parseStreamEvent(blocks: ChatBlock[], event: Record<string, unknown>, messageOffset: number = 0): ChatBlock[] {
  const eventType = event.type as string | undefined;
  if (!eventType) return blocks;

  const next = [...blocks];

  if (eventType === "content_block_start") {
    const contentBlock = event.content_block as Record<string, unknown> | undefined;
    if (!contentBlock) return next;

    const blockType = contentBlock.type as string;

    if (blockType === "thinking") {
      next.push({
        type: "thinking",
        content: (contentBlock.thinking as string) ?? "",
        isComplete: false,
      });
    } else if (blockType === "text") {
      next.push({
        type: "text",
        content: (contentBlock.text as string) ?? "",
        isComplete: false,
      });
    } else if (blockType === "tool_use") {
      next.push({
        type: "tool_use",
        toolName: (contentBlock.name as string) ?? "",
        toolId: (contentBlock.id as string) ?? "",
        input: "",
        isComplete: false,
      });
    }
    return next;
  }

  if (eventType === "content_block_delta") {
    const index = event.index as number | undefined;
    const delta = event.delta as Record<string, unknown> | undefined;
    if (index == null || !delta) return next;

    // Find the block at this index, accounting for messageOffset
    // The actual position = messageOffset + index (in non-tool_result blocks)
    const targetStreamIndex = messageOffset + index;
    let streamIndex = 0;
    for (let i = 0; i < next.length; i++) {
      if (next[i].type === "tool_result") continue;
      if (streamIndex === targetStreamIndex) {
        const block = { ...next[i] };
        const deltaType = delta.type as string;

        if (deltaType === "thinking_delta" && block.type === "thinking") {
          block.content += (delta.thinking as string) ?? "";
        } else if (deltaType === "text_delta" && block.type === "text") {
          block.content += (delta.text as string) ?? "";
        } else if (deltaType === "input_json_delta" && block.type === "tool_use") {
          block.input += (delta.partial_json as string) ?? "";
        }

        next[i] = block;
        break;
      }
      streamIndex++;
    }
    return next;
  }

  if (eventType === "content_block_stop") {
    const index = event.index as number | undefined;
    if (index == null) return next;

    const targetStreamIndex = messageOffset + index;
    let streamIndex = 0;
    for (let i = 0; i < next.length; i++) {
      if (next[i].type === "tool_result") continue;
      if (streamIndex === targetStreamIndex) {
        next[i] = { ...next[i], isComplete: true } as ChatBlock;
        break;
      }
      streamIndex++;
    }
    return next;
  }

  return next;
}

/**
 * parseToolResult — 处理 tool_result 事件
 *
 * 从 type='user' 消息中提取的 tool_result content block。
 */
export function parseToolResult(blocks: ChatBlock[], data: Record<string, unknown>): ChatBlock[] {
  const next = [...blocks];

  const toolUseId = data.tool_use_id as string | undefined;
  const isError = (data.is_error as boolean) ?? false;

  let content = "";
  const rawContent = data.content;
  if (typeof rawContent === "string") {
    content = rawContent;
  } else if (Array.isArray(rawContent)) {
    content = rawContent
      .map((block: Record<string, unknown>) => {
        if (block.type === "text") return block.text as string;
        return JSON.stringify(block);
      })
      .join("\n");
  }

  next.push({
    type: "tool_result",
    toolId: toolUseId ?? "",
    content,
    isError,
  });

  return next;
}

// --------------- RalphEvent adapter ---------------

function claudeBlockFromInit(init: BlockInit): Record<string, unknown> {
  switch (init.type) {
    case "text":
      return { type: "text", text: init.text };
    case "thinking":
      return { type: "thinking", thinking: init.thinking };
    case "tool_use":
      return { type: "tool_use", id: init.id, name: init.name, input: init.input };
  }
}

/**
 * applyBlockEvent — 消费 RalphEvent 更新 ChatBlock 数组。
 *
 * 仅处理 block_* / tool_result（与 ChatBlock 状态直接相关的 kind），
 * 其它 kind（message_start / result / raw）不改 blocks，调用方另行处理。
 */
export function applyBlockEvent(
  blocks: ChatBlock[],
  event: RalphEvent,
  messageOffset: number = 0,
): ChatBlock[] {
  switch (event.kind) {
    case "block_start":
      return parseStreamEvent(
        blocks,
        {
          type: "content_block_start",
          index: event.index,
          content_block: claudeBlockFromInit(event.block),
        },
        messageOffset,
      );
    case "block_delta":
      return parseStreamEvent(
        blocks,
        {
          type: "content_block_delta",
          index: event.index,
          delta: event.delta as unknown as Record<string, unknown>,
        },
        messageOffset,
      );
    case "block_stop":
      return parseStreamEvent(
        blocks,
        {
          type: "content_block_stop",
          index: event.index,
        },
        messageOffset,
      );
    case "tool_result":
      return parseToolResult(blocks, {
        tool_use_id: event.toolUseId,
        content: event.content as unknown as string | unknown[],
        is_error: event.isError,
      });
    default:
      return blocks;
  }
}

// --------------- Stats ---------------

const FILE_TOOL_MAP: Record<string, "read" | "modified" | "created"> = {
  Read: "read",
  Edit: "modified",
  Write: "created",
};

function extractFilePath(input: string): string | null {
  try {
    const parsed = JSON.parse(input);
    return (parsed.file_path as string) ?? null;
  } catch {
    return null;
  }
}

/**
 * updateStats — 从 ChatBlock[] 中统计工具调用次数和文件变更
 */
export function updateStats(stats: SessionStats, blocks: ChatBlock[]): SessionStats {
  const updated: SessionStats = {
    ...stats,
    filesChanged: new Map(stats.filesChanged),
  };

  let toolCallCount = 0;

  for (const block of blocks) {
    if (block.type === "tool_use") {
      toolCallCount++;

      const action = FILE_TOOL_MAP[block.toolName];
      if (action) {
        const filePath = extractFilePath(block.input);
        if (filePath) {
          // Don't downgrade: created/modified takes precedence over read
          const existing = updated.filesChanged.get(filePath);
          if (!existing || (existing === "read" && action !== "read")) {
            updated.filesChanged.set(filePath, action);
          }
        }
      }
    }
  }

  updated.toolCallCount = toolCallCount;
  return updated;
}

// ============================================================
// Usage examples (for developer reference):
//
// 1. content_block_start (thinking):
//    Input event:  { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } }
//    Input blocks:  []
//    Output blocks: [{ type: "thinking", content: "", isComplete: false }]
//
// 2. content_block_delta (text_delta):
//    Input event:  { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "Hello" } }
//    Input blocks:  [{ type: "thinking", content: "...", isComplete: true }, { type: "text", content: "", isComplete: false }]
//    Output blocks: [{ type: "thinking", content: "...", isComplete: true }, { type: "text", content: "Hello", isComplete: false }]
//
// 3. content_block_stop:
//    Input event:  { type: "content_block_stop", index: 0 }
//    Input blocks:  [{ type: "thinking", content: "Let me think...", isComplete: false }]
//    Output blocks: [{ type: "thinking", content: "Let me think...", isComplete: true }]
// ============================================================
