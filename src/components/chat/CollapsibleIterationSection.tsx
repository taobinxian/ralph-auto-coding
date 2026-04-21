"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

interface CollapsibleIterationSectionProps {
  iterationNumber: number;
  storyId: string;
  storyTitle: string;
  success: boolean | null;
  defaultExpanded: boolean;
  expanded?: boolean;
  onToggle?: () => void;
  children: ReactNode;
}

export default function CollapsibleIterationSection({
  iterationNumber,
  storyId,
  storyTitle,
  success,
  defaultExpanded,
  expanded: controlledExpanded,
  onToggle,
  children,
}: CollapsibleIterationSectionProps) {
  const [internalExpanded, setInternalExpanded] = useState(defaultExpanded);
  const [contentHeight, setContentHeight] = useState(0);
  const contentRef = useRef<HTMLDivElement>(null);

  const isExpanded = controlledExpanded !== undefined ? controlledExpanded : internalExpanded;

  const handleToggle = () => {
    if (onToggle) {
      onToggle();
    } else {
      setInternalExpanded(!isExpanded);
    }
  };

  // Sync with defaultExpanded changes
  useEffect(() => {
    if (controlledExpanded === undefined) {
      setInternalExpanded(defaultExpanded);
    }
  }, [defaultExpanded, controlledExpanded]);

  useEffect(() => {
    const element = contentRef.current;
    if (!element) return;

    const measure = () => {
      setContentHeight(element.scrollHeight);
    };

    measure();

    if (typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver(measure);
    observer.observe(element);

    return () => observer.disconnect();
  }, [children, isExpanded]);

  const statusIcon =
    success === null ? (
      <span
        className="inline-flex h-2 w-2 rounded-full bg-blue-400 animate-pulse"
        aria-label="进行中"
      />
    ) : success ? (
      <span className="text-green-400" aria-label="成功">
        ✓
      </span>
    ) : (
      <span className="text-red-400" aria-label="失败">
        ✗
      </span>
    );

  return (
    <div className="my-2 overflow-hidden rounded-lg border border-white/10 bg-[#1e1e1e]">
      <button
        type="button"
        onClick={handleToggle}
        className="flex w-full items-center gap-3 bg-[#1e1e1e] px-4 py-2.5 text-left font-mono text-xs transition-colors hover:bg-[#252525]"
        aria-expanded={isExpanded}
      >
        <span className="shrink-0 text-[11px] text-gray-400">迭代 {iterationNumber}</span>
        <span className="shrink-0">{statusIcon}</span>
        <span className="shrink-0 text-gray-300">{storyId}</span>
        <span className="min-w-0 flex-1 truncate text-gray-100">
          {storyTitle}
        </span>
        <span className="shrink-0 text-gray-400" aria-hidden="true">
          {isExpanded ? "▼" : "▶"}
        </span>
      </button>

      <div
        className="overflow-hidden transition-[max-height,opacity] duration-300 ease-in-out"
        style={{
          maxHeight: isExpanded ? `${contentHeight}px` : "0px",
          opacity: isExpanded ? 1 : 0,
        }}
      >
        <div ref={contentRef} className="border-t border-white/10 bg-[#171717] px-2 pb-2 pt-2">
          {children}
        </div>
      </div>
    </div>
  );
}
