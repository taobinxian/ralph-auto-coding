"use client";

import { useState, useMemo } from "react";

interface ToolCallBlockProps {
  toolName: string;
  toolId: string;
  input: string;
  isComplete: boolean;
}

const TOOL_COLORS: Record<string, string> = {
  Bash: "text-green-400",
  Read: "text-blue-400",
  Edit: "text-yellow-400",
  Write: "text-purple-400",
  Grep: "text-cyan-400",
  Glob: "text-orange-400",
};

const TOOL_ICONS: Record<string, string> = {
  Bash: "⚡",
  Read: "📄",
  Edit: "✏️",
  Write: "📝",
  Grep: "🔍",
  Glob: "📂",
};

function getToolColor(toolName: string): string {
  return TOOL_COLORS[toolName] ?? "text-gray-400";
}

function getToolIcon(toolName: string): string {
  return TOOL_ICONS[toolName] ?? "🔧";
}

function getSummary(toolName: string, input: string, isComplete: boolean): string {
  if (!isComplete || !input) {
    return `${toolName}...`;
  }

  try {
    const parsed = JSON.parse(input);

    switch (toolName) {
      case "Bash":
        return truncate(parsed.command ?? "", 80);
      case "Read":
        return parsed.file_path ?? "";
      case "Edit":
        return parsed.file_path ? `${parsed.file_path} 修改` : "";
      case "Write":
        return parsed.file_path ? `${parsed.file_path} 创建` : "";
      case "Grep":
        return parsed.pattern ?? "";
      case "Glob":
        return parsed.pattern ?? "";
      default:
        return "";
    }
  } catch {
    return `${toolName}...`;
  }
}

function truncate(str: string, maxLen: number): string {
  if (str.length <= maxLen) return str;
  return str.slice(0, maxLen) + "…";
}

export default function ToolCallBlock({ toolName, toolId, input, isComplete }: ToolCallBlockProps) {
  const [expanded, setExpanded] = useState(false);

  const summary = useMemo(
    () => getSummary(toolName, input, isComplete),
    [toolName, input, isComplete]
  );

  const colorClass = getToolColor(toolName);
  const icon = getToolIcon(toolName);

  return (
    <div className="my-1 bg-[#1a1a2e] rounded-md overflow-hidden font-mono text-sm">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center gap-2 px-3 py-1.5 cursor-pointer hover:bg-[#1a1a2e]/80 transition-colors text-left"
      >
        <span className="text-xs">{expanded ? "▼" : "▶"}</span>
        <span>{icon}</span>
        <span className={`font-bold ${colorClass}`}>{toolName}</span>
        <span className="text-gray-400 text-xs truncate flex-1">{summary}</span>
      </button>
      {expanded && input && (
        <div className="px-3 pb-2 border-t border-gray-700/50">
          <pre className="text-xs text-gray-300 whitespace-pre-wrap break-all mt-1.5 overflow-x-auto">
            {formatInput(input)}
          </pre>
        </div>
      )}
    </div>
  );
}

function formatInput(input: string): string {
  try {
    return JSON.stringify(JSON.parse(input), null, 2);
  } catch {
    return input;
  }
}
