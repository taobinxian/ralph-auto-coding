"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import type { ChatMessage, ClaudeWsMessage } from "@/types";

interface ChatPanelProps {
  sessionId: string | null;
  pendingMessage?: string | null;
  onPendingMessageConsumed?: () => void;
}

export default function ChatPanel({ sessionId, pendingMessage, onPendingMessageConsumed }: ChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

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
      <div className="flex-1 overflow-y-auto bg-[#1e1e1e] p-4 space-y-4" style={{ minHeight: "400px" }}>
        {!sessionId && (
          <p className="text-gray-500 text-sm">请先选择项目路径并校验通过，将自动创建 Claude 会话。</p>
        )}

        {sessionId && messages.length === 0 && !streaming && (
          <p className="text-gray-500 text-sm">会话已创建，输入消息开始对话。</p>
        )}

        {messages.map((msg, i) => (
          <div
            key={i}
            className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
          >
            <div
              className={`max-w-[80%] rounded-lg px-4 py-2.5 text-sm ${
                msg.role === "user"
                  ? "bg-blue-600 text-white"
                  : "bg-gray-800 text-gray-200"
              }`}
            >
              {msg.role === "user" ? (
                <p className="whitespace-pre-wrap">{msg.content}</p>
              ) : (
                <div className="prose prose-invert prose-sm max-w-none [&_pre]:my-2 [&_pre]:p-0 [&_pre]:bg-transparent">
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
              )}
            </div>
          </div>
        ))}

        {/* Thinking indicator */}
        {sending && !streaming && (
          <div className="flex justify-start">
            <div className="bg-gray-800 rounded-lg px-4 py-2.5 text-sm text-gray-400">
              <div className="flex items-center gap-2">
                <span className="flex gap-1">
                  <span className="h-2 w-2 rounded-full bg-gray-500 animate-pulse" style={{ animationDelay: "0ms" }} />
                  <span className="h-2 w-2 rounded-full bg-gray-500 animate-pulse" style={{ animationDelay: "200ms" }} />
                  <span className="h-2 w-2 rounded-full bg-gray-500 animate-pulse" style={{ animationDelay: "400ms" }} />
                </span>
                <span>思考中...</span>
              </div>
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
