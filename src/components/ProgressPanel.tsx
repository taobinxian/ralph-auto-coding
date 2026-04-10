"use client";

import { useState, useEffect, useRef } from "react";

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

export default function ProgressPanel({ projectPath }: { projectPath: string }) {
  const [progress, setProgress] = useState<ProgressData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchProgress = async () => {
    try {
      const res = await fetch(
        `/api/ralph/progress?path=${encodeURIComponent(projectPath)}`
      );
      const data = await res.json();
      if (data.error) {
        setError(data.error);
        setProgress(null);
      } else {
        setProgress(data);
        setError(null);
      }
    } catch {
      setError("无法连接到服务器");
    }
  };

  useEffect(() => {
    fetchProgress();
    pollRef.current = setInterval(fetchProgress, 5000);
    return () => {
      if (pollRef.current) {
        clearInterval(pollRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectPath]);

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
            className="rounded-lg border border-gray-100 bg-gray-50 px-3 py-2.5"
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
