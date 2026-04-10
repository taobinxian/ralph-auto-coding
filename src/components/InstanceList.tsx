"use client";

import type { RalphInstance } from "@/types";

interface InstanceListProps {
  instances: RalphInstance[];
  selectedId: string | null;
  onSelect: (instanceId: string) => void;
}

function formatRelativeTime(startTime: number): string {
  const diff = Date.now() - startTime;
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return "刚刚";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}小时前`;
  const days = Math.floor(hours / 24);
  return `${days}天前`;
}

const statusColors: Record<RalphInstance["status"], string> = {
  running: "bg-green-500",
  completed: "bg-blue-500",
  stopped: "bg-gray-500",
};

export default function InstanceList({ instances, selectedId, onSelect }: InstanceListProps) {
  if (instances.length === 0) {
    return (
      <div className="mb-6 text-sm text-gray-400">
        暂无运行中的 Ralph 实例
      </div>
    );
  }

  return (
    <div className="mb-6 flex gap-3 overflow-x-auto pb-2">
      {instances.map((instance) => {
        const projectName = instance.projectPath.split("/").pop() || instance.projectPath;
        const isSelected = instance.instanceId === selectedId;
        const progress = instance.progress;

        return (
          <button
            key={instance.instanceId}
            onClick={() => onSelect(instance.instanceId)}
            className={`flex-shrink-0 rounded-lg bg-[#2d2d2d] p-3 text-left transition-all hover:bg-[#353535] ${
              isSelected ? "ring-2 ring-blue-500" : ""
            }`}
            style={{ minWidth: "180px" }}
          >
            {/* Project name + status dot */}
            <div className="mb-2 flex items-center gap-2">
              <span className={`h-2.5 w-2.5 flex-shrink-0 rounded-full ${statusColors[instance.status]}`} />
              <span className="truncate text-sm font-medium text-white">{projectName}</span>
            </div>

            {/* Progress */}
            <div className="mb-2">
              {progress ? (
                <div>
                  <span className="text-xs text-gray-300">
                    {progress.completedStories}/{progress.totalStories}
                  </span>
                  <div className="mt-1 h-1.5 w-full rounded-full bg-gray-600">
                    <div
                      className="h-1.5 rounded-full bg-blue-500 transition-all"
                      style={{
                        width: `${progress.totalStories > 0 ? (progress.completedStories / progress.totalStories) * 100 : 0}%`,
                      }}
                    />
                  </div>
                </div>
              ) : (
                <span className="text-xs text-gray-500">无 PRD</span>
              )}
            </div>

            {/* Source badge + time */}
            <div className="flex items-center justify-between">
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                  instance.source === "dashboard"
                    ? "bg-blue-500/20 text-blue-400"
                    : "bg-orange-500/20 text-orange-400"
                }`}
              >
                {instance.source === "dashboard" ? "Dashboard" : "External"}
              </span>
              <span className="text-[10px] text-gray-500">
                {formatRelativeTime(instance.startTime)}
              </span>
            </div>
          </button>
        );
      })}
    </div>
  );
}
