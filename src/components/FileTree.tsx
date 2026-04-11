"use client";

import { useState, useCallback, useEffect } from "react";

interface TreeNode {
  name: string;
  path: string;
  type: "directory" | "file";
  children?: TreeNode[];
  isLoaded?: boolean;
  isExpanded?: boolean;
  hasGit?: boolean;
  hasRalph?: boolean;
}

export default function FileTree({ projectPath, onFileSelect }: { projectPath: string; onFileSelect?: (filePath: string) => void }) {
  const [roots, setRoots] = useState<TreeNode[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedOnce, setLoadedOnce] = useState(false);

  const loadDir = useCallback(async (dirPath: string): Promise<TreeNode[]> => {
    const res = await fetch(
      `/api/filesystem/list?path=${encodeURIComponent(dirPath)}&showHidden=true&includeFiles=true`
    );
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    return (data.items ?? []).map(
      (item: { name: string; path: string; type: string; hasGit?: boolean; hasRalph?: boolean }) => ({
        name: item.name,
        path: item.path,
        type: item.type as "directory" | "file",
        hasGit: item.hasGit,
        hasRalph: item.hasRalph,
        children: undefined,
        isLoaded: false,
        isExpanded: false,
      })
    );
  }, []);

  const loadRoot = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const nodes = await loadDir(projectPath);
      setRoots(nodes);
      setLoadedOnce(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, [projectPath, loadDir]);

  // Auto-load on mount or when projectPath changes
  useEffect(() => {
    loadRoot();
  }, [loadRoot]);

  const toggleNode = useCallback(
    async (nodePath: string) => {
      const toggle = async (nodes: TreeNode[]): Promise<TreeNode[]> => {
        const result: TreeNode[] = [];
        for (const node of nodes) {
          if (node.path === nodePath) {
            if (!node.isLoaded) {
              try {
                const children = await loadDir(node.path);
                result.push({ ...node, isExpanded: true, isLoaded: true, children });
              } catch {
                result.push({ ...node, isExpanded: true, isLoaded: true, children: [] });
              }
            } else {
              result.push({ ...node, isExpanded: !node.isExpanded });
            }
          } else if (node.children) {
            result.push({ ...node, children: await toggle(node.children) });
          } else {
            result.push(node);
          }
        }
        return result;
      };
      setRoots((prev) => {
        // Trigger async update
        toggle(prev).then(setRoots);
        return prev;
      });
    },
    [loadDir]
  );

  if (!loadedOnce) {
    return (
      <div className="flex h-full flex-col overflow-hidden rounded-xl border"
        style={{ backgroundColor: "rgba(255,255,255,0.03)", borderColor: "rgba(255,255,255,0.1)" }}>
        <div className="flex items-center justify-between border-b px-4 py-2"
          style={{ borderColor: "rgba(255,255,255,0.1)" }}>
          <span className="text-sm font-medium" style={{ color: "var(--color-text-primary)" }}>
            文件树
          </span>
        </div>
        <div className="flex flex-1 items-center justify-center">
          <button
            onClick={loadRoot}
            disabled={loading}
            className="rounded-lg px-4 py-2 text-sm font-medium text-white transition-all hover:brightness-110 disabled:opacity-50"
            style={{ background: "linear-gradient(135deg, var(--color-accent), #2563eb)" }}
          >
            {loading ? "加载中..." : "加载文件树"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-xl border"
      style={{ backgroundColor: "rgba(255,255,255,0.03)", borderColor: "rgba(255,255,255,0.1)" }}>
      <div className="flex items-center justify-between border-b px-4 py-2"
        style={{ borderColor: "rgba(255,255,255,0.1)" }}>
        <span className="text-sm font-medium" style={{ color: "var(--color-text-primary)" }}>
          {projectPath.split("/").pop()}
        </span>
        <button
          onClick={loadRoot}
          className="text-xs transition-colors hover:brightness-125"
          style={{ color: "var(--color-text-muted)" }}
          title="刷新"
        >
          ↻
        </button>
      </div>
      {error && (
        <div className="px-4 py-2 text-xs text-red-400">{error}</div>
      )}
      <div className="flex-1 overflow-y-auto overflow-x-hidden p-2 font-mono text-xs custom-scrollbar">
        {roots.length === 0 ? (
          <div className="py-4 text-center" style={{ color: "var(--color-text-muted)" }}>空目录</div>
        ) : (
          <NodeList nodes={roots} depth={0} onToggle={toggleNode} onFileClick={onFileSelect} />
        )}
      </div>
    </div>
  );
}

function NodeList({
  nodes,
  depth,
  onToggle,
  onFileClick,
}: {
  nodes: TreeNode[];
  depth: number;
  onToggle: (path: string) => void;
  onFileClick?: (path: string) => void;
}) {
  return (
    <>
      {nodes.map((node) => (
        <div key={node.path}>
          <button
            onClick={() => { if (node.type === "directory") onToggle(node.path); else onFileClick?.(node.path); }}
            className="flex w-full items-center gap-1 rounded px-1 py-0.5 text-left transition-colors hover:bg-white/5 cursor-pointer"
            style={{ paddingLeft: `${depth * 16 + 4}px` }}
          >
            <span className="w-4 text-center" style={{ color: "var(--color-text-muted)" }}>
              {node.type === "directory" ? (node.isExpanded ? "▼" : "▶") : ""}
            </span>
            <span style={{ color: node.type === "directory" ? "var(--color-accent)" : "var(--color-text-secondary)" }}>
              {node.type === "directory" ? "📁" : "📄"}
            </span>
            <span
              className="truncate"
              style={{
                color: node.name.startsWith(".")
                  ? "var(--color-text-muted)"
                  : "var(--color-text-primary)",
              }}
            >
              {node.name}
            </span>
            {node.hasGit && (
              <span className="ml-1 text-[10px]" style={{ color: "var(--color-accent)" }}>●</span>
            )}
            {node.hasRalph && (
              <span className="ml-0.5 text-[10px]" style={{ color: "var(--color-success)" }}>●</span>
            )}
          </button>
          {node.isExpanded && node.children && (
            <NodeList nodes={node.children} depth={depth + 1} onToggle={onToggle} onFileClick={onFileClick} />
          )}
        </div>
      ))}
    </>
  );
}
