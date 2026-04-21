"use client";

import { useState } from "react";
import DiffView from "./DiffView";

interface ToolCallBlockProps {
  toolName: string;
  toolId: string;
  input: string;
  isComplete: boolean;
}

const TOOL_COLORS: Record<string, string> = {
  Bash: "text-green-400",
  shell: "text-green-400",
  Read: "text-blue-400",
  Edit: "text-yellow-400",
  Write: "text-purple-400",
  Grep: "text-cyan-400",
  Glob: "text-orange-400",
};

const TOOL_ICONS: Record<string, string> = {
  Bash: "⚡",
  shell: "⚡",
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

function getSummary(toolName: string, input: string, _isComplete: boolean): string {
  if (!input) return "";

  // Try full JSON parse first
  try {
    const parsed = JSON.parse(input);
    return extractSummary(toolName, parsed) || "";
  } catch {
    // Streaming: input is partial JSON, try regex extraction
    return extractFromPartial(toolName, input);
  }
}

function extractSummary(toolName: string, parsed: Record<string, unknown>): string {
  switch (toolName) {
    case "Bash":
    case "shell":
      return truncate(String(parsed.command ?? parsed.description ?? ""), 80);
    case "Read":
      return String(parsed.file_path ?? "");
    case "Edit":
      return parsed.file_path ? `${parsed.file_path}` : "";
    case "Write":
      return parsed.file_path ? `${parsed.file_path}` : "";
    case "Grep":
      return truncate(String(parsed.pattern ?? ""), 60);
    case "Glob":
      return truncate(String(parsed.pattern ?? ""), 60);
    case "TodoWrite":
      return "更新任务列表";
    case "Agent":
      return truncate(String(parsed.description ?? ""), 60);
    case "Skill":
      return truncate(String(parsed.skill ?? ""), 40);
    default:
      return "";
  }
}

function extractFromPartial(toolName: string, input: string): string {
  // Extract known field values from partial JSON using regex
  // input_json_delta accumulates as: {"command": "git status"} or {"file_path": "/foo/bar"}
  // During streaming it may be incomplete: {"comma or {"command": "git st
  const fieldMap: Record<string, string[]> = {
    Bash: ["command", "description"],
    shell: ["command", "description"],
    Read: ["file_path"],
    Edit: ["file_path"],
    Write: ["file_path", "content"],
    Grep: ["pattern"],
    Glob: ["pattern"],
    Agent: ["description"],
    Skill: ["skill"],
    TodoWrite: [],
  };
  const fields = fieldMap[toolName] ?? [];
  for (const field of fields) {
    // Match both complete ("value") and incomplete ("val...) strings
    const match = input.match(new RegExp(`"${field}"\\s*:\\s*"([^"]*)`));
    if (match?.[1]) {
      return truncate(match[1], 80);
    }
  }
  // Fallback: try to extract any string value after first colon
  const anyValue = input.match(/"[^"]+"\s*:\s*"([^"]{3,})/);
  if (anyValue?.[1]) {
    return truncate(anyValue[1], 80);
  }
  return "";
}

function truncate(str: string, maxLen: number): string {
  if (str.length <= maxLen) return str;
  return str.slice(0, maxLen) + "…";
}

export default function ToolCallBlock({ toolName, toolId, input, isComplete }: ToolCallBlockProps) {
  const [expanded, setExpanded] = useState(false);

  const summary = getSummary(toolName, input, isComplete);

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
        <span className="text-gray-400 text-xs truncate flex-1">{summary || (isComplete ? "" : "...")}</span>
      </button>
      {expanded && input && (
        <div className="px-3 pb-2 border-t border-gray-700/50">
          {renderExpandedContent(toolName, input, isComplete)}
        </div>
      )}
    </div>
  );
}

function renderExpandedContent(toolName: string, input: string, isComplete: boolean): React.ReactNode {
  if (toolName === "Edit" && isComplete) {
    try {
      const parsed = JSON.parse(input);
      if (parsed.old_string != null && parsed.new_string != null && parsed.file_path) {
        return (
          <div className="mt-1.5">
            <DiffView
              filePath={parsed.file_path}
              oldString={parsed.old_string}
              newString={parsed.new_string}
            />
          </div>
        );
      }
    } catch {
      // fall through to default
    }
  }
  return (
    <pre className="text-xs text-gray-300 whitespace-pre-wrap break-all mt-1.5 overflow-x-auto">
      {formatInput(input)}
    </pre>
  );
}

function formatInput(input: string): string {
  try {
    return JSON.stringify(JSON.parse(input), null, 2);
  } catch {
    return input;
  }
}
