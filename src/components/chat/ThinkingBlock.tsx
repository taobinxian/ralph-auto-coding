"use client";

import { useState, useEffect } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

interface ThinkingBlockProps {
  content: string;
  isComplete: boolean;
}

export default function ThinkingBlock({ content, isComplete }: ThinkingBlockProps) {
  const [collapsed, setCollapsed] = useState(false);

  // Auto-collapse when streaming finishes
  useEffect(() => {
    if (isComplete) {
      setCollapsed(true);
    }
  }, [isComplete]);

  return (
    <div className="my-1">
      <button
        onClick={() => setCollapsed(!collapsed)}
        className="flex items-center gap-1.5 text-gray-500 text-sm cursor-pointer hover:text-gray-400 transition-colors"
      >
        <span className="text-xs">{collapsed ? "▶" : "▼"}</span>
        <span>{isComplete ? "💭 思考过程" : "💭 思考中..."}</span>
      </button>
      {!collapsed && (
        <div className="mt-1 pl-3 border-l-2 border-gray-600 bg-gray-900/50 rounded-r py-2 pr-3">
          <div className="font-mono text-xs text-gray-400 italic prose prose-invert prose-sm max-w-none [&_p]:my-1 [&_ul]:my-1 [&_ol]:my-1 [&_li]:my-0">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>
              {content || " "}
            </ReactMarkdown>
          </div>
        </div>
      )}
    </div>
  );
}
