"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import Convert from "ansi-to-html";

interface WsMessage {
  type: "stdout" | "stderr" | "exit" | "replay";
  data?: string;
  timestamp: number;
  code?: number;
  lines?: string[];
}

const convert = new Convert({ fg: "#d4d4d4", bg: "#1e1e1e", newline: false });

export default function TerminalOutput({ taskId }: { taskId: string | null }) {
  const [lines, setLines] = useState<string[]>([]);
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
  }, [lines]);

  // WebSocket connection
  useEffect(() => {
    // Reset when taskId changes
    if (prevTaskIdRef.current !== taskId) {
      prevTaskIdRef.current = taskId;
      setLines([]);
      setExitCode(null);
      autoScrollRef.current = true;
    }

    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }

    if (!taskId) return;

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${protocol}//${window.location.host}/api/ralph/ws?taskId=${taskId}`);
    wsRef.current = ws;

    ws.onmessage = (event) => {
      try {
        const msg: WsMessage = JSON.parse(event.data);

        if (msg.type === "replay" && msg.lines) {
          setLines(msg.lines.filter((l) => l !== ""));
        } else if (msg.type === "stdout" || msg.type === "stderr") {
          if (msg.data) {
            const newLines = msg.data.split("\n").filter((l) => l !== "");
            if (newLines.length > 0) {
              setLines((prev) => [...prev, ...newLines]);
            }
          }
        } else if (msg.type === "exit") {
          setExitCode(msg.code ?? -1);
        }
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
  }, [taskId]);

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
        className="flex-1 overflow-y-auto bg-[#1e1e1e] p-4 font-mono text-sm leading-relaxed text-[#d4d4d4]"
        style={{ minHeight: "400px" }}
      >
        {!taskId && lines.length === 0 && (
          <p className="text-gray-500">等待 Ralph 启动...</p>
        )}

        {lines.map((line, i) => (
          <div
            key={i}
            className="whitespace-pre-wrap break-all"
            dangerouslySetInnerHTML={{ __html: convert.toHtml(line) }}
          />
        ))}

        {exitCode !== null && (
          <div className="mt-4 border-t border-gray-700 pt-2 text-gray-500">
            --- Ralph 执行完毕 (exit code: {exitCode}) ---
          </div>
        )}
      </div>
    </div>
  );
}
