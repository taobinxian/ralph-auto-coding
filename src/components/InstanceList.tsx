"use client";

import type { RalphInstance } from "@/types";
import { formatRelativeTime } from "@/lib/format-utils";

interface InstanceListProps {
  instances: RalphInstance[];
  selectedId: string | null;
  onSelect: (instanceId: string) => void;
  onKill?: (instance: RalphInstance) => void;
}

export default function InstanceList({ instances, selectedId, onSelect, onKill }: InstanceListProps) {
  if (instances.length === 0) {
    return (
      <div className="mb-6 text-sm" style={{ color: "var(--color-text-muted)" }}>
        暂无运行中的 Ralph 实例
      </div>
    );
  }

  return (
    <div className="mb-6 flex gap-3 overflow-x-auto pb-2 custom-scrollbar" data-testid="instance-list">
      {instances.map((instance) => {
        const projectName = instance.projectPath.split("/").pop() || instance.projectPath;
        const isSelected = instance.instanceId === selectedId;
        const progress = instance.progress;

        return (
          <button
            key={instance.instanceId}
            onClick={() => onSelect(instance.instanceId)}
            data-testid="instance-card"
            data-selected={isSelected}
            className="flex-shrink-0 rounded-xl border p-3 text-left backdrop-blur-md"
            style={{
              minWidth: "180px",
              backgroundColor: "rgba(255, 255, 255, 0.05)",
              borderColor: isSelected ? "var(--color-accent)" : "rgba(255, 255, 255, 0.1)",
              boxShadow: isSelected ? "0 0 12px rgba(59,130,246,0.25)" : "none",
              transition: "all 0.2s ease",
            }}
            onMouseEnter={(e) => {
              if (!isSelected) {
                e.currentTarget.style.transform = "translateY(-2px)";
              } else {
                e.currentTarget.style.transform = "translateY(-2px)";
              }
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = "translateY(0)";
            }}
          >
            {/* Project name + status dot + kill button */}
            <div className="mb-2 flex items-center gap-2">
              {instance.status === "running" && onKill && (
                <span
                  role="button"
                  title="终止实例"
                  className="flex-shrink-0 rounded p-0.5 text-[10px] leading-none hover:bg-red-500/20 transition-colors cursor-pointer"
                  style={{ color: "var(--color-danger, #ef4444)" }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onKill(instance);
                  }}
                >
                  ✕
                </span>
              )}
              <span
                className="h-2.5 w-2.5 flex-shrink-0 rounded-full"
                data-testid="status-dot"
                style={{
                  backgroundColor:
                    instance.status === "running"
                      ? "var(--color-success)"
                      : instance.status === "completed"
                        ? "var(--color-accent)"
                        : "var(--color-text-muted)",
                  animation: instance.status === "running" ? "pulse-dot 2s ease-in-out infinite" : "none",
                }}
              />
              <span className="truncate text-sm font-medium" style={{ color: "var(--color-text-primary)" }}>
                {projectName}
              </span>
            </div>

            {/* Progress */}
            <div className="mb-2">
              {progress ? (
                <div>
                  <span className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
                    {progress.completedStories}/{progress.totalStories}
                  </span>
                  <div
                    className="mt-1 h-1.5 w-full rounded-full"
                    style={{ backgroundColor: "rgba(255, 255, 255, 0.1)" }}
                  >
                    <div
                      className="h-1.5 rounded-full transition-all"
                      style={{
                        width: `${progress.totalStories > 0 ? (progress.completedStories / progress.totalStories) * 100 : 0}%`,
                        background: "linear-gradient(90deg, var(--color-accent), var(--color-success))",
                        boxShadow: "0 0 6px var(--color-accent)",
                      }}
                    />
                  </div>
                </div>
              ) : (
                <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>无 PRD</span>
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
              <span className="text-[10px]" style={{ color: "var(--color-text-muted)" }}>
                {formatRelativeTime(instance.startTime)}
              </span>
            </div>
          </button>
        );
      })}
    </div>
  );
}
