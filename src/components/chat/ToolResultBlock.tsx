"use client";

import { useState, useMemo } from "react";

interface ToolResultBlockProps {
  toolId: string;
  content: string;
  isError: boolean;
  toolName?: string;
}

const LANG_MAP: Record<string, string> = {
  ts: "typescript",
  tsx: "typescript",
  js: "javascript",
  jsx: "javascript",
  py: "python",
  rb: "ruby",
  rs: "rust",
  go: "go",
  java: "java",
  json: "json",
  yaml: "yaml",
  yml: "yaml",
  md: "markdown",
  css: "css",
  html: "html",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  sql: "sql",
  toml: "toml",
  xml: "xml",
};

function getLanguageFromPath(content: string): string | null {
  // Try to extract file extension from the first few lines (Read result often starts with line numbers)
  const ext = content.match(/\.(\w+)/)?.[1]?.toLowerCase();
  if (ext && LANG_MAP[ext]) return LANG_MAP[ext];
  return null;
}

function getFileNameFromContent(content: string): string | null {
  // Read results often don't include the filename in content itself
  // The filename comes from the parent ToolCallBlock's input
  return null;
}

function countLines(text: string): number {
  if (!text) return 0;
  return text.split("\n").length;
}

export default function ToolResultBlock({
  toolId,
  content,
  isError,
  toolName,
}: ToolResultBlockProps) {
  const lineCount = useMemo(() => countLines(content), [content]);
  const isShellLike = toolName === "Bash" || toolName === "shell";
  const defaultCollapsed = isShellLike ? lineCount > 20 : lineCount > 50;
  const [collapsed, setCollapsed] = useState(defaultCollapsed);

  const borderColor = isError ? "border-red-500" : "border-gray-600";

  // Error result
  if (isError) {
    return (
      <div className={`ml-4 pl-3 border-l-2 ${borderColor} my-1`}>
        <div className="bg-red-900/20 rounded px-3 py-2">
          <pre className="font-mono text-xs text-red-300 whitespace-pre-wrap break-all overflow-x-auto">
            {content}
          </pre>
        </div>
      </div>
    );
  }

  // Edit result - success message
  if (toolName === "Edit") {
    return (
      <div className={`ml-4 pl-3 border-l-2 ${borderColor} my-1`}>
        <span className="text-green-400 text-sm font-mono">✓ 文件已修改</span>
      </div>
    );
  }

  // Write result - success message
  if (toolName === "Write") {
    return (
      <div className={`ml-4 pl-3 border-l-2 ${borderColor} my-1`}>
        <span className="text-green-400 text-sm font-mono">✓ 文件已创建</span>
      </div>
    );
  }

  // Bash / shell result - terminal style output
  if (isShellLike) {
    return (
      <div className={`ml-4 pl-3 border-l-2 ${borderColor} my-1`}>
        {collapsed ? (
          <button
            onClick={() => setCollapsed(false)}
            className="text-xs text-gray-400 hover:text-gray-300 cursor-pointer font-mono"
          >
            ▶ 展开 {lineCount} 行输出
          </button>
        ) : (
          <div>
            {lineCount > 20 && (
              <button
                onClick={() => setCollapsed(true)}
                className="text-xs text-gray-400 hover:text-gray-300 cursor-pointer font-mono mb-1"
              >
                ▼ 折叠输出
              </button>
            )}
            <div className="bg-[#0d1117] rounded px-3 py-2 overflow-x-auto">
              <pre className="font-mono text-xs text-gray-300 whitespace-pre-wrap break-all">
                {content}
              </pre>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Read result - code block with file content
  if (toolName === "Read") {
    return (
      <div className={`ml-4 pl-3 border-l-2 ${borderColor} my-1`}>
        {collapsed ? (
          <button
            onClick={() => setCollapsed(false)}
            className="text-xs text-gray-400 hover:text-gray-300 cursor-pointer font-mono"
          >
            ▶ 展开 {lineCount} 行内容
          </button>
        ) : (
          <div>
            {lineCount > 50 && (
              <button
                onClick={() => setCollapsed(true)}
                className="text-xs text-gray-400 hover:text-gray-300 cursor-pointer font-mono mb-1"
              >
                ▼ 折叠内容
              </button>
            )}
            <div className="bg-[#0d1117] rounded overflow-hidden">
              <div className="bg-[#2d333b] px-3 py-1">
                <span className="text-xs text-gray-400 font-mono">文件内容</span>
              </div>
              <div className="px-3 py-2 overflow-x-auto">
                <pre className="font-mono text-xs text-gray-300 whitespace-pre-wrap break-all">
                  {content}
                </pre>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Default - raw code block for other tools
  return (
    <div className={`ml-4 pl-3 border-l-2 ${borderColor} my-1`}>
      {collapsed ? (
        <button
          onClick={() => setCollapsed(false)}
          className="text-xs text-gray-400 hover:text-gray-300 cursor-pointer font-mono"
        >
          ▶ 展开 {lineCount} 行内容
        </button>
      ) : (
        <div>
          {lineCount > 50 && (
            <button
              onClick={() => setCollapsed(true)}
              className="text-xs text-gray-400 hover:text-gray-300 cursor-pointer font-mono mb-1"
            >
              ▼ 折叠内容
            </button>
          )}
          <div className="bg-[#0d1117] rounded px-3 py-2 overflow-x-auto">
            <pre className="font-mono text-xs text-gray-300 whitespace-pre-wrap break-all">
              {content}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
