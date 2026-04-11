"use client";

import { useState, useRef, useEffect } from "react";

interface CollapsibleIterationSectionProps {
  iterationNumber: number;
  storyId: string;
  storyTitle: string;
  success: boolean | null;
  defaultExpanded: boolean;
  expanded?: boolean;
  onToggle?: () => void;
  children: React.ReactNode;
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

  const statusIcon =
    success === null ? (
      <span className="inline-flex h-2 w-2 rounded-full bg-blue-400 animate-pulse" />
    ) : success ? (
      <span style={{ color: "var(--color-success)" }}>✓</span>
    ) : (
      <span style={{ color: "var(--color-danger, #ef4444)" }}>✗</span>
    );

  return (
    <div className="my-2 rounded-lg overflow-hidden" style={{ border: "1px solid rgba(255,255,255,0.1)" }}>
      {/* Summary bar — prominent iteration divider */}
      <button
        onClick={handleToggle}
        className="w-full flex items-center gap-2 px-4 py-2.5 text-left transition-colors hover:brightness-110 font-mono text-xs"
        style={{
          background: success === null
            ? "linear-gradient(90deg, rgba(59,130,246,0.15), rgba(59,130,246,0.05))"
            : success
              ? "linear-gradient(90deg, rgba(16,185,129,0.15), rgba(16,185,129,0.05))"
              : "linear-gradient(90deg, rgba(239,68,68,0.15), rgba(239,68,68,0.05))",
        }}
      >
        <span style={{ color: "var(--color-text-muted)" }}>
          {isExpanded ? "▼" : "▶"}
        </span>
        {statusIcon}
        <span
          className="font-bold text-sm"
          style={{ color: "var(--color-accent)" }}
        >
          迭代 {iterationNumber}
        </span>
        <span style={{ color: "var(--color-text-muted)" }}>—</span>
        <span className="font-medium" style={{ color: "var(--color-text-secondary)" }}>
          {storyId}:
        </span>
        <span
          className="truncate flex-1"
          style={{ color: "var(--color-text-primary)" }}
        >
          {storyTitle}
        </span>
      </button>

      {/* Collapsible content */}
      <div
        ref={contentRef}
        className="overflow-hidden transition-all duration-300 ease-in-out"
        style={{
          maxHeight: isExpanded ? "none" : "0px",
          opacity: isExpanded ? 1 : 0,
        }}
      >
        <div className="px-2 pb-2">
          {children}
        </div>
      </div>
    </div>
  );
}
