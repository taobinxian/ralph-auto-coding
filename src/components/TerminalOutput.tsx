"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import Convert from "ansi-to-html";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { WsMessage } from "@/types";
import {
  parseStreamEvent,
  type ChatBlock,
} from "@/lib/stream-parser";
import ThinkingBlock from "@/components/chat/ThinkingBlock";
import ToolCallBlock from "@/components/chat/ToolCallBlock";
import ToolResultBlock from "@/components/chat/ToolResultBlock";

const convert = new Convert({ fg: "#d4d4d4", bg: "#1e1e1e", newline: false });

// --------------- Types ---------------

interface IterationHeader {
  kind: "iteration-start";
  iteration: number;
  storyId: string;
  storyTitle: string;
}

interface IterationFooter {
  kind: "iteration-end";
  iteration: number;
  success: boolean;
}

interface BlockGroup {
  kind: "blocks";
  blocks: ChatBlock[];
}

interface TextLine {
  kind: "text";
  html: string;
}

type RenderItem = IterationHeader | IterationFooter | BlockGroup | TextLine;

// --------------- Helpers ---------------

function findToolNameByToolId(blocks: ChatBlock[], toolId: string): string | undefined {
  for (const block of blocks) {
    if (block.type === "tool_use" && block.toolId === toolId) {
      return block.toolName;
    }
  }
  return undefined;
}

/** Render a ChatBlock array using the shared chat/ components */
function BlocksRenderer({
  blocks,
  isStreaming,
}: {
  blocks: ChatBlock[];
  isStreaming: boolean;
}) {
  return (
    <>
      {blocks.map((block, idx) => {
        const isLast = idx === blocks.length - 1;
        const showPulse =
          isStreaming &&
          isLast &&
          block.type !== "tool_result" &&
          !block.isComplete;

        return (
          <div
            key={idx}
            className={
              showPulse
                ? "border-l-2 border-blue-400 animate-pulse pl-1"
                : ""
            }
          >
            {block.type === "thinking" && (
              <ThinkingBlock
                content={block.content}
                isComplete={block.isComplete}
              />
            )}
            {block.type === "text" && (
              <div className="prose prose-invert prose-sm max-w-none [&_pre]:my-2 [&_pre]:p-0 [&_pre]:bg-transparent">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                  {block.content}
                </ReactMarkdown>
              </div>
            )}
            {block.type === "tool_use" && (
              <ToolCallBlock
                toolName={block.toolName}
                toolId={block.toolId}
                input={block.input}
                isComplete={block.isComplete}
              />
            )}
            {block.type === "tool_result" && (
              <ToolResultBlock
                toolId={block.toolId}
                content={block.content}
                isError={block.isError}
                toolName={findToolNameByToolId(blocks, block.toolId)}
              />
            )}
          </div>
        );
      })}
    </>
  );
}

// --------------- Main Component ---------------

