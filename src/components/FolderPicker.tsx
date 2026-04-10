"use client";

import { useState, useEffect, useCallback } from "react";
import type { DirectoryItem, DirectoryListResponse } from "@/types";

interface FolderPickerProps {
  open: boolean;
  onClose: () => void;
  onSelect: (path: string) => void;
  initialPath?: string;
}

interface TreeNode extends DirectoryItem {
  children?: TreeNode[];
  loaded: boolean;
  expanded: boolean;
}

export default function FolderPicker({ open, onClose, onSelect, initialPath }: FolderPickerProps) {
  const [currentPath, setCurrentPath] = useState(initialPath || "/Users");
  const [items, setItems] = useState<TreeNode[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);

  const fetchDirectory = useCallback(async (dirPath: string): Promise<DirectoryItem[]> => {
    const res = await fetch(`/api/filesystem/list?path=${encodeURIComponent(dirPath)}`);
    const data: DirectoryListResponse = await res.json();
    if (data.error) {
      throw new Error(data.error);
    }
    return data.items;
  }, []);

  // Load root directory when modal opens or currentPath changes
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchDirectory(currentPath)
      .then((dirItems) => {
        if (cancelled) return;
        setItems(
          dirItems.map((item) => ({
            ...item,
            loaded: false,
            expanded: false,
          }))
        );
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err.message);
        setItems([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [open, currentPath, fetchDirectory]);

  // Breadcrumb segments from currentPath
  const breadcrumbs = currentPath.split("/").filter(Boolean);

  const navigateTo = (path: string) => {
    setCurrentPath(path);
    setSelectedPath(null);
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" data-testid="folder-picker-overlay">
      <div className="w-full max-w-xl rounded-2xl shadow-2xl flex flex-col bg-slate-900/90 backdrop-blur-xl border border-white/10" style={{ maxHeight: "70vh" }}>
        {/* Header */}
        <div className="px-5 pt-5 pb-3 border-b border-white/10">
          <h2 className="text-lg font-semibold mb-3" style={{ color: "var(--color-text-primary)" }}>选择项目文件夹</h2>
          {/* Breadcrumb */}
          <div className="flex items-center gap-1 text-sm overflow-x-auto" style={{ color: "var(--color-text-muted)" }}>
            <button
              onClick={() => navigateTo("/")}
              className="hover:text-blue-400 shrink-0 font-medium"
            >
              /
            </button>
            {breadcrumbs.map((segment, index) => {
              const segPath = "/" + breadcrumbs.slice(0, index + 1).join("/");
              return (
                <span key={segPath} className="flex items-center gap-1 shrink-0">
                  <span style={{ color: "var(--color-text-muted)" }}>/</span>
                  <button
                    onClick={() => navigateTo(segPath)}
                    className={`hover:text-blue-400 ${index === breadcrumbs.length - 1 ? "font-medium" : ""}`}
                    style={index === breadcrumbs.length - 1 ? { color: "var(--color-text-primary)" } : undefined}
                  >
                    {segment}
                  </button>
                </span>
              );
            })}
          </div>
        </div>

        {/* File tree */}
        <div className="flex-1 overflow-y-auto px-2 py-2">
          {loading && (
            <div className="flex items-center justify-center py-8 text-sm" style={{ color: "var(--color-text-muted)" }}>
              <svg className="h-5 w-5 animate-spin text-blue-500 mr-2" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
              加载中...
            </div>
          )}
          {error && (
            <div className="py-4 px-3 text-sm" style={{ color: "var(--color-danger)" }}>{error}</div>
          )}
          {!loading && !error && items.length === 0 && (
            <div className="py-8 text-center text-sm" style={{ color: "var(--color-text-muted)" }}>此目录下没有子文件夹</div>
          )}
          {!loading && !error && items.length > 0 && (
            <TreeList
              nodes={items}
              setNodes={setItems}
              selectedPath={selectedPath}
              onSelectPath={setSelectedPath}
              onNavigate={navigateTo}
              fetchDirectory={fetchDirectory}
              depth={0}
            />
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-white/10 flex items-center justify-between">
          <div className="text-sm truncate max-w-xs" style={{ color: "var(--color-text-muted)" }}>
            {selectedPath ? (
              <span>已选择: <span className="font-mono" style={{ color: "var(--color-text-secondary)" }}>{selectedPath}</span></span>
            ) : (
              <span>点击文件夹名称选择，双击进入</span>
            )}
          </div>
          <div className="flex gap-3">
            <button
              onClick={onClose}
              className="rounded-lg border px-4 py-2 text-sm font-medium bg-white/10 border-white/20 hover:bg-white/15 transition-colors"
              style={{ color: "var(--color-text-secondary)" }}
              data-testid="folder-picker-cancel"
            >
              取消
            </button>
            <button
              onClick={() => {
                const pathToUse = selectedPath || currentPath;
                onSelect(pathToUse);
                onClose();
              }}
              disabled={!selectedPath && currentPath === "/"}
              className="rounded-lg px-4 py-2 text-sm font-medium text-white disabled:opacity-50 disabled:cursor-not-allowed transition-all hover:brightness-110"
              style={{ background: "linear-gradient(135deg, var(--color-accent), #2563eb)" }}
            >
              选择
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// Recursive tree list component
function TreeList({
  nodes,
  setNodes,
  selectedPath,
  onSelectPath,
  onNavigate,
  fetchDirectory,
  depth,
}: {
  nodes: TreeNode[];
  setNodes: (nodes: TreeNode[]) => void;
  selectedPath: string | null;
  onSelectPath: (path: string) => void;
  onNavigate: (path: string) => void;
  fetchDirectory: (path: string) => Promise<DirectoryItem[]>;
  depth: number;
}) {
  const handleToggle = async (node: TreeNode) => {
    if (node.expanded) {
      setNodes(nodes.map((n) => (n.path === node.path ? { ...n, expanded: false } : n)));
      return;
    }
    if (!node.loaded) {
      try {
        const children = await fetchDirectory(node.path);
        const childNodes: TreeNode[] = children.map((child) => ({
          ...child,
          loaded: false,
          expanded: false,
        }));
        setNodes(
          nodes.map((n) =>
            n.path === node.path ? { ...n, expanded: true, loaded: true, children: childNodes } : n
          )
        );
      } catch {
        // Directory not readable
      }
    } else {
      setNodes(nodes.map((n) => (n.path === node.path ? { ...n, expanded: true } : n)));
    }
  };

  const updateChildNodes = (parentPath: string, newChildren: TreeNode[]) => {
    setNodes(
      nodes.map((n) => (n.path === parentPath ? { ...n, children: newChildren } : n))
    );
  };

  return (
    <ul className="space-y-0.5">
      {nodes.map((node) => (
        <li key={node.path}>
          <div
            className={`flex items-center gap-2 px-2 py-1.5 rounded-md cursor-pointer text-sm ${
              selectedPath === node.path
                ? "bg-white/10"
                : "hover:bg-white/5"
            }`}
            style={{ color: selectedPath === node.path ? "var(--color-accent)" : "var(--color-text-secondary)", paddingLeft: `${depth * 16 + 8}px` }}
            onClick={() => onSelectPath(node.path)}
            onDoubleClick={() => onNavigate(node.path)}
          >
            {/* Expand/collapse arrow */}
            <button
              onClick={(e) => {
                e.stopPropagation();
                handleToggle(node);
              }}
              className="w-4 h-4 flex items-center justify-center shrink-0"
              style={{ color: "var(--color-text-muted)" }}
            >
              <svg
                className={`h-3 w-3 transition-transform ${node.expanded ? "rotate-90" : ""}`}
                fill="currentColor"
                viewBox="0 0 20 20"
              >
                <path
                  fillRule="evenodd"
                  d="M7.21 14.77a.75.75 0 01.02-1.06L11.168 10 7.23 6.29a.75.75 0 111.04-1.08l4.5 4.25a.75.75 0 010 1.08l-4.5 4.25a.75.75 0 01-1.06-.02z"
                  clipRule="evenodd"
                />
              </svg>
            </button>

            {/* Folder icon */}
            <svg className="h-4 w-4 text-yellow-500 shrink-0" fill="currentColor" viewBox="0 0 20 20">
              <path d="M2 6a2 2 0 012-2h5l2 2h5a2 2 0 012 2v6a2 2 0 01-2 2H4a2 2 0 01-2-2V6z" />
            </svg>

            {/* Name */}
            <span className="truncate">{node.name}</span>

            {/* Git indicator */}
            {node.hasGit && (
              <span className="shrink-0 h-2 w-2 rounded-full bg-blue-500" title="Git 仓库" />
            )}

            {/* Ralph indicator */}
            {node.hasRalph && (
              <span className="shrink-0 h-2 w-2 rounded-full bg-green-500" title="Ralph 项目" />
            )}
          </div>

          {/* Children */}
          {node.expanded && node.children && node.children.length > 0 && (
            <TreeList
              nodes={node.children}
              setNodes={(newChildren) => updateChildNodes(node.path, newChildren)}
              selectedPath={selectedPath}
              onSelectPath={onSelectPath}
              onNavigate={onNavigate}
              fetchDirectory={fetchDirectory}
              depth={depth + 1}
            />
          )}
          {node.expanded && node.loaded && (!node.children || node.children.length === 0) && (
            <div
              className="text-xs py-1"
              style={{ color: "var(--color-text-muted)", paddingLeft: `${(depth + 1) * 16 + 8}px` }}
            >
              (空)
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
