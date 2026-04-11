"use client";

import { useState, useEffect, useCallback } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";

const EXT_LANG_MAP: Record<string, string> = {
  ts: "typescript", tsx: "tsx", js: "javascript", jsx: "jsx",
  py: "python", rb: "ruby", go: "go", rs: "rust",
  java: "java", kt: "kotlin", swift: "swift",
  css: "css", scss: "scss", html: "html", xml: "xml",
  json: "json", yaml: "yaml", yml: "yaml", toml: "toml",
  md: "markdown", sh: "bash", bash: "bash", zsh: "bash",
  sql: "sql", graphql: "graphql", proto: "protobuf",
  dockerfile: "docker", makefile: "makefile",
};

function getLanguage(ext: string, fileName: string): string {
  const lower = ext.toLowerCase();
  if (EXT_LANG_MAP[lower]) return EXT_LANG_MAP[lower];
  const nameLower = fileName.toLowerCase();
  if (nameLower === "dockerfile") return "docker";
  if (nameLower === "makefile") return "makefile";
  return "text";
}

interface FileViewerProps {
  filePath: string | null;
  onClose: () => void;
}

export default function FileViewer({ filePath, onClose }: FileViewerProps) {
  const [content, setContent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const loadFile = useCallback(async (path: string) => {
    setLoading(true);
    setError(null);
    setContent(null);
    try {
      const res = await fetch(`/api/filesystem/read?path=${encodeURIComponent(path)}`);
      const data = await res.json();
      if (data.error) {
        setError(data.error);
      } else {
        setContent(data.content);
      }
    } catch {
      setError("加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (filePath) loadFile(filePath);
  }, [filePath, loadFile]);

  if (!filePath) return null;

  const fileName = filePath.split("/").pop() ?? "";
  const ext = fileName.split(".").pop() ?? "";
  const lang = getLanguage(ext, fileName);
  const isMarkdown = lang === "markdown";
  const lineCount = content ? content.split("\n").length : 0;

  const handleCopy = async () => {
    if (!content) return;
    await navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-xl border"
      style={{ backgroundColor: "rgba(255,255,255,0.03)", borderColor: "rgba(255,255,255,0.1)" }}>
      {/* Header */}
      <div className="flex items-center justify-between border-b px-4 py-2"
        style={{ borderColor: "rgba(255,255,255,0.1)", backgroundColor: "rgba(255,255,255,0.03)" }}>
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-sm" style={{ color: "var(--color-text-muted)" }}>📄</span>
          <span className="text-sm font-medium truncate" style={{ color: "var(--color-text-primary)" }}>
            {fileName}
          </span>
          <span className="text-[10px] px-1.5 py-0.5 rounded"
            style={{ backgroundColor: "rgba(255,255,255,0.1)", color: "var(--color-text-muted)" }}>
            {lang}
          </span>
          {content && (
            <span className="text-[10px]" style={{ color: "var(--color-text-muted)" }}>
              {lineCount} 行
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleCopy}
            disabled={!content}
            className="text-xs px-2 py-1 rounded transition-colors hover:bg-white/10"
            style={{ color: copied ? "var(--color-success)" : "var(--color-text-muted)" }}
          >
            {copied ? "✓ 已复制" : "复制"}
          </button>
          <button
            onClick={onClose}
            className="text-sm px-2 py-1 rounded transition-colors hover:bg-white/10"
            style={{ color: "var(--color-text-muted)" }}
          >
            ✕
          </button>
        </div>
      </div>

      {/* Path breadcrumb */}
      <div className="px-4 py-1 border-b text-[10px] font-mono truncate"
        style={{ borderColor: "rgba(255,255,255,0.05)", color: "var(--color-text-muted)" }}>
        {filePath}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-auto custom-scrollbar">
        {loading && (
          <div className="flex items-center justify-center h-full">
            <span className="text-sm" style={{ color: "var(--color-text-muted)" }}>加载中...</span>
          </div>
        )}
        {error && (
          <div className="flex items-center justify-center h-full">
            <span className="text-sm text-red-400">{error}</span>
          </div>
        )}
        {content !== null && !loading && (
          isMarkdown ? (
            <div className="p-4 prose prose-invert prose-sm max-w-none">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
            </div>
          ) : (
            <SyntaxHighlighter
              language={lang}
              style={oneDark}
              showLineNumbers
              customStyle={{
                margin: 0,
                padding: "12px",
                fontSize: "12px",
                background: "transparent",
                minHeight: "100%",
              }}
              lineNumberStyle={{ color: "rgba(255,255,255,0.2)", minWidth: "3em" }}
            >
              {content}
            </SyntaxHighlighter>
          )
        )}
      </div>
    </div>
  );
}
