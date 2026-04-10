"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import type { ChatMessage, ClaudeWsMessage } from "@/types";
import { formatRelativeTime } from "@/lib/format-utils";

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

interface ChatPanelProps {
  sessionId: string | null;
  projectPath?: string;
  pendingMessage?: string | null;
  onPendingMessageConsumed?: () => void;
  onPrdSaved?: () => void;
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

export default function ChatPanel({ sessionId, projectPath, pendingMessage, onPendingMessageConsumed, onPrdSaved }: ChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // PRD preview/save state per message index
  const [previewOpen, setPreviewOpen] = useState<Record<number, boolean>>({});
  const [savedMessages, setSavedMessages] = useState<Set<number>>(new Set());
  const [savingIndex, setSavingIndex] = useState<number | null>(null);
  const [saveError, setSaveError] = useState<Record<number, string>>({});

  // Auto-scroll to bottom
  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, scrollToBottom]);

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

        if (msg.type === "claude-stdout" && msg.data) {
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
          setMessages((prev) => {
            const last = prev[prev.length - 1];
            if (last && last.role === "assistant" && last.status === "streaming") {
              return [...prev.slice(0, -1), { ...last, status: "done" }];
            }
            return prev;
          });
        } else if (msg.type === "claude-error") {
          setStreaming(false);
          setSending(false);
          setMessages((prev) => {
            const last = prev[prev.length - 1];
            if (last && last.role === "assistant" && last.status === "streaming") {
              return [
                ...prev.slice(0, -1),
                {
                  ...last,
                  content: last.content + `\n\n**Error:** ${msg.data ?? "Unknown error"}`,
                  status: "done",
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

    // Reset textarea height
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }

    try {
      await fetch("/api/claude/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, message: trimmed }),
      });
    } catch {
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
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
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-gray-700">
      {/* Header */}
      <div className="flex items-center gap-2 border-b border-gray-700 bg-[#252525] px-4 py-2">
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
      <div className="flex-1 overflow-y-auto bg-[#0d1117] p-0" style={{ minHeight: "400px" }}>
        {!sessionId && (
          <p className="text-gray-500 text-sm p-4">请先选择项目路径并校验通过，将自动创建 Claude 会话。</p>
        )}

        {sessionId && messages.length === 0 && !streaming && (
          <p className="text-gray-500 text-sm p-4">会话已创建，输入消息开始对话。</p>
        )}

        {messages.map((msg, i) => {
          const prd = msg.role === "assistant" && msg.status === "done" ? extractPrd(msg.content) : null;
          const isPreviewOpen = previewOpen[i] ?? false;
          const isSaved = savedMessages.has(i);
          const isSaving = savingIndex === i;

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
                  /* Assistant message: Claude label + prose Markdown */
                  <div>
                    <span className="text-blue-400 font-bold text-xs mb-1 inline-block">Claude</span>
                    <div className="prose prose-invert prose-sm max-w-none [&_pre]:my-2 [&_pre]:p-0 [&_pre]:bg-transparent pr-16">
                      <ReactMarkdown
                        remarkPlugins={[remarkGfm]}
                        components={{
                          code({ className, children, ...props }) {
                            const match = /language-(\w+)/.exec(className || "");
                            const codeString = String(children).replace(/\n$/, "");
                            if (match) {
                              return (
                                <SyntaxHighlighter
                                  style={oneDark}
                                  language={match[1]}
                                  PreTag="div"
                                >
                                  {codeString}
                                </SyntaxHighlighter>
                              );
                            }
                            return (
                              <code className={className} {...props}>
                                {children}
                              </code>
                            );
                          },
                        }}
                      >
                        {msg.content}
                      </ReactMarkdown>
                    </div>
                  </div>
                )}
              </div>

              {/* PRD action buttons */}
              {prd && (
                <div className="px-4 pb-3 space-y-2">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setPreviewOpen((prev) => ({ ...prev, [i]: !prev[i] }))}
                      className="rounded-md border border-gray-600 px-3 py-1.5 text-xs font-medium text-gray-300 hover:bg-gray-700 transition-colors"
                    >
                      {isPreviewOpen ? "收起预览" : "预览 PRD"}
                    </button>
                    {isSaved ? (
                      <span className="rounded-md bg-green-700 px-3 py-1.5 text-xs font-medium text-green-100 cursor-default">
                        已保存
                      </span>
                    ) : (
                      <button
                        onClick={async () => {
                          if (!projectPath) return;
                          const confirmed = window.confirm(
                            "将保存 PRD 到项目的 scripts/ralph/prd.json。如果文件已存在，将被覆盖。确认保存？"
                          );
                          if (!confirmed) return;

                          setSavingIndex(i);
                          setSaveError((prev) => {
                            const next = { ...prev };
                            delete next[i];
                            return next;
                          });

                          try {
                            const res = await fetch("/api/ralph/save-prd", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ projectPath, prd }),
                            });
                            const data: { success: boolean; error?: string } = await res.json();
                            if (data.success) {
                              setSavedMessages((prev) => new Set(prev).add(i));
                              onPrdSaved?.();
                            } else {
                              setSaveError((prev) => ({ ...prev, [i]: data.error || "保存失败" }));
                            }
                          } catch {
                            setSaveError((prev) => ({ ...prev, [i]: "网络错误，保存失败" }));
                          } finally {
                            setSavingIndex(null);
                          }
                        }}
                        disabled={isSaving || !projectPath}
                        className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
                      >
                        {isSaving ? "保存中..." : "保存为 prd.json"}
                      </button>
                    )}
                  </div>

                  {/* Save error */}
                  {saveError[i] && (
                    <p className="text-xs text-red-400">{saveError[i]}</p>
                  )}

                  {/* PRD Preview panel */}
                  {isPreviewOpen && (
                    <div className="rounded-lg border border-gray-700 bg-gray-900 p-4 text-sm text-gray-200">
                      <div className="mb-3 space-y-1">
                        <p><span className="text-gray-400">项目名称：</span>{prd.project}</p>
                        <p><span className="text-gray-400">分支名：</span><code className="text-xs bg-gray-800 px-1.5 py-0.5 rounded">{prd.branchName}</code></p>
                        {prd.description && (
                          <p><span className="text-gray-400">描述：</span>{prd.description}</p>
                        )}
                      </div>
                      <p className="mb-2 text-xs text-gray-400">用户故事 ({prd.userStories.length})</p>
                      <div className="space-y-2">
                        {prd.userStories.map((story) => (
                          <PrdStoryItem key={story.id} story={story} />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {/* Thinking indicator */}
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

      {/* Input area */}
      <div className="border-t border-gray-700 bg-[#252525] p-3">
        <div className="flex items-end gap-2">
          <textarea
            ref={textareaRef}
            value={input}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            placeholder={sessionId ? "输入消息... (Shift+Enter 换行)" : "等待会话创建..."}
            disabled={!sessionId || sending}
            rows={1}
            className="flex-1 resize-none rounded-lg border border-gray-600 bg-[#1e1e1e] px-3 py-2 text-sm text-gray-200 placeholder-gray-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500/50 disabled:opacity-50"
          />
          <button
            onClick={handleSend}
            disabled={!sessionId || !input.trim() || sending}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            发送
          </button>
        </div>
      </div>
    </div>
  );
}
