"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import type { ChatMessage, ClaudeWsMessage } from "@/types";
import { formatRelativeTime } from "@/lib/format-utils";
import {
  parseStreamEvent,
  parseToolResult,
  updateStats,
  type ChatBlock,
  type SessionStats,
} from "@/lib/stream-parser";
import ThinkingBlock from "@/components/chat/ThinkingBlock";
import ToolCallBlock from "@/components/chat/ToolCallBlock";
import ToolResultBlock from "@/components/chat/ToolResultBlock";

/** Enhanced code block with language label and copy button */
function CodeBlock({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLElement> & { children?: React.ReactNode }) {
  const [copied, setCopied] = useState(false);
  const match = /language-(\w+)/.exec(className || "");
  const codeString = String(children).replace(/\n$/, "");

  // Block code: has language class
  if (match) {
    const language = match[1];

    const handleCopy = () => {
      navigator.clipboard.writeText(codeString);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    };

    return (
      <div>
        <div className="flex items-center justify-between bg-[#2d333b] rounded-t-lg px-3 py-1.5">
          <span className="text-xs text-gray-400 font-mono">{language}</span>
          <button
            onClick={handleCopy}
            className="text-xs text-gray-400 hover:text-gray-200 transition-colors"
          >
            {copied ? (
              <span className="text-green-400">✓ 已复制</span>
            ) : (
              "复制"
            )}
          </button>
        </div>
        <div className="rounded-b-lg overflow-hidden">
          <SyntaxHighlighter
            style={oneDark}
            language={language}
            PreTag="div"
            customStyle={{ margin: 0, borderRadius: 0 }}
          >
            {codeString}
          </SyntaxHighlighter>
        </div>
      </div>
    );
  }

  // Inline code
  return (
    <code className={`bg-gray-700/50 px-1.5 py-0.5 rounded ${className || ""}`} {...props}>
      {children}
    </code>
  );
}

interface PrdData {
  project: string;
  branchName: string;
  description?: string;
  userStories: Array<{
    id: string;
    title: string;
    description?: string;
    acceptanceCriteria?: string[];
    priority?: number;
    passes?: boolean;
  }>;
}

interface SessionSummary {
  sessionId: string;
  projectPath: string;
  projectName: string;
  status: "idle" | "busy";
  createdAt: number;
  messageCount: number;
  lastMessage: string | null;
}

interface ChatPanelProps {
  sessionId: string | null;
  projectPath?: string;
  pendingMessage?: string | null;
  onPendingMessageConsumed?: () => void;
  onPrdSaved?: () => void;
  onSessionChange?: (sessionId: string) => void;
}

function PrdStoryItem({ story }: { story: PrdData["userStories"][number] }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="rounded border border-gray-700 bg-gray-800">
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-gray-750"
      >
        <span className="text-gray-500">{expanded ? "▼" : "▶"}</span>
        <span className="font-medium text-gray-200">{story.id}</span>
        <span className="text-gray-400">—</span>
        <span className="text-gray-300 truncate">{story.title}</span>
      </button>
      {expanded && story.acceptanceCriteria && (
        <ul className="border-t border-gray-700 px-3 py-2 space-y-1">
          {story.acceptanceCriteria.map((ac, j) => (
            <li key={j} className="text-xs text-gray-400 pl-4 relative before:absolute before:left-1 before:top-1.5 before:h-1 before:w-1 before:rounded-full before:bg-gray-600">
              {ac}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Extract PRD JSON from a message's ```json ... ``` code blocks */
function extractPrd(content: string): PrdData | null {
  const regex = /```json\s*\n([\s\S]*?)```/g;
  let match;
  while ((match = regex.exec(content)) !== null) {
    try {
      const parsed = JSON.parse(match[1]);
      if (parsed.project && parsed.branchName && Array.isArray(parsed.userStories)) {
        return parsed as PrdData;
      }
    } catch {
      // not valid JSON, try next block
    }
  }
  return null;
}

/** Find the toolName for a ToolResultBlock by matching toolId against ToolUseBlocks */
function findToolNameByToolId(blocks: ChatBlock[], toolId: string): string | undefined {
  for (const block of blocks) {
    if (block.type === "tool_use" && block.toolId === toolId) {
      return block.toolName;
    }
  }
  return undefined;
}

/** Render a ChatBlock array as rich UI */
function AssistantBlocks({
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
                <ReactMarkdown
                  remarkPlugins={[remarkGfm]}
                  components={{ code: CodeBlock }}
                >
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

export default function ChatPanel({ sessionId, projectPath, pendingMessage, onPendingMessageConsumed, onPrdSaved, onSessionChange }: ChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const autoScrollRef = useRef(true);
  const wsRef = useRef<WebSocket | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Stream parsing state for current assistant message
  const chatBlocksRef = useRef<ChatBlock[]>([]);
  const chatMsgOffsetRef = useRef(0);
  const [chatBlocks, setChatBlocks] = useState<ChatBlock[]>([]);

  // Send error state
  const [sendError, setSendError] = useState(false);
  const lastSentMessageRef = useRef<string>("");

  // Session stats
  const [sessionStats, setSessionStats] = useState<SessionStats>({
    durationMs: 0,
    totalCostUsd: 0,
    inputTokens: 0,
    outputTokens: 0,
    toolCallCount: 0,
    filesChanged: new Map(),
  });
  const [turnCount, setTurnCount] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [filesExpanded, setFilesExpanded] = useState(false);

  // Session sidebar state
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sessionList, setSessionList] = useState<SessionSummary[]>([]);

  // Fetch session list when sidebar opens
  useEffect(() => {
    if (!sidebarOpen) return;
    let cancelled = false;
    const fetchSessions = async () => {
      try {
        const res = await fetch("/api/claude/sessions");
        const data: { sessions: SessionSummary[] } = await res.json();
        if (!cancelled) setSessionList(data.sessions);
      } catch {
        // ignore
      }
    };
    fetchSessions();
    // Refresh every 10s while sidebar is open
    const interval = setInterval(fetchSessions, 10000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [sidebarOpen]);

  // PRD bar state (bottom fixed bar, detected on claude-done)
  const [detectedPrd, setDetectedPrd] = useState<PrdData | null>(null);
  const [prdPreviewOpen, setPrdPreviewOpen] = useState(false);
  const [prdSaved, setPrdSaved] = useState(false);
  const [prdSaving, setPrdSaving] = useState(false);
  const [prdSaveError, setPrdSaveError] = useState<string | null>(null);

  // Streaming timer: start on streaming, stop when done
  useEffect(() => {
    if (streaming) {
      setElapsedSeconds(0);
      timerRef.current = setInterval(() => {
        setElapsedSeconds((s) => s + 1);
      }, 1000);
    } else {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [streaming]);

  // Auto-scroll: use wheel event to detect user scrolling up
  const userScrolledUpRef = useRef(false);

  // Wheel up = user wants to read history, stop auto-scroll
  const handleWheel = useCallback((e: WheelEvent) => {
    if (e.deltaY < 0) {
      // Scrolling up
      userScrolledUpRef.current = true;
    }
  }, []);

  // Re-enable auto-scroll when user scrolls back to bottom
  const handleScroll = useCallback(() => {
    if (!userScrolledUpRef.current) return;
    const el = messagesContainerRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    if (atBottom) {
      userScrolledUpRef.current = false;
    }
  }, []);

  // Attach wheel listener (passive)
  useEffect(() => {
    const el = messagesContainerRef.current;
    if (!el) return;
    el.addEventListener("wheel", handleWheel, { passive: true });
    return () => el.removeEventListener("wheel", handleWheel);
  }, [handleWheel]);

  useEffect(() => {
    if (!userScrolledUpRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: "instant" });
    }
  }, [messages, chatBlocks]);

  // Load message history when sessionId changes
  useEffect(() => {
    if (!sessionId) {
      setMessages([]);
      return;
    }
    const loadHistory = async () => {
      try {
        const res = await fetch(`/api/claude/history?sessionId=${sessionId}`);
        const data: { messages: ChatMessage[] } = await res.json();
        if (data.messages) {
          setMessages(data.messages);
        }
      } catch {
        // ignore
      }
    };
    loadHistory();
  }, [sessionId]);

  // WebSocket connection for streaming
  useEffect(() => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }

    if (!sessionId) return;

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(
      `${protocol}//${window.location.host}/api/claude/ws?sessionId=${sessionId}`
    );
    wsRef.current = ws;

    ws.onmessage = (event) => {
      try {
        const msg: ClaudeWsMessage = JSON.parse(event.data);

        if (msg.type === "stream-event" && msg.event) {
          setStreaming(true);

          // Ensure there's a streaming assistant message
          setMessages((prev) => {
            const last = prev[prev.length - 1];
            if (last && last.role === "assistant" && last.status === "streaming") {
              return prev;
            }
            return [
              ...prev,
              {
                role: "assistant",
                content: "",
                timestamp: msg.timestamp,
                status: "streaming",
              },
            ];
          });

          // Track message boundaries for correct block indexing
          if (msg.event.type === "message_start") {
            chatMsgOffsetRef.current = chatBlocksRef.current.filter((b) => b.type !== "tool_result").length;
          }
          // Update blocks via ref for performance, then batch setState
          chatBlocksRef.current = parseStreamEvent(chatBlocksRef.current, msg.event, chatMsgOffsetRef.current);
          setChatBlocks([...chatBlocksRef.current]);
        } else if (msg.type === "tool-result" && msg.data) {
          try {
            const data = JSON.parse(msg.data);
            chatBlocksRef.current = parseToolResult(chatBlocksRef.current, data);
            setChatBlocks([...chatBlocksRef.current]);
          } catch {
            // ignore parse errors
          }
        } else if (msg.type === "claude-stdout" && msg.data) {
          // Legacy fallback: plain text streaming (no stream-event)
          setStreaming(true);
          setMessages((prev) => {
            const last = prev[prev.length - 1];
            if (last && last.role === "assistant" && last.status === "streaming") {
              return [
                ...prev.slice(0, -1),
                { ...last, content: last.content + msg.data },
              ];
            }
            return [
              ...prev,
              {
                role: "assistant",
                content: msg.data!,
                timestamp: msg.timestamp,
                status: "streaming",
              },
            ];
          });
        } else if (msg.type === "claude-done") {
          setStreaming(false);
          setSending(false);

          // Snapshot blocks into the message
          const finalBlocks = [...chatBlocksRef.current];

          // Accumulate session stats
          setTurnCount((c) => c + 1);
          if (msg.stats) {
            setSessionStats((prev) => ({
              ...prev,
              durationMs: prev.durationMs + (msg.stats!.durationMs || 0),
              totalCostUsd: prev.totalCostUsd + (msg.stats!.totalCostUsd || 0),
              inputTokens: prev.inputTokens + (msg.stats!.inputTokens || 0),
              outputTokens: prev.outputTokens + (msg.stats!.outputTokens || 0),
            }));
          }
          // Update tool call count and file changes from blocks
          if (finalBlocks.length > 0) {
            setSessionStats((prev) => updateStats(prev, finalBlocks));
          }

          setMessages((prev) => {
            const last = prev[prev.length - 1];
            if (last && last.role === "assistant" && last.status === "streaming") {
              const doneMsg = {
                ...last,
                status: "done" as const,
                blocks: finalBlocks.length > 0 ? finalBlocks : undefined,
                stats: msg.stats ?? last.stats,
              };
              // Detect PRD from completed message content
              const prd = extractPrd(doneMsg.content);
              if (prd) {
                setDetectedPrd(prd);
                setPrdSaved(false);
                setPrdPreviewOpen(false);
                setPrdSaveError(null);
              }
              return [...prev.slice(0, -1), doneMsg];
            }
            return prev;
          });

          // Reset blocks for next message
          chatBlocksRef.current = [];
          chatMsgOffsetRef.current = 0;
          setChatBlocks([]);
        } else if (msg.type === "claude-error") {
          setStreaming(false);
          setSending(false);

          // Reset blocks
          chatBlocksRef.current = [];
          setChatBlocks([]);

          setMessages((prev) => {
            const last = prev[prev.length - 1];
            if (last && last.role === "assistant" && last.status === "streaming") {
              return [
                ...prev.slice(0, -1),
                {
                  ...last,
                  content: last.content + `\n\n**Error:** ${msg.data ?? "Unknown error"}`,
                  status: "done" as const,
                },
              ];
            }
            return [
              ...prev,
              {
                role: "assistant",
                content: `**Error:** ${msg.data ?? "Unknown error"}`,
                timestamp: msg.timestamp,
                status: "done",
              },
            ];
          });
        }
      } catch {
        // ignore parse errors
      }
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [sessionId]);

  // Handle pending message from parent (e.g., PRD generation)
  const pendingConsumedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!pendingMessage || !sessionId || sending || pendingConsumedRef.current === pendingMessage) return;
    pendingConsumedRef.current = pendingMessage;

    const userMsg: ChatMessage = {
      role: "user",
      content: pendingMessage,
      timestamp: Date.now(),
      status: "done",
    };
    setMessages((prev) => [...prev, userMsg]);
    setSending(true);

    fetch("/api/claude/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, message: pendingMessage }),
    }).catch(() => {
      setSending(false);
    });

    onPendingMessageConsumed?.();
  }, [pendingMessage, sessionId, sending, onPendingMessageConsumed]);

  const handleSend = async () => {
    const trimmed = input.trim();
    if (!trimmed || !sessionId || sending) return;

    const userMessage: ChatMessage = {
      role: "user",
      content: trimmed,
      timestamp: Date.now(),
      status: "done",
    };
    setMessages((prev) => [...prev, userMessage]);
    setInput("");
    setSending(true);
    lastSentMessageRef.current = trimmed;

    // Reset textarea height
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }

    try {
      setSendError(false);
      const res = await fetch("/api/claude/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, message: trimmed }),
      });
      if (!res.ok) {
        setSending(false);
        setSendError(true);
      }
    } catch {
      setSending(false);
      setSendError(true);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Skip if IME is composing (e.g. Chinese/Japanese input selecting candidates)
    if (e.nativeEvent.isComposing || e.key === "Process") return;

    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
      return;
    }

    const modKey = e.metaKey || e.ctrlKey;

    // Cmd/Ctrl+C: interrupt streaming (only when input is empty)
    if (modKey && e.key === "c" && !input.trim() && streaming) {
      e.preventDefault();
      fetch("/api/claude/stop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      }).catch(() => {});
      return;
    }

    // Cmd/Ctrl+L: clear screen
    if (modKey && e.key === "l") {
      e.preventDefault();
      setMessages([]);
      chatBlocksRef.current = [];
      setChatBlocks([]);
      setSessionStats({
        durationMs: 0,
        totalCostUsd: 0,
        inputTokens: 0,
        outputTokens: 0,
        toolCallCount: 0,
        filesChanged: new Map(),
      });
      setTurnCount(0);
      setElapsedSeconds(0);
      setFilesExpanded(false);
      setDetectedPrd(null);
      setPrdPreviewOpen(false);
      return;
    }
  };

  // Auto-resize textarea
  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    const el = e.target;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 150) + "px";
  };

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden rounded-lg border border-gray-700">
      {/* Session history sidebar */}
      <div
        className="flex-shrink-0 overflow-y-auto bg-[#161b22] transition-all duration-200"
        style={{ width: sidebarOpen ? 240 : 0 }}
      >
        {sidebarOpen && (
          <div className="w-[240px]">
            <div className="px-3 py-2 border-b border-gray-700">
              <span className="text-xs font-medium text-gray-400">会话历史</span>
            </div>
            {sessionList.length === 0 && (
              <p className="px-3 py-4 text-xs text-gray-500">暂无会话</p>
            )}
            {sessionList.map((s) => {
              const isActive = s.sessionId === sessionId;
              return (
                <button
                  key={s.sessionId}
                  onClick={() => {
                    onSessionChange?.(s.sessionId);
                    setSidebarOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2.5 border-b border-gray-700/50 hover:bg-gray-800/50 transition-colors ${
                    isActive ? "bg-blue-900/30 border-l-2 border-l-blue-500" : ""
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-gray-200 truncate">{s.projectName}</span>
                    <span className={`ml-1 h-1.5 w-1.5 rounded-full flex-shrink-0 ${s.status === "busy" ? "bg-blue-400" : "bg-gray-600"}`} />
                  </div>
                  <div className="mt-0.5 text-[10px] text-gray-500">
                    {s.messageCount} 条消息 · {formatRelativeTime(s.createdAt)}
                  </div>
                  {s.lastMessage && (
                    <p className="mt-0.5 text-[10px] text-gray-500 truncate">{s.lastMessage}</p>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Main chat area */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-2 border-b border-gray-700 bg-[#252525] px-4 py-2">
        <button
          onClick={() => setSidebarOpen(!sidebarOpen)}
          className="text-gray-400 hover:text-gray-200 transition-colors text-sm"
          title="会话历史"
        >
          ☰
        </button>
        <div className="flex gap-1.5">
          <span className="h-3 w-3 rounded-full bg-[#ff5f57]" />
          <span className="h-3 w-3 rounded-full bg-[#febc2e]" />
          <span className="h-3 w-3 rounded-full bg-[#28c840]" />
        </div>
        <span className="ml-2 text-xs text-gray-400">Claude Chat</span>
        {sessionId && (
          <span className="ml-auto text-xs text-gray-500 font-mono">
            {sessionId.slice(0, 8)}...
          </span>
        )}
      </div>

      {/* Messages area */}
      <div ref={messagesContainerRef} onScroll={handleScroll} className="flex-1 overflow-y-auto bg-[#0d1117] p-0" style={{ minHeight: "400px" }}>
        {!sessionId && (
          <p className="text-gray-500 text-sm p-4">请先选择项目路径并校验通过，将自动创建 Claude 会话。</p>
        )}

        {sessionId && messages.length === 0 && !streaming && (
          <p className="text-gray-500 text-sm p-4">会话已创建，输入消息开始对话。</p>
        )}

        {messages.map((msg, i) => {
          const isLastAssistant =
            msg.role === "assistant" &&
            msg.status === "streaming" &&
            i === messages.length - 1;

          // Determine whether to render blocks or fallback to markdown
          const blocksToRender = isLastAssistant
            ? chatBlocks
            : msg.blocks;
          const hasBlocks = blocksToRender && blocksToRender.length > 0;

          return (
            <div key={i} className="border-b border-gray-700/50">
              <div className="relative px-4 py-3">
                {/* Relative timestamp */}
                <span className="absolute right-4 top-3 text-xs text-gray-600">
                  {formatRelativeTime(msg.timestamp)}
                </span>

                {msg.role === "user" ? (
                  /* User message: terminal prompt style */
                  <div className="bg-[#1a1a2e]/50 rounded px-3 py-2">
                    <div className="flex items-start gap-2">
                      <span className="text-green-400 font-mono flex-shrink-0 select-none">❯</span>
                      <p className="font-mono text-gray-100 text-sm whitespace-pre-wrap pr-16">{msg.content}</p>
                    </div>
                  </div>
                ) : (
                  /* Assistant message */
                  <div>
                    <span className="text-blue-400 font-bold text-xs mb-1 inline-block">Claude</span>
                    {hasBlocks ? (
                      /* Rich block rendering */
                      <AssistantBlocks
                        blocks={blocksToRender!}
                        isStreaming={isLastAssistant}
                      />
                    ) : (
                      /* Fallback: plain Markdown rendering */
                      <div className="prose prose-invert prose-sm max-w-none [&_pre]:my-2 [&_pre]:p-0 [&_pre]:bg-transparent pr-16">
                        <ReactMarkdown
                          remarkPlugins={[remarkGfm]}
                          components={{ code: CodeBlock }}
                        >
                          {msg.content}
                        </ReactMarkdown>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {/* Thinking indicator (only when no stream events yet) */}
        {sending && !streaming && (
          <div className="border-b border-gray-700/50 px-4 py-3">
            <span className="text-blue-400 font-bold text-xs mb-1 inline-block">Claude</span>
            <div className="flex items-center gap-2 text-sm text-gray-400">
              <span className="flex gap-1">
                <span className="h-2 w-2 rounded-full bg-gray-500 animate-pulse" style={{ animationDelay: "0ms" }} />
                <span className="h-2 w-2 rounded-full bg-gray-500 animate-pulse" style={{ animationDelay: "200ms" }} />
                <span className="h-2 w-2 rounded-full bg-gray-500 animate-pulse" style={{ animationDelay: "400ms" }} />
              </span>
              <span>思考中...</span>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Stats bar */}
      {(turnCount > 0 || streaming) && (
        <div className="border-t border-gray-700 bg-[#1c2128] px-4 py-1.5">
          <div className="flex items-center justify-between text-xs text-gray-500">
            <div className="flex items-center gap-3">
              {streaming ? (
                <span className="text-blue-400 font-mono tabular-nums">
                  ⏱ {elapsedSeconds}s
                </span>
              ) : (
                <span>{turnCount} 轮对话</span>
              )}
              {(sessionStats.inputTokens + sessionStats.outputTokens) > 0 && (
                <span>
                  {((sessionStats.inputTokens + sessionStats.outputTokens) / 1000).toFixed(1)}k tokens
                </span>
              )}
              {sessionStats.totalCostUsd > 0 && (
                <span>${sessionStats.totalCostUsd.toFixed(4)}</span>
              )}
              {sessionStats.toolCallCount > 0 && (
                <span>🔧 {sessionStats.toolCallCount}</span>
              )}
            </div>
            {sessionStats.filesChanged.size > 0 && (
              <button
                onClick={() => setFilesExpanded(!filesExpanded)}
                className="flex items-center gap-1 hover:text-gray-300 transition-colors"
              >
                <span>📁 {sessionStats.filesChanged.size} 个文件</span>
                <span className="text-[10px]">{filesExpanded ? "▼" : "▶"}</span>
              </button>
            )}
          </div>
          {filesExpanded && sessionStats.filesChanged.size > 0 && (
            <div className="mt-1.5 pt-1.5 border-t border-gray-700/50 space-y-0.5">
              {Array.from(sessionStats.filesChanged.entries())
                .sort(([, a], [, b]) => {
                  const order = { created: 0, modified: 1, read: 2 };
                  return order[a] - order[b];
                })
                .map(([filePath, action]) => (
                  <div key={filePath} className="flex items-center gap-2 text-xs font-mono">
                    <span
                      className={
                        action === "created"
                          ? "text-green-400"
                          : action === "modified"
                            ? "text-yellow-400"
                            : "text-gray-500"
                      }
                    >
                      {action === "created" ? "+" : action === "modified" ? "~" : "→"}
                    </span>
                    <span className="text-gray-400 truncate">{filePath}</span>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}

      {/* PRD action bar */}
      {detectedPrd && (
        <div className="border-t border-gray-700 bg-[#1c2128] px-4 py-2 animate-in slide-in-from-bottom duration-300">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span className="text-xs font-medium text-gray-300">{detectedPrd.project}</span>
              <span className="text-xs text-gray-500">{detectedPrd.userStories.length} 个用户故事</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setPrdPreviewOpen(!prdPreviewOpen)}
                className="rounded-md border border-gray-600 px-3 py-1 text-xs font-medium text-gray-300 hover:bg-gray-700 transition-colors"
              >
                {prdPreviewOpen ? "收起" : "预览"}
              </button>
              {prdSaved ? (
                <span className="rounded-md bg-green-700 px-3 py-1 text-xs font-medium text-green-100 cursor-default">
                  已保存
                </span>
              ) : (
                <button
                  onClick={async () => {
                    if (!projectPath || !detectedPrd) return;
                    const confirmed = window.confirm(
                      "将保存 PRD 到项目的 scripts/ralph/prd.json。如果文件已存在，将被覆盖。确认保存？"
                    );
                    if (!confirmed) return;

                    setPrdSaving(true);
                    setPrdSaveError(null);

                    try {
                      const res = await fetch("/api/ralph/save-prd", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ projectPath, prd: detectedPrd }),
                      });
                      const data: { success: boolean; error?: string } = await res.json();
                      if (data.success) {
                        setPrdSaved(true);
                        onPrdSaved?.();
                      } else {
                        setPrdSaveError(data.error || "保存失败");
                      }
                    } catch {
                      setPrdSaveError("网络错误，保存失败");
                    } finally {
                      setPrdSaving(false);
                    }
                  }}
                  disabled={prdSaving || !projectPath}
                  className="rounded-md bg-blue-600 px-3 py-1 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
                >
                  {prdSaving ? "保存中..." : "保存"}
                </button>
              )}
              <button
                onClick={() => setDetectedPrd(null)}
                className="text-gray-500 hover:text-gray-300 transition-colors text-xs"
                title="关闭"
              >
                ✕
              </button>
            </div>
          </div>
          {prdSaveError && (
            <p className="mt-1 text-xs text-red-400">{prdSaveError}</p>
          )}
          {prdPreviewOpen && (
            <div className="mt-2 rounded-lg border border-gray-700 bg-gray-900 p-4 text-sm text-gray-200 max-h-80 overflow-y-auto">
              <div className="mb-3 space-y-1">
                <p><span className="text-gray-400">项目名称：</span>{detectedPrd.project}</p>
                <p><span className="text-gray-400">分支名：</span><code className="text-xs bg-gray-800 px-1.5 py-0.5 rounded">{detectedPrd.branchName}</code></p>
                {detectedPrd.description && (
                  <p><span className="text-gray-400">描述：</span>{detectedPrd.description}</p>
                )}
              </div>
              <p className="mb-2 text-xs text-gray-400">用户故事 ({detectedPrd.userStories.length})</p>
              <div className="space-y-2">
                {detectedPrd.userStories.map((story) => (
                  <PrdStoryItem key={story.id} story={story} />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Input area */}
      <div className="border-t border-gray-700 bg-[#0d1117] px-4 py-3">
        {/* Send error */}
        {sendError && (
          <div className="mb-2 flex items-center gap-2 text-xs text-red-400">
            <span>发送失败</span>
            <button
              onClick={async () => {
                setSendError(false);
                const msg = lastSentMessageRef.current;
                if (!msg || !sessionId) return;
                setSending(true);
                try {
                  const res = await fetch("/api/claude/send", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ sessionId, message: msg }),
                  });
                  if (!res.ok) { setSending(false); setSendError(true); }
                } catch {
                  setSending(false);
                  setSendError(true);
                }
              }}
              className="underline hover:text-red-300"
            >
              重试
            </button>
          </div>
        )}
        <div className="relative">
          <span className="absolute left-3 top-2.5 text-green-400 font-mono text-sm select-none pointer-events-none">❯</span>
          <textarea
            ref={textareaRef}
            value={input}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            placeholder={sessionId ? "输入消息..." : "等待会话创建..."}
            disabled={!sessionId || sending}
            rows={1}
            className="w-full resize-none rounded-lg border border-gray-700 bg-[#0d1117] pl-8 pr-14 py-2 text-sm text-gray-200 font-mono placeholder-gray-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500/50 disabled:opacity-50"
          />
          <button
            onClick={handleSend}
            disabled={!sessionId || !input.trim() || sending}
            className="absolute right-2 bottom-2 rounded bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 transition-colors"
          >
            发送
          </button>
        </div>
        <div className="mt-1.5 text-xs text-gray-600 font-mono">
          Enter 发送 · Shift+Enter 换行 · ⌘C 中断 · ⌘L 清屏
        </div>
      </div>
      </div>{/* end main chat area */}
    </div>
  );
}
