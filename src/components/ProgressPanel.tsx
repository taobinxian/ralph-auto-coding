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
      <div className="w-80 shrink-0 rounded-lg border border-red-200 bg-red-50 p-4">
        <p className="text-sm text-red-600">{error}</p>
      </div>
    );
  }

  if (!progress) {
    return (
      <div className="w-80 shrink-0 rounded-lg border border-gray-200 bg-white p-4">
        <p className="text-sm text-gray-400">加载进度中...</p>
      </div>
    );
  }

  const pct = progress.total > 0 ? (progress.completed / progress.total) * 100 : 0;

  return (
    <div className="w-80 shrink-0 overflow-y-auto rounded-lg border border-gray-200 bg-white">
      {/* Header */}
      <div className="border-b border-gray-200 p-4">
        <h2 className="text-lg font-semibold text-gray-900">{progress.project}</h2>
        <p className="mt-1 text-xs text-gray-500">{progress.description}</p>
      </div>

      {/* Progress bar */}
      <div className="border-b border-gray-200 px-4 py-3">
        <div className="flex items-center justify-between text-sm">
          <span className="font-medium text-gray-700">总体进度</span>
          <span className="text-gray-500">
            {progress.completed}/{progress.total} 完成
          </span>
        </div>
        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-gray-200">
          <div
            className="h-full rounded-full bg-green-500 transition-all duration-500"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {/* Story cards */}
      <div className="space-y-2 p-4">
        {progress.stories.map((story) => (
          <div
            key={story.id}
            className={`rounded-lg border border-gray-100 bg-gray-50 px-3 py-2.5${
              recentlyCompleted.has(story.id) ? " animate-pulse" : ""
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="text-xs font-mono text-gray-400">{story.id}</span>
                <p className="mt-0.5 text-sm text-gray-800">{story.title}</p>
              </div>
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
                  story.passes
                    ? "bg-green-100 text-green-700"
                    : "bg-gray-200 text-gray-500"
                }`}
              >
                {story.passes ? "完成" : "待处理"}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