export default function TerminalOutput({ taskId }: { taskId: string | null }) {
  // Completed render items (past iterations + text lines)
  const [items, setItems] = useState<RenderItem[]>([]);
  // Current iteration's live blocks (streaming)
  const currentBlocksRef = useRef<ChatBlock[]>([]);
  const [currentBlocks, setCurrentBlocks] = useState<ChatBlock[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);

  const [exitCode, setExitCode] = useState<number | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const autoScrollRef = useRef(true);
  const wsRef = useRef<WebSocket | null>(null);
  const prevTaskIdRef = useRef<string | null>(null);

  // Auto-scroll logic
  const handleScroll = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 30;
    autoScrollRef.current = atBottom;
  }, []);

  useEffect(() => {
    if (autoScrollRef.current && containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  }, [items, currentBlocks]);

  // Process a single WsMessage
  const processMessage = useCallback((msg: WsMessage) => {
    if (msg.type === "iteration-start") {
      // Snapshot current blocks into completed items, then start fresh
      setCurrentBlocks((prev) => {
        if (prev.length > 0) {
          setItems((items) => [
            ...items,
            { kind: "blocks", blocks: prev } as RenderItem,
          ]);
        }
        return [];
      });
      currentBlocksRef.current = [];
      setIsStreaming(true);

      setItems((prev) => [
        ...prev,
        {
          kind: "iteration-start",
          iteration: msg.iteration ?? 0,
          storyId: msg.storyId ?? "",
          storyTitle: msg.storyTitle ?? "",
        },
      ]);
    } else if (msg.type === "iteration-end") {
      // Snapshot current blocks, add footer
      const finalBlocks = currentBlocksRef.current;
      currentBlocksRef.current = [];
      setCurrentBlocks([]);
      setIsStreaming(false);

      setItems((prev) => {
        const next = [...prev];
        if (finalBlocks.length > 0) {
          next.push({ kind: "blocks", blocks: finalBlocks });
        }
        next.push({
          kind: "iteration-end",
          iteration: msg.iteration ?? 0,
          success: msg.success ?? false,
        });
        return next;
      });
    } else if (msg.type === "stream-event" && msg.event) {
      const updated = parseStreamEvent(currentBlocksRef.current, msg.event);
      currentBlocksRef.current = updated;
      setCurrentBlocks(updated);
      setIsStreaming(true);
    } else if (msg.type === "progress-update") {
      // Handled by ProgressPanel, ignore here
    } else if (msg.type === "replay" && msg.lines) {
      // Replay: lines are serialized WsMessage JSON strings
      const replayItems: RenderItem[] = [];
      let replayBlocks: ChatBlock[] = [];

      for (const line of msg.lines) {
        if (!line) continue;
        try {
          const replayMsg: WsMessage = JSON.parse(line);
          if (replayMsg.type === "iteration-start") {
            if (replayBlocks.length > 0) {
              replayItems.push({ kind: "blocks", blocks: replayBlocks });
              replayBlocks = [];
            }
            replayItems.push({
              kind: "iteration-start",
              iteration: replayMsg.iteration ?? 0,
              storyId: replayMsg.storyId ?? "",
              storyTitle: replayMsg.storyTitle ?? "",
            });
          } else if (replayMsg.type === "iteration-end") {
            if (replayBlocks.length > 0) {
              replayItems.push({ kind: "blocks", blocks: replayBlocks });
              replayBlocks = [];
            }
            replayItems.push({
              kind: "iteration-end",
              iteration: replayMsg.iteration ?? 0,
              success: replayMsg.success ?? false,
            });
          } else if (replayMsg.type === "stream-event" && replayMsg.event) {
            replayBlocks = parseStreamEvent(replayBlocks, replayMsg.event);
          } else if (replayMsg.type === "stdout" || replayMsg.type === "stderr") {
            // Legacy text lines
            if (replayMsg.data) {
              const textLines = replayMsg.data.split("\n").filter((l) => l !== "");
              for (const tl of textLines) {
                replayItems.push({ kind: "text", html: convert.toHtml(tl) });
              }
            }
          }
        } catch {
          // Not JSON — treat as raw text
          replayItems.push({ kind: "text", html: convert.toHtml(line) });
        }
      }

      // If there are still unfinished blocks from replay, set as current streaming blocks
      if (replayBlocks.length > 0) {
        currentBlocksRef.current = replayBlocks;
        setCurrentBlocks(replayBlocks);
        setIsStreaming(true);
      }

      setItems(replayItems);
    } else if (msg.type === "stdout" || msg.type === "stderr") {
      // Legacy text fallback
      if (msg.data) {
        const newLines = msg.data.split("\n").filter((l) => l !== "");
        if (newLines.length > 0) {
          setItems((prev) => [
            ...prev,
            ...newLines.map((l) => ({ kind: "text" as const, html: convert.toHtml(l) })),
          ]);
        }
      }
    } else if (msg.type === "exit") {
      // Snapshot any remaining current blocks
      const finalBlocks = currentBlocksRef.current;
      if (finalBlocks.length > 0) {
        currentBlocksRef.current = [];
        setCurrentBlocks([]);
        setIsStreaming(false);
        setItems((prev) => [
          ...prev,
          { kind: "blocks", blocks: finalBlocks },
        ]);
      }
      setExitCode(msg.code ?? -1);
    }
  }, []);

  // WebSocket connection
  useEffect(() => {
    // Reset when taskId changes
    if (prevTaskIdRef.current !== taskId) {
      prevTaskIdRef.current = taskId;
      setItems([]);
      currentBlocksRef.current = [];
      setCurrentBlocks([]);
      setIsStreaming(false);
      setExitCode(null);
      autoScrollRef.current = true;
    }

    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }

    if (!taskId) return;

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(
      `${protocol}//${window.location.host}/api/ralph/ws?taskId=${taskId}`
    );
    wsRef.current = ws;

    ws.onmessage = (event) => {
      try {
        const msg: WsMessage = JSON.parse(event.data);
        processMessage(msg);
      } catch {
        // ignore parse errors
      }
    };

    ws.onerror = () => {
      // Will reconnect via status polling
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [taskId, processMessage]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-gray-700">
      {/* Header */}
      <div className="flex items-center gap-2 border-b border-gray-700 bg-[#252525] px-4 py-2">
        <div className="flex gap-1.5">
          <span className="h-3 w-3 rounded-full bg-[#ff5f57]" />
          <span className="h-3 w-3 rounded-full bg-[#febc2e]" />
          <span className="h-3 w-3 rounded-full bg-[#28c840]" />
        </div>
        <span className="ml-2 text-xs text-gray-400">Ralph Terminal</span>
      </div>

      {/* Output area */}
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto bg-[#1e1e1e] p-4 text-sm leading-relaxed text-[#d4d4d4]"
        style={{ minHeight: "400px" }}
      >
        {!taskId && items.length === 0 && currentBlocks.length === 0 && (
          <p className="text-gray-500">等待 Ralph 启动...</p>
        )}

        {/* Completed items */}
        {items.map((item, i) => {
          if (item.kind === "iteration-start") {
            return (
              <div
                key={`item-${i}`}
                className="my-3 bg-blue-900/30 text-blue-300 text-center py-2 font-mono text-sm rounded"
              >
                ═══ 迭代 {item.iteration} — {item.storyId}: {item.storyTitle} ═══
              </div>
            );
          }
          if (item.kind === "iteration-end") {
            return (
              <div
                key={`item-${i}`}
                className={`my-2 text-center py-1 font-mono text-sm ${
                  item.success
                    ? "text-green-400"
                    : "text-red-400"
                }`}
              >
                {item.success ? "✓" : "✗"} 迭代 {item.iteration} {item.success ? "完成" : "失败"}
              </div>
            );
          }
          if (item.kind === "blocks") {
            return (
              <div key={`item-${i}`} className="my-1">
                <BlocksRenderer blocks={item.blocks} isStreaming={false} />
              </div>
            );
          }
          if (item.kind === "text") {
            return (
              <div
                key={`item-${i}`}
                className="whitespace-pre-wrap break-all font-mono"
                dangerouslySetInnerHTML={{ __html: item.html }}
              />
            );
          }
          return null;
        })}

        {/* Current streaming blocks */}
        {currentBlocks.length > 0 && (
          <div className="my-1">
            <BlocksRenderer blocks={currentBlocks} isStreaming={isStreaming} />
          </div>
        )}

        {exitCode !== null && (
          <div className="mt-4 border-t border-gray-700 pt-2 text-gray-500">
            --- Ralph 执行完毕 (exit code: {exitCode}) ---
          </div>
        )}
      </div>
    </div>
  );
}
