"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import Convert from "ansi-to-html";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { RalphEvent, WsMessage } from "@/types";
import {
  applyBlockEvent,
  type ChatBlock,
} from "@/lib/stream-parser";
import ThinkingBlock from "@/components/chat/ThinkingBlock";
import ToolCallBlock from "@/components/chat/ToolCallBlock";
import ToolResultBlock from "@/components/chat/ToolResultBlock";
import CollapsibleIterationSection from "@/components/chat/CollapsibleIterationSection";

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
  const messageOffsetRef = useRef(0);
  const [currentBlocks, setCurrentBlocks] = useState<ChatBlock[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);

  const [exitCode, setExitCode] = useState<number | null>(null);
  const [expandedIterations, setExpandedIterations] = useState<Set<number>>(new Set());
  const currentIterationRef = useRef<number | null>(null);
  const autoExpandedIterationRef = useRef<number | null>(null);
  const pendingScrollIterationRef = useRef<number | null>(null);
  const iterationSectionRefs = useRef(new Map<number, HTMLDivElement>());
  const containerRef = useRef<HTMLDivElement>(null);
  const autoScrollRef = useRef(true);
  const wsRef = useRef<WebSocket | null>(null);
  const prevTaskIdRef = useRef<string | null>(null);

  // Auto-scroll: use wheel event to detect user scrolling up
  const userScrolledUpRef = useRef(false);

  const handleWheel = useCallback((e: WheelEvent) => {
    if (e.deltaY < 0) {
      userScrolledUpRef.current = true;
    }
  }, []);

  const handleScroll = useCallback(() => {
    if (!userScrolledUpRef.current) return;
    const el = containerRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    if (atBottom) {
      userScrolledUpRef.current = false;
    }
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.addEventListener("wheel", handleWheel, { passive: true });
    return () => el.removeEventListener("wheel", handleWheel);
  }, [handleWheel]);

  useEffect(() => {
    if (!userScrolledUpRef.current && containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  }, [items, currentBlocks]);

  // Process a single WsMessage
  const processMessage = useCallback((msg: WsMessage) => {
    if (msg.type === "iteration-start") {
      const newIteration = msg.iteration ?? 0;
      const previousAutoExpanded = autoExpandedIterationRef.current;

      // Auto-collapse the previously auto-expanded iteration, but keep
      // manually expanded completed iterations open.
      setExpandedIterations((prev) => {
        const next = new Set(prev);
        if (previousAutoExpanded !== null) {
          next.delete(previousAutoExpanded);
        }
        next.add(newIteration);
        return next;
      });
      currentIterationRef.current = newIteration;
      autoExpandedIterationRef.current = newIteration;
      pendingScrollIterationRef.current = newIteration;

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
      messageOffsetRef.current = 0;
      setIsStreaming(true);

      setItems((prev) => [
        ...prev,
        {
          kind: "iteration-start",
          iteration: newIteration,
          storyId: msg.storyId ?? "",
          storyTitle: msg.storyTitle ?? "",
        },
      ]);
    } else if (msg.type === "iteration-end") {
      const completedIteration = msg.iteration ?? 0;

      // Snapshot current blocks, add footer
      const finalBlocks = currentBlocksRef.current;
      currentBlocksRef.current = [];
      setCurrentBlocks([]);
      setIsStreaming(false);
      if (currentIterationRef.current === completedIteration) {
        currentIterationRef.current = null;
      }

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
      const event: RalphEvent = msg.event;
      switch (event.kind) {
        case "block_start":
        case "block_delta":
        case "block_stop":
        case "tool_result": {
          const updated = applyBlockEvent(
            currentBlocksRef.current,
            event,
            messageOffsetRef.current,
          );
          currentBlocksRef.current = updated;
          setCurrentBlocks(updated);
          setIsStreaming(true);
          break;
        }
        case "message_start": {
          const nonResultCount = currentBlocksRef.current.filter(
            (b) => b.type !== "tool_result",
          ).length;
          messageOffsetRef.current = nonResultCount;
          setIsStreaming(true);
          break;
        }
        case "result":
          // session stats — not rendered in terminal, preserve loading while child still alive
          break;
        case "raw":
          // Codex turn.started / Claude ping / etc. — keep loading state
          setIsStreaming(true);
          break;
      }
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
            const event: RalphEvent = replayMsg.event;
            if (
              event.kind === "block_start" ||
              event.kind === "block_delta" ||
              event.kind === "block_stop" ||
              event.kind === "tool_result"
            ) {
              replayBlocks = applyBlockEvent(replayBlocks, event);
            }
            // message_start / result / raw: not relevant for block replay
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

      // If there are still unfinished blocks from replay, restore them as the
      // active streaming content. Otherwise clear any stale live blocks.
      if (replayBlocks.length > 0) {
        currentBlocksRef.current = replayBlocks;
        setCurrentBlocks(replayBlocks);
        setIsStreaming(true);
      } else {
        currentBlocksRef.current = [];
        setCurrentBlocks([]);
        setIsStreaming(false);
      }

      setItems(replayItems);

      // Initialize iteration expansion from replay: only keep an unfinished
      // iteration expanded so completed history stays compact by default.
      const completedIterations = new Set<number>();
      let replayActiveIteration: number | null = null;
      for (const ri of replayItems) {
        if (ri.kind === "iteration-start") {
          replayActiveIteration = ri.iteration;
        } else if (ri.kind === "iteration-end") {
          completedIterations.add(ri.iteration);
          if (replayActiveIteration === ri.iteration) {
            replayActiveIteration = null;
          }
        }
      }

      if (replayActiveIteration !== null && !completedIterations.has(replayActiveIteration)) {
        setExpandedIterations(new Set([replayActiveIteration]));
        currentIterationRef.current = replayActiveIteration;
        autoExpandedIterationRef.current = replayActiveIteration;
      } else {
        setExpandedIterations(new Set());
        currentIterationRef.current = null;
        autoExpandedIterationRef.current = null;
      }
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
      setExpandedIterations(new Set());
      messageOffsetRef.current = 0;
      currentIterationRef.current = null;
      autoExpandedIterationRef.current = null;
      pendingScrollIterationRef.current = null;
      iterationSectionRefs.current.clear();
      userScrolledUpRef.current = false;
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

  useEffect(() => {
    const pendingIteration = pendingScrollIterationRef.current;
    if (pendingIteration === null) return;

    const target = iterationSectionRefs.current.get(pendingIteration);
    if (!target) return;

    const frameId = window.requestAnimationFrame(() => {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
      pendingScrollIterationRef.current = null;
    });

    return () => window.cancelAnimationFrame(frameId);
  }, [items]);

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

        {/* Completed items — grouped by iteration */}
        {(() => {
          // Group items into iteration groups and standalone items
          const groups: Array<{
            type: "iteration";
            header: IterationHeader;
            footer: IterationFooter | null;
            children: RenderItem[];
          } | {
            type: "standalone";
            item: RenderItem;
            index: number;
          }> = [];

          let curHeader: IterationHeader | null = null;
          let curChildren: RenderItem[] = [];

          items.forEach((item, i) => {
            if (item.kind === "iteration-start") {
              // Close previous group if unclosed
              if (curHeader) {
                groups.push({ type: "iteration", header: curHeader, footer: null, children: curChildren });
              }
              curHeader = item;
              curChildren = [];
            } else if (item.kind === "iteration-end") {
              if (curHeader) {
                groups.push({ type: "iteration", header: curHeader, footer: item, children: curChildren });
                curHeader = null;
                curChildren = [];
              }
            } else if (curHeader) {
              curChildren.push(item);
            } else {
              groups.push({ type: "standalone", item, index: i });
            }
          });
          // Unclosed group (current iteration in progress)
          if (curHeader) {
            groups.push({ type: "iteration", header: curHeader, footer: null, children: curChildren });
          }

          return groups.map((group, gi) => {
            if (group.type === "standalone") {
              const item = group.item;
              if (item.kind === "blocks") {
                return <div key={`s-${gi}`} className="my-1"><BlocksRenderer blocks={item.blocks} isStreaming={false} /></div>;
              }
              if (item.kind === "text") {
                return <div key={`s-${gi}`} className="whitespace-pre-wrap break-all font-mono" dangerouslySetInnerHTML={{ __html: item.html }} />;
              }
              return null;
            }

            // Iteration group
            const { header, footer, children } = group;
            const isComplete = footer !== null;
            const iterNum = header.iteration;
            const isExpanded = expandedIterations.has(iterNum);

            // Check if this is the last group and it's unclosed (in-progress) — include currentBlocks
            const isLastUnclosed = !isComplete && gi === groups.length - 1;

            return (
              <div
                key={`iter-${iterNum}`}
                ref={(node) => {
                  if (node) {
                    iterationSectionRefs.current.set(iterNum, node);
                  } else {
                    iterationSectionRefs.current.delete(iterNum);
                  }
                }}
              >
                <CollapsibleIterationSection
                  iterationNumber={iterNum}
                  storyId={header.storyId}
                  storyTitle={header.storyTitle}
                  success={isComplete ? (footer?.success ?? null) : null}
                  defaultExpanded={!isComplete}
                  expanded={isExpanded}
                  onToggle={() => {
                    if (isComplete && autoExpandedIterationRef.current === iterNum) {
                      autoExpandedIterationRef.current = null;
                    }
                    setExpandedIterations((prev) => {
                      const next = new Set(prev);
                      if (next.has(iterNum)) next.delete(iterNum);
                      else next.add(iterNum);
                      return next;
                    });
                  }}
                >
                  {children.map((child, ci) => {
                    if (child.kind === "blocks") {
                      return <div key={ci} className="my-1"><BlocksRenderer blocks={child.blocks} isStreaming={false} /></div>;
                    }
                    if (child.kind === "text") {
                      return <div key={ci} className="whitespace-pre-wrap break-all font-mono" dangerouslySetInnerHTML={{ __html: child.html }} />;
                    }
                    return null;
                  })}
                  {/* Include current streaming blocks inside the active iteration */}
                  {isLastUnclosed && currentBlocks.length > 0 && (
                    <div className="my-1">
                      <BlocksRenderer blocks={currentBlocks} isStreaming={isStreaming} />
                    </div>
                  )}
                  {/* Pre-first-block placeholder — shown for Codex (no token-level streaming)
                      where the agent may be reasoning for several seconds before the first block. */}
                  {isLastUnclosed && isStreaming && currentBlocks.length === 0 && (
                    <div className="my-2 flex items-center gap-2 text-xs text-gray-400 italic">
                      <span className="inline-block h-1.5 w-1.5 rounded-full bg-blue-400 animate-pulse" />
                      Agent thinking…
                    </div>
                  )}
                </CollapsibleIterationSection>
              </div>
            );
          });
        })()}

        {/* Current streaming blocks — only if no iteration group is active */}
        {currentBlocks.length > 0 && currentIterationRef.current === null && (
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
