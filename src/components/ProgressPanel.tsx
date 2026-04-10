"use client";

import { useState, useEffect, useRef, useCallback } from "react";

interface Story {
  id: string;
  title: string;
  passes: boolean;
}

interface ProgressData {
  project: string;
  description: string;
  stories: Story[];
  completed: number;
  total: number;
}

export default function ProgressPanel({
  projectPath,
  taskId,
}: {
  projectPath: string;
  taskId?: string;
}) {
  const [progress, setProgress] = useState<ProgressData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [recentlyCompleted, setRecentlyCompleted] = useState<Set<string>>(new Set());
  const prevPassedRef = useRef<Set<string>>(new Set());

  // Detect newly completed stories and trigger highlight
  const applyProgressUpdate = useCallback((data: ProgressData) => {
    const currentPassed = new Set(
      data.stories.filter((s) => s.passes).map((s) => s.id)
    );
    const newlyDone: string[] = [];
    currentPassed.forEach((id) => {
      if (!prevPassedRef.current.has(id)) {
        newlyDone.push(id);
      }
    });
    prevPassedRef.current = currentPassed;

    if (newlyDone.length > 0) {
      setRecentlyCompleted(new Set(newlyDone));
      setTimeout(() => setRecentlyCompleted(new Set()), 2000);
    }

    setProgress(data);
    setError(null);
  }, []);

  const fetchProgress = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/ralph/progress?path=${encodeURIComponent(projectPath)}`
      );
      const data = await res.json();
      if (data.error) {
        setError(data.error);
        setProgress(null);
      } else {
        applyProgressUpdate(data);
      }
    } catch {
      setError("无法连接到服务器");
    }
  }, [projectPath, applyProgressUpdate]);

  // WebSocket connection for real-time progress updates
  useEffect(() => {
    if (!taskId) return;

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(
      `${protocol}//${window.location.host}/api/ralph/ws?taskId=${taskId}`
    );

    ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (msg.type === "progress-update" && msg.progress) {
          applyProgressUpdate(msg.progress);
        }
      } catch {
        // ignore parse errors
      }
    };

    ws.onerror = () => {
      // WebSocket failed, polling will continue as fallback
    };

    return () => {
      ws.close();
    };
  }, [taskId, applyProgressUpdate]);

  // Polling fallback — always active but less frequent when WebSocket is connected
  useEffect(() => {
    fetchProgress();
    const interval = taskId ? 10000 : 5000;
    pollRef.current = setInterval(fetchProgress, interval);
    return () => {
      if (pollRef.current) {
        clearInterval(pollRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectPath, taskId]);

  if (error) {
    return (
      <div
        className="w-80 shrink-0 rounded-xl border p-4"
        style={{
          background: "rgba(239, 68, 68, 0.1)",
          backdropFilter: "blur(12px)",
          WebkitBackdropFilter: "blur(12px)",
          borderColor: "rgba(239, 68, 68, 0.3)",
        }}
      >
        <p className="text-sm" style={{ color: "var(--color-danger)" }}>{error}</p>
      </div>
    );
  }

  if (!progress) {
    return (
      <div
        data-testid="progress-panel"
        className="w-80 shrink-0 rounded-xl border p-4"
        style={{
          background: "rgba(255, 255, 255, 0.05)",
          backdropFilter: "blur(12px)",
          WebkitBackdropFilter: "blur(12px)",
          borderColor: "rgba(255, 255, 255, 0.1)",
        }}
      >
        <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>加载进度中...</p>
      </div>
    );
  }

  const pct = progress.total > 0 ? (progress.completed / progress.total) * 100 : 0;

  return (
    <div
      data-testid="progress-panel"
      className="w-80 shrink-0 overflow-y-auto rounded-xl border custom-scrollbar"
      style={{
        background: "rgba(255, 255, 255, 0.05)",
        backdropFilter: "blur(12px)",
        WebkitBackdropFilter: "blur(12px)",
        borderColor: "rgba(255, 255, 255, 0.1)",
      }}
    >
      {/* Header */}
      <div
        className="p-4"
        style={{ borderBottom: "1px solid rgba(255, 255, 255, 0.1)" }}
      >
        <div className="flex items-center gap-2">
          <div
            style={{
              width: "2px",
              height: "1.25rem",
              background: "var(--color-accent)",
              borderRadius: "1px",
            }}
          />
          <h2
            data-testid="progress-title"
            className="text-lg"
            style={{
              fontFamily: "var(--font-sans)",
              fontWeight: 600,
              color: "var(--color-text-primary)",
            }}
          >
            {progress.project}
          </h2>
        </div>
        <p
          className="mt-1 text-xs"
          style={{ color: "var(--color-text-secondary)", marginLeft: "10px" }}
        >
          {progress.description}
        </p>
      </div>

      {/* Progress bar */}
      <div
        className="px-4 py-3"
        style={{ borderBottom: "1px solid rgba(255, 255, 255, 0.1)" }}
      >
        <div className="flex items-center justify-between text-sm">
          <span style={{ fontWeight: 500, color: "var(--color-text-primary)" }}>
            总体进度
          </span>
          <span style={{ color: "var(--color-text-secondary)" }}>
            {progress.completed}/{progress.total} 完成
          </span>
        </div>
        <div
          className="mt-2 h-2 w-full overflow-hidden rounded-full"
          style={{ background: "rgba(255, 255, 255, 0.1)" }}
        >
          <div
            data-testid="progress-bar"
            className="h-full rounded-full transition-all duration-500"
            style={{
              width: `${pct}%`,
              background: "linear-gradient(90deg, var(--color-accent), var(--color-success))",
              boxShadow: "0 0 8px var(--color-accent)",
            }}
          />
        </div>
      </div>

      {/* Story cards */}
      <div className="space-y-2 p-4">
        {progress.stories.map((story) => {
          const isRecentlyDone = recentlyCompleted.has(story.id);
          return (
            <div
              key={story.id}
              className="rounded-lg px-3 py-2.5"
              style={{
                background: "rgba(255, 255, 255, 0.03)",
                border: "1px solid rgba(255, 255, 255, 0.08)",
                ...(isRecentlyDone
                  ? { animation: "pulse-glow 1.5s ease-out" }
                  : {}),
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  {/* Status dot */}
                  <span
                    className="mt-1.5 shrink-0 block rounded-full"
                    style={{
                      width: "8px",
                      height: "8px",
                      ...(story.passes
                        ? {
                            background: "var(--color-success)",
                          }
                        : {
                            background: "var(--color-text-muted)",
                          }),
                    }}
                  />
                  <div className="min-w-0">
                    <span
                      className="text-xs"
                      style={{
                        fontFamily: "var(--font-mono)",
                        color: "var(--color-text-muted)",
                      }}
                    >
                      {story.id}
                    </span>
                    <p
                      className="mt-0.5 text-sm"
                      style={{ color: "var(--color-text-primary)" }}
                    >
                      {story.title}
                    </p>
                  </div>
                </div>
                <span
                  className="shrink-0 rounded-full px-2 py-0.5 text-xs font-medium"
                  style={
                    story.passes
                      ? {
                          background: "rgba(16, 185, 129, 0.15)",
                          color: "var(--color-success)",
                        }
                      : {
                          background: "rgba(255, 255, 255, 0.08)",
                          color: "var(--color-text-muted)",
                        }
                  }
                >
                  {story.passes ? "完成" : "待处理"}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
