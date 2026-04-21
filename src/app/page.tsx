"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import ProgressPanel from "@/components/ProgressPanel";
import TerminalOutput from "@/components/TerminalOutput";
import ChatPanel from "@/components/ChatPanel";
import FileTree from "@/components/FileTree";
import FileViewer from "@/components/FileViewer";
import FolderPicker from "@/components/FolderPicker";
import PrdForm from "@/components/PrdForm";
import InstanceList from "@/components/InstanceList";
import { getTokenPayload } from "@/lib/client-auth";
import type { ValidationResponse, TaskInfo, RalphInstance, InstancesResponse, RalphInitResponse } from "@/types";

export default function Home() {
  const router = useRouter();
  const [currentUsername, setCurrentUsername] = useState<string | null>(null);
  const [path, setPath] = useState("/Users/taobinxian/ralph-dashboard");
  const [validating, setValidating] = useState(false);
  const [result, setResult] = useState<ValidationResponse | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [folderPickerOpen, setFolderPickerOpen] = useState(false);
  const [prdFormOpen, setPrdFormOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"terminal" | "chat" | "files">("terminal");
  const [viewingFile, setViewingFile] = useState<string | null>(null);
  const [claudeSessionId, setClaudeSessionId] = useState<string | null>(null);
  const claudeSessionCreatedForPath = useRef<string | null>(null);

  const [maxIterations, setMaxIterations] = useState(10);
  const [runningTask, setRunningTask] = useState<TaskInfo | null>(null);
  const [starting, setStarting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [cliSwitching, setCliSwitching] = useState(false);

  // Archive confirmation modal state
  const [archiveModal, setArchiveModal] = useState<{
    open: boolean;
    type: "needsArchive" | "continueProgress" | null;
    lastBranch: string | null;
    currentBranch: string | null;
  }>({ open: false, type: null, lastBranch: null, currentBranch: null });
  const [archiving, setArchiving] = useState(false);

  // Ralph init modal state
  const [initModalOpen, setInitModalOpen] = useState(false);
  const [initializing, setInitializing] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [initSuccess, setInitSuccess] = useState(false);

  const [instances, setInstances] = useState<RalphInstance[]>([]);
  const [selectedInstanceId, setSelectedInstanceId] = useState<string | null>(null);
  const instancesPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const initialSelectionDone = useRef(false);

  useEffect(() => {
    const payload = getTokenPayload();
    if (payload) {
      setCurrentUsername(payload.username);
    }
  }, []);

  function handleLogout() {
    document.cookie = "token=; path=/; max-age=0";
    router.push("/login");
  }

  const validate = useCallback(async (pathValue: string) => {
    if (!pathValue.trim()) {
      setResult(null);
      return;
    }
    setValidating(true);
    try {
      const res = await fetch("/api/validate-path", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: pathValue }),
      });
      const data: ValidationResponse = await res.json();
      setResult(data);
    } catch {
      setResult({
        valid: false,
        checks: {
          exists: false,
          isDirectory: false,
          isGitRepo: false,
          hasRalphSh: false,
          hasPrdJson: false,
          cliName: "claude",
          cliAvailable: false,
          cliExplicit: false,
        },
        error: "网络错误，无法连接到服务器",
      });
    } finally {
      setValidating(false);
    }
  }, []);

  useEffect(() => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }
    if (path.trim()) {
      debounceRef.current = setTimeout(() => {
        validate(path);
      }, 500);
    } else {
      setResult(null);
    }
    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
    };
  }, [path, validate]);

  // Poll instances every 5 seconds
  const fetchInstances = useCallback(async () => {
    try {
      const res = await fetch("/api/ralph/instances");
      const data: InstancesResponse = await res.json();
      setInstances(data.instances);

      // Derive runningTask from dashboard instances using functional setState
      // to avoid stale closure issues with setInterval
      setRunningTask((prev) => {
        const dashboardRunning = data.instances.find(
          (i) => i.source === "dashboard" && i.status === "running"
        );
        if (dashboardRunning) {
          return {
            taskId: dashboardRunning.instanceId,
            projectPath: dashboardRunning.projectPath,
            pid: dashboardRunning.pid,
            startTime: dashboardRunning.startTime,
            status: "running",
          };
        }
        // If we had a running task that's now finished
        if (prev && prev.status === "running") {
          const finished = data.instances.find(
            (i) => i.instanceId === prev.taskId
          );
          if (finished) {
            return {
              taskId: finished.instanceId,
              projectPath: finished.projectPath,
              pid: finished.pid,
              startTime: finished.startTime,
              status: finished.status,
            };
          }
          return null;
        }
        return prev;
      });

      // Auto-select first instance on initial load
      if (!initialSelectionDone.current && data.instances.length > 0) {
        initialSelectionDone.current = true;
        setSelectedInstanceId(data.instances[0].instanceId);
        setPath(data.instances[0].projectPath);
        validate(data.instances[0].projectPath);
      }
    } catch {
      // ignore fetch errors
    }
  }, [validate]);

  useEffect(() => {
    fetchInstances();
    instancesPollRef.current = setInterval(fetchInstances, 5000);
    return () => {
      if (instancesPollRef.current) {
        clearInterval(instancesPollRef.current);
        instancesPollRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const doStart = async () => {
    setStarting(true);
    try {
      const res = await fetch("/api/ralph/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectPath: path, maxIterations }),
      });
      const data: { taskId: string } = await res.json();
      setRunningTask({
        taskId: data.taskId,
        projectPath: path,
        pid: undefined,
        startTime: Date.now(),
        status: "running",
      });
    } catch {
      // ignore
    } finally {
      setStarting(false);
    }
  };

  const handleStart = async () => {
    setStarting(true);
    try {
      const res = await fetch(`/api/ralph/check-archive?projectPath=${encodeURIComponent(path)}`);
      const data: { needsArchive: boolean; currentBranch: string | null; lastBranch: string | null; hasProgress: boolean } = await res.json();

      if (data.needsArchive) {
        setArchiveModal({ open: true, type: "needsArchive", lastBranch: data.lastBranch, currentBranch: data.currentBranch });
        setStarting(false);
        return;
      }

      if (data.hasProgress && !data.needsArchive) {
        setArchiveModal({ open: true, type: "continueProgress", lastBranch: data.lastBranch, currentBranch: data.currentBranch });
        setStarting(false);
        return;
      }

      await doStart();
    } catch {
      // If check fails, just start directly
      await doStart();
    }
  };

  const handleArchiveAndStart = async () => {
    setArchiving(true);
    try {
      await fetch("/api/ralph/archive", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectPath: path }),
      });
      setArchiveModal({ open: false, type: null, lastBranch: null, currentBranch: null });
      await doStart();
    } catch {
      // ignore
    } finally {
      setArchiving(false);
    }
  };

  const handleDirectStart = async () => {
    setArchiveModal({ open: false, type: null, lastBranch: null, currentBranch: null });
    await doStart();
  };

  const handleArchiveCancel = () => {
    setArchiveModal({ open: false, type: null, lastBranch: null, currentBranch: null });
  };

  const handleStop = async () => {
    const taskToStop = currentPathRunning ?? runningTask;
    if (!taskToStop) return;
    const stopTaskId = currentPathRunning ? currentPathRunning.instanceId : runningTask?.taskId;
    if (!stopTaskId) return;
    setStopping(true);
    try {
      if (currentPathRunning?.source === "external" && currentPathRunning.pid) {
        await fetch("/api/ralph/kill", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pid: currentPathRunning.pid }),
        });
      } else {
        await fetch("/api/ralph/stop", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ taskId: stopTaskId }),
        });
      }
      if (runningTask?.taskId === stopTaskId) {
        setRunningTask({ ...runningTask!, status: "stopped" });
      }
    } catch {
      // ignore
    } finally {
      setStopping(false);
    }
  };

  const [pendingChatMessage, setPendingChatMessage] = useState<string | null>(null);
  const [prdReady, setPrdReady] = useState(false);

  const handlePrdGenerate = (projectName: string, description: string) => {
    setPrdFormOpen(false);
    setActiveTab("chat");
    const prompt = `请为以下功能生成 Ralph 格式的 prd.json，并将文件保存到 scripts/ralph/prd.json：\n\n项目名称：${projectName}\n功能描述：${description}\n\n重要：prd.json 必须保存到 scripts/ralph/prd.json（不是 .claude/skills/ 目录）。\n\n要求：\n1. 输出完整的 prd.json JSON，遵循 Ralph PRD 格式（包含 project、branchName、description、userStories 数组）\n2. 每个 story 足够小可在一次 Ralph 迭代内完成\n3. 验收标准具体可验证，最后一条必须是 Typecheck passes\n4. 直接将 JSON 写入 scripts/ralph/prd.json 文件`;
    setPendingChatMessage(prompt);
  };

  // Check if current path has a running task (not global - allows starting new instances on different paths)
  const currentPathRunning = instances.find(
    (i) => i.projectPath === path && i.status === "running"
  );
  const isRunning = !!currentPathRunning;

  // Derive selected instance and computed paths for detail view
  const selectedInstance = instances.find((i) => i.instanceId === selectedInstanceId) ?? null;
  const progressPath = selectedInstance?.projectPath || path;
  const terminalTaskId =
    selectedInstance?.source === "dashboard"
      ? selectedInstance.instanceId
      : runningTask?.status === "running"
        ? runningTask.taskId
        : null;

  const allPathChecksPassed = result !== null && !result.error && result.checks.exists &&
    result.checks.isDirectory && result.checks.isGitRepo &&
    result.checks.hasRalphSh;

  const isFullyValid = result?.valid === true;
  const cliWarning = allPathChecksPassed && !result?.checks.cliAvailable;
  const cliName = result?.checks.cliName ?? "claude";
  const cliIsDefault = result ? !result.checks.cliExplicit : true;
  const noPrdJson = isFullyValid && !result?.checks.hasPrdJson;
  const canInitRalph = result !== null && result.checks.exists === true && result.checks.isDirectory === true && result.checks.isGitRepo === true && result.checks.hasRalphSh === false;
  const canInitGit = result !== null && result.checks.exists === true && result.checks.isDirectory === true && result.checks.isGitRepo === false;

  // Auto-create Claude session when path is validated
  useEffect(() => {
    if (!isFullyValid || !path || claudeSessionCreatedForPath.current === path) return;
    const createSession = async () => {
      try {
        const res = await fetch("/api/claude/create", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ projectPath: path }),
        });
        const data: { sessionId: string } = await res.json();
        if (data.sessionId) {
          setClaudeSessionId(data.sessionId);
          claudeSessionCreatedForPath.current = path;
        }
      } catch {
        // ignore
      }
    };
    createSession();
  }, [isFullyValid, path]);

  return (
    <main className="min-h-screen">
      {/* Header Bar */}
      <header
        className="sticky top-0 z-30 flex items-center justify-between px-8 py-4 backdrop-blur-xl animate-fade-in-up"
        style={{
          backgroundColor: "rgba(15, 23, 42, 0.6)",
          boxShadow: "0 1px 0 0 rgba(59,130,246,0.3)",
        }}
        data-testid="header-bar"
      >
        <div className="flex items-center gap-3">
          {/* Stylized SVG icon */}
          <svg width="32" height="32" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg">
            <rect x="2" y="2" width="28" height="28" rx="6" stroke="var(--color-accent)" strokeWidth="2" />
            <path d="M10 10h4v4h-4zM18 10h4v4h-4zM10 18h4v4h-4zM18 18h4v4h-4z" fill="var(--color-accent)" opacity="0.7" />
            <circle cx="16" cy="16" r="3" fill="var(--color-accent)" />
          </svg>
          <span
            className="text-xl font-[family-name:var(--font-sans)]"
            style={{ fontWeight: 700, color: "var(--color-text-primary)" }}
          >
            Ralph Dashboard
          </span>
        </div>
        <div className="flex items-center gap-4">
          <div
            className="flex items-center gap-2 text-sm"
            style={{ color: "var(--color-text-secondary)" }}
            data-testid="running-count"
          >
            <span className="relative flex h-2 w-2">
              <span
                className="absolute inline-flex h-full w-full rounded-full opacity-75 animate-ping"
                style={{ backgroundColor: "var(--color-success)" }}
              />
              <span
                className="relative inline-flex h-2 w-2 rounded-full"
                style={{ backgroundColor: "var(--color-success)" }}
              />
            </span>
            <span>
              {instances.filter((i) => i.status === "running").length} 个运行中
            </span>
          </div>
          {currentUsername && (
            <div className="flex items-center gap-3 text-sm">
              <span style={{ color: "var(--color-text-secondary)" }}>
                {currentUsername}
              </span>
              <button
                type="button"
                onClick={handleLogout}
                className="px-3 py-1 rounded-md text-sm cursor-pointer transition-opacity hover:opacity-80"
                style={{
                  backgroundColor: "rgba(255,255,255,0.1)",
                  color: "var(--color-text-secondary)",
                  border: "1px solid var(--color-border)",
                }}
              >
                登出
              </button>
            </div>
          )}
        </div>
      </header>

      <div className="p-8 flex flex-col" style={{ minHeight: "calc(100vh - 64px)" }}>

      {/* Instance List */}
      <div className="animate-fade-in-up" style={{ animationDelay: "100ms" }}>
      <InstanceList
        instances={instances}
        selectedId={selectedInstanceId}
        onSelect={(id) => {
          setSelectedInstanceId(id);
          const inst = instances.find((i) => i.instanceId === id);
          if (inst) {
            setPath(inst.projectPath);
            validate(inst.projectPath);
          }
        }}
        onKill={async (inst) => {
          if (!confirm(`确定终止 ${inst.projectPath.split("/").pop()} 实例？`)) return;
          if (inst.source === "dashboard") {
            await fetch("/api/ralph/stop", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ taskId: inst.instanceId }) });
          } else if (inst.pid) {
            await fetch("/api/ralph/kill", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pid: inst.pid }) });
          }
          fetchInstances();
        }}
      />
      </div>

      {/* Path Input Section */}
      <div className="mb-8 max-w-2xl animate-fade-in-up" data-testid="path-input-section" style={{ animationDelay: "200ms" }}>
        <label htmlFor="project-path" className="block text-sm font-medium mb-2" style={{ color: "var(--color-text-secondary)" }}>
          项目路径
        </label>
        <div className="flex items-center gap-3">
          <div className="relative flex-1">
            <input
              id="project-path"
              type="text"
              value={path}
              onChange={(e) => setPath(e.target.value)}
              placeholder="/path/to/your/project"
              className="w-full rounded-lg border px-4 py-2.5 pr-10 text-sm bg-white/5 border-white/10 text-white placeholder-white/30 focus:outline-none transition-all duration-200"
              style={{
                boxShadow: undefined,
              }}
              onFocus={(e) => {
                e.currentTarget.style.borderColor = "var(--color-accent)";
                e.currentTarget.style.boxShadow = "0 0 0 3px rgba(59,130,246,0.15)";
              }}
              onBlur={(e) => {
                e.currentTarget.style.borderColor = "rgba(255,255,255,0.1)";
                e.currentTarget.style.boxShadow = "none";
              }}
            />
            {/* Status icon */}
            {validating && (
              <div className="absolute right-3 top-1/2 -translate-y-1/2">
                <svg className="h-5 w-5 animate-spin text-blue-500" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
              </div>
            )}
            {!validating && isFullyValid && (
              <div className="absolute right-3 top-1/2 -translate-y-1/2">
                <svg className="h-5 w-5 text-green-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
              </div>
            )}
            {!validating && allPathChecksPassed && cliWarning && (
              <div className="absolute right-3 top-1/2 -translate-y-1/2">
                <svg className="h-5 w-5 text-yellow-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
            )}
          </div>
          <button
            onClick={() => setFolderPickerOpen(true)}
            className="rounded-lg border border-white/20 px-4 py-2.5 text-sm font-medium bg-white/10 hover:bg-white/15 transition-colors"
            style={{ color: "var(--color-text-secondary)" }}
          >
            浏览
          </button>
          <button
            onClick={() => validate(path)}
            disabled={!path.trim() || validating}
            className="rounded-lg px-5 py-2.5 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50 transition-all"
            style={{ background: "linear-gradient(135deg, var(--color-accent), #2563eb)" }}
          >
            校验
          </button>
        </div>

        {/* Error message */}
        {!validating && result && result.error && (
          <p className="mt-2 text-sm" style={{ color: "var(--color-danger)" }}>{result.error}</p>
        )}

        {/* CLI availability warning */}
        {!validating && cliWarning && (
          <p className="mt-2 text-sm" style={{ color: "var(--color-warning)" }}>
            {cliName === "codex"
              ? "未检测到 codex CLI，请先安装：npm i -g @openai/codex"
              : "未检测到 claude CLI，请先安装 Claude Code"}
          </p>
        )}
        {!validating && result?.checks.cliConfigError && (
          <p className="mt-2 text-sm" style={{ color: "var(--color-warning)" }}>
            prd.json 的 cli 字段非法：{result.checks.cliConfigError}
          </p>
        )}
        {!validating && result && allPathChecksPassed && !cliWarning && (
          <p className="mt-2 text-xs" style={{ color: "var(--color-text-secondary)" }}>
            Using CLI: {cliName}{cliIsDefault ? " (default)" : ""}
          </p>
        )}

        {/* CLI selector — visible whenever prd.json exists, even if current CLI blocked */}
        {!validating && !isRunning && result?.checks.hasPrdJson && (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <label htmlFor="cli-select" className="text-sm font-medium" style={{ color: "var(--color-text-secondary)" }}>
              CLI
            </label>
            <select
              id="cli-select"
              value={cliName}
              disabled={cliSwitching}
              onChange={async (e) => {
                const next = e.target.value as "claude" | "codex";
                if (next === cliName) return;
                setCliSwitching(true);
                try {
                  const res = await fetch("/api/ralph/set-cli", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ projectPath: path, cli: next }),
                  });
                  if (!res.ok) {
                    const data = (await res.json().catch(() => ({}))) as { error?: string };
                    alert(data.error ?? "切换 CLI 失败");
                  }
                } catch {
                  alert("网络错误，切换 CLI 失败");
                } finally {
                  setCliSwitching(false);
                  await validate(path);
                }
              }}
              className="rounded-lg border px-3 py-2 text-sm bg-white/5 border-white/10 text-white focus:outline-none transition-all duration-200 disabled:opacity-50"
              data-testid="cli-select"
            >
              <option value="claude">claude</option>
              <option value="codex">codex</option>
            </select>
            <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
              {cliName === "codex"
                ? "Codex: --yolo + --skip-git-repo-check"
                : "Claude: --dangerously-skip-permissions"}
            </span>
          </div>
        )}

        {!validating && noPrdJson && (
          <p className="mt-2 text-sm" style={{ color: "var(--color-warning)" }}>
            缺少 scripts/ralph/prd.json — 可通过「生成 PRD」按钮创建
          </p>
        )}

        {/* Git init prompt */}
        {canInitGit && (
          <div className="bg-yellow-500/10 border border-yellow-500/20 rounded-lg p-3 mt-2">
            <div className="flex items-center justify-between">
              <span className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
                该目录不是 Git 仓库，需要先初始化 Git。
              </span>
              <button
                className="rounded-lg px-4 py-1.5 text-sm font-medium text-white transition-all hover:brightness-110"
                style={{ background: "linear-gradient(135deg, var(--color-warning), #d97706)" }}
                onClick={async () => {
                  try {
                    const res = await fetch("/api/ralph/git-init", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ projectPath: path }),
                    });
                    const data = await res.json();
                    if (data.success) {
                      validate(path);
                    }
                  } catch {
                    // ignore
                  }
                }}
              >
                初始化 Git
              </button>
            </div>
          </div>
        )}

        {/* Ralph init prompt */}
        {canInitRalph && (
          <div className="bg-blue-500/10 border border-blue-500/20 rounded-lg p-3 mt-2">
            <div className="flex items-center justify-between">
              <span className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
                该项目是有效的 Git 仓库，但尚未安装 Ralph 运行环境。
              </span>
              <button
                className="rounded-lg px-4 py-1.5 text-sm font-medium text-white"
                style={{ background: "linear-gradient(135deg, var(--color-accent), #2563eb)" }}
                onClick={() => setInitModalOpen(true)}
              >
                初始化 Ralph
              </button>
            </div>
          </div>
        )}

        {/* Control Section */}
        {isFullyValid && (
          <div className="mt-6 space-y-4">
            {!isRunning && (
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-3">
                  <label htmlFor="max-iterations" className="text-sm font-medium" style={{ color: "var(--color-text-secondary)" }}>
                    迭代次数
                  </label>
                  <input
                    id="max-iterations"
                    type="number"
                    min={1}
                    max={100}
                    value={maxIterations}
                    onChange={(e) => setMaxIterations(Math.max(1, parseInt(e.target.value) || 1))}
                    className="w-20 rounded-lg border px-3 py-2 text-sm bg-white/5 border-white/10 text-white focus:outline-none transition-all duration-200"
                    onFocus={(e) => {
                      e.currentTarget.style.borderColor = "var(--color-accent)";
                      e.currentTarget.style.boxShadow = "0 0 0 3px rgba(59,130,246,0.15)";
                    }}
                    onBlur={(e) => {
                      e.currentTarget.style.borderColor = "rgba(255,255,255,0.1)";
                      e.currentTarget.style.boxShadow = "none";
                    }}
                  />
                </div>
              </div>
            )}

            <div className="flex items-center gap-4">
              {isRunning ? (
                <button
                  onClick={handleStop}
                  disabled={stopping}
                  className="rounded-lg px-6 py-2.5 text-sm font-medium text-white disabled:opacity-50 transition-all hover:brightness-110 active:scale-[0.97]"
                  style={{ background: "linear-gradient(135deg, #ef4444, #dc2626)" }}
                  data-testid="stop-button"
                >
                  {stopping ? "停止中..." : "停止 Ralph"}
                </button>
              ) : (
                <button
                  onClick={handleStart}
                  disabled={starting}
                  className="rounded-lg px-6 py-2.5 text-sm font-medium text-white disabled:opacity-50 transition-all hover:brightness-110 active:scale-[0.97]"
                  style={{ background: "linear-gradient(135deg, #10b981, #059669)" }}
                  data-testid="start-button"
                >
                  {starting ? "启动中..." : "启动 Ralph"}
                </button>
              )}

              <button
                onClick={() => setPrdFormOpen(true)}
                disabled={!claudeSessionId}
                className="rounded-lg px-6 py-2.5 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50 transition-all hover:brightness-110 active:scale-[0.97]"
                style={{ background: "linear-gradient(135deg, #8b5cf6, #7c3aed)" }}
                data-testid="prd-button"
              >
                生成 PRD
              </button>

              {prdReady && (
                <span className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium" style={{ backgroundColor: "rgba(16,185,129,0.15)", color: "var(--color-success)" }}>
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: "var(--color-success)" }} />
                  PRD 已就绪
                </span>
              )}

              {isRunning && (
                <span className="inline-flex items-center gap-2 text-sm" style={{ color: "var(--color-accent)" }}>
                  <span className="relative flex h-2.5 w-2.5">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-75" style={{ backgroundColor: "var(--color-accent)" }} />
                    <span className="relative inline-flex h-2.5 w-2.5 rounded-full" style={{ backgroundColor: "var(--color-accent)" }} />
                  </span>
                  执行中...
                </span>
              )}
            </div>

            {/* Task info */}
            {runningTask && (
              <div className="rounded-xl px-4 py-3 text-sm bg-white/5 backdrop-blur border border-white/10" data-testid="task-info-card">
                <p style={{ color: "var(--color-text-secondary)" }}>任务 ID: <span className="font-mono" style={{ color: "var(--color-text-primary)" }}>{runningTask.taskId}</span></p>
                <p style={{ color: "var(--color-text-secondary)" }}>启动时间: {new Date(runningTask.startTime).toLocaleString("zh-CN")}</p>
                {runningTask.status !== "running" && (
                  <p style={{ color: "var(--color-text-secondary)" }}>状态: <span style={{ color: runningTask.status === "completed" ? "var(--color-success)" : "var(--color-warning)" }}>
                    {runningTask.status === "completed" ? "已完成" : "已停止"}
                  </span></p>
                )}
              </div>
            )}
          </div>
        )}

        {/* Disabled start button when not validated */}
        {!isFullyValid && (
          <div className="mt-6">
            <button
              disabled
              className="rounded-lg px-6 py-2.5 text-sm font-medium text-white/50 cursor-not-allowed border border-white/10"
              style={{ background: "rgba(255,255,255,0.05)" }}
              data-testid="start-button-disabled"
            >
              启动 Ralph
            </button>
          </div>
        )}
      </div>

      {/* Main content area with progress panel + terminal/chat */}
      {(isFullyValid || selectedInstanceId !== null) ? (
        <div className="flex gap-6 animate-fade-in-up flex-1 min-h-0" style={{ animationDelay: "300ms" }}>
          {progressPath && (
            <ProgressPanel
              projectPath={progressPath}
              taskId={
                selectedInstance?.source === "dashboard"
                  ? selectedInstance.instanceId
                  : undefined
              }
            />
          )}
          <div className="flex min-h-0 flex-1 flex-col">
            {/* Tab switcher */}
            <div className="mb-2 flex gap-4" data-testid="tab-switcher">
              <button
                onClick={() => setActiveTab("terminal")}
                className="px-4 py-1.5 text-sm font-medium border-b-2 transition-all duration-200"
                style={{
                  borderBottomColor: activeTab === "terminal" ? "var(--color-accent)" : "transparent",
                  color: activeTab === "terminal" ? "var(--color-text-primary)" : "var(--color-text-muted)",
                }}
                onMouseEnter={(e) => {
                  if (activeTab !== "terminal") {
                    e.currentTarget.style.borderBottomColor = "var(--color-text-muted)";
                  }
                }}
                onMouseLeave={(e) => {
                  if (activeTab !== "terminal") {
                    e.currentTarget.style.borderBottomColor = "transparent";
                  }
                }}
                data-testid="tab-terminal"
              >
                终端输出
              </button>
              <button
                onClick={() => setActiveTab("chat")}
                className="px-4 py-1.5 text-sm font-medium border-b-2 transition-all duration-200"
                style={{
                  borderBottomColor: activeTab === "chat" ? "var(--color-accent)" : "transparent",
                  color: activeTab === "chat" ? "var(--color-text-primary)" : "var(--color-text-muted)",
                }}
                onMouseEnter={(e) => {
                  if (activeTab !== "chat") {
                    e.currentTarget.style.borderBottomColor = "var(--color-text-muted)";
                  }
                }}
                onMouseLeave={(e) => {
                  if (activeTab !== "chat") {
                    e.currentTarget.style.borderBottomColor = "transparent";
                  }
                }}
                data-testid="tab-chat"
              >
                Claude 对话
              </button>
              <button
                onClick={() => setActiveTab("files")}
                className="px-4 py-1.5 text-sm font-medium transition-colors"
                style={{
                  color: activeTab === "files" ? "var(--color-text-primary)" : "var(--color-text-muted)",
                  borderBottom: `2px solid ${activeTab === "files" ? "var(--color-accent)" : "transparent"}`,
                }}
                onMouseEnter={(e) => {
                  if (activeTab !== "files") {
                    e.currentTarget.style.borderBottomColor = "var(--color-text-muted)";
                  }
                }}
                onMouseLeave={(e) => {
                  if (activeTab !== "files") {
                    e.currentTarget.style.borderBottomColor = "transparent";
                  }
                }}
                data-testid="tab-files"
              >
                文件树
              </button>
            </div>
            <div className="flex-1 min-h-0 rounded-xl border border-white/10 shadow-inner shadow-black/20 overflow-hidden" data-testid="content-container">
            {/* Keep all tabs mounted, toggle visibility with display */}
            <div className={activeTab === "terminal" ? "h-full" : "hidden"}>
              {selectedInstance?.source === "external" ? (
                <div className="flex flex-1 items-center justify-center h-full bg-[#1e1e1e]">
                  <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>外部启动的 Ralph 实例，不支持查看终端输出</p>
                </div>
              ) : (
                <TerminalOutput taskId={terminalTaskId} />
              )}
            </div>
            <div className={activeTab === "chat" ? "h-full" : "hidden"}>
              <ChatPanel
                sessionId={claudeSessionId}
                projectPath={path}
                pendingMessage={pendingChatMessage}
                onPendingMessageConsumed={() => setPendingChatMessage(null)}
                onPrdSaved={() => setPrdReady(true)}
                onSessionChange={(newSessionId) => {
                  setClaudeSessionId(newSessionId);
                }}
              />
            </div>
            <div className={activeTab === "files" ? "h-full" : "hidden"}>
              <div className="flex h-full">
                <div className={viewingFile ? "w-64 shrink-0 border-r border-white/10 overflow-hidden" : "w-full"}>
                  <FileTree projectPath={path} onFileSelect={(f) => setViewingFile(f)} />
                </div>
                {viewingFile && (
                  <div className="flex-1 min-w-0">
                    <FileViewer filePath={viewingFile} onClose={() => setViewingFile(null)} />
                  </div>
                )}
              </div>
            </div>
            </div>
          </div>
        </div>
      ) : (
        !isFullyValid && selectedInstanceId === null && instances.length > 0 && (
          <div className="flex items-center justify-center py-16">
            <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>请从上方列表选择一个实例，或启动新任务</p>
          </div>
        )
      )}
      <FolderPicker
        open={folderPickerOpen}
        onClose={() => setFolderPickerOpen(false)}
        onSelect={(selectedPath) => {
          setPath(selectedPath);
          validate(selectedPath);
        }}
        initialPath={path || "/Users"}
      />
      <PrdForm
        open={prdFormOpen}
        onClose={() => setPrdFormOpen(false)}
        onGenerate={handlePrdGenerate}
        defaultProjectName={path ? path.split("/").filter(Boolean).pop() || "" : ""}
      />

      {/* Init Success Toast */}
      {initSuccess && (
        <div
          className="fixed top-20 right-8 z-50 rounded-lg px-4 py-2 text-sm font-medium text-white shadow-lg"
          style={{ background: "var(--color-success)" }}
        >
          ✓ Ralph 初始化完成
        </div>
      )}

      {/* Ralph Init Confirmation Modal */}
      {initModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="mx-4 w-full max-w-md rounded-2xl p-6 shadow-2xl bg-slate-900/90 backdrop-blur-xl border border-white/10">
            <h3 className="text-lg font-semibold" style={{ color: "var(--color-text-primary)" }}>初始化 Ralph</h3>
            <p className="text-sm mb-1" style={{ color: "var(--color-text-secondary)" }}>
              该项目尚未安装 Ralph 运行环境，是否立即初始化？
            </p>
            <p className="text-xs mb-4" style={{ color: "var(--color-text-muted)" }}>
              将安装 ralph.sh、CLAUDE.md、prd.json.example 到 scripts/ralph/ 目录
            </p>
            {initError !== null && (
              <p className="text-sm text-red-400 mb-3">{initError}</p>
            )}
            <div className="flex justify-end gap-3">
              <button
                onClick={() => { setInitModalOpen(false); setInitError(null); }}
                className="rounded-lg border px-4 py-2 text-sm font-medium bg-white/10 border-white/20 hover:bg-white/15 transition-colors"
                style={{ color: "var(--color-text-secondary)" }}
              >
                取消
              </button>
              <button
                onClick={async () => {
                  setInitializing(true);
                  setInitError(null);
                  try {
                    const res = await fetch("/api/ralph/init", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ projectPath: path }),
                    });
                    const data: RalphInitResponse = await res.json();
                    if (data.success) {
                      setInitModalOpen(false);
                      setInitSuccess(true);
                      validate(path);
                      setTimeout(() => setInitSuccess(false), 3000);
                    } else {
                      setInitError(data.error || "初始化失败");
                    }
                  } catch {
                    setInitError("网络错误，请重试");
                  } finally {
                    setInitializing(false);
                  }
                }}
                disabled={initializing}
                className="rounded-lg px-4 py-2 text-sm font-medium text-white disabled:opacity-50 transition-all hover:brightness-110"
                style={{ background: "linear-gradient(135deg, var(--color-accent), #2563eb)" }}
              >
                {initializing ? "初始化中..." : "初始化"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Archive Confirmation Modal */}
      {archiveModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" data-testid="archive-modal-overlay">
          <div className="mx-4 w-full max-w-md rounded-2xl p-6 shadow-2xl bg-slate-900/90 backdrop-blur-xl border border-white/10">
            {archiveModal.type === "needsArchive" ? (
              <>
                <h3 className="text-lg font-semibold mb-2" style={{ color: "var(--color-text-primary)" }}>归档确认</h3>
                <p className="text-sm mb-4" style={{ color: "var(--color-text-secondary)" }}>
                  检测到上次运行（分支: <span className="font-mono" style={{ color: "var(--color-text-primary)" }}>{archiveModal.lastBranch}</span>）的进度记录，
                  当前分支为 <span className="font-mono" style={{ color: "var(--color-text-primary)" }}>{archiveModal.currentBranch}</span>。
                  是否归档后再启动？
                </p>
                <div className="flex justify-end gap-3">
                  <button
                    onClick={handleArchiveCancel}
                    className="rounded-lg border px-4 py-2 text-sm font-medium bg-white/10 border-white/20 hover:bg-white/15 transition-colors"
                    style={{ color: "var(--color-text-secondary)" }}
                  >
                    取消
                  </button>
                  <button
                    onClick={handleDirectStart}
                    className="rounded-lg border px-4 py-2 text-sm font-medium bg-white/10 border-white/20 hover:bg-white/15 transition-colors"
                    style={{ color: "var(--color-text-secondary)" }}
                  >
                    直接启动
                  </button>
                  <button
                    onClick={handleArchiveAndStart}
                    disabled={archiving}
                    className="rounded-lg px-4 py-2 text-sm font-medium text-white disabled:opacity-50 transition-all hover:brightness-110"
                    style={{ background: "linear-gradient(135deg, var(--color-accent), #2563eb)" }}
                  >
                    {archiving ? "归档中..." : "归档并启动"}
                  </button>
                </div>
              </>
            ) : (
              <>
                <h3 className="text-lg font-semibold mb-2" style={{ color: "var(--color-text-primary)" }}>继续运行</h3>
                <p className="text-sm mb-4" style={{ color: "var(--color-text-secondary)" }}>
                  将继续上次的运行进度（分支: <span className="font-mono" style={{ color: "var(--color-text-primary)" }}>{archiveModal.currentBranch}</span>）。
                </p>
                <div className="flex justify-end gap-3">
                  <button
                    onClick={handleArchiveCancel}
                    className="rounded-lg border px-4 py-2 text-sm font-medium bg-white/10 border-white/20 hover:bg-white/15 transition-colors"
                    style={{ color: "var(--color-text-secondary)" }}
                  >
                    取消
                  </button>
                  <button
                    onClick={handleDirectStart}
                    className="rounded-lg px-4 py-2 text-sm font-medium text-white transition-all hover:brightness-110"
                    style={{ background: "linear-gradient(135deg, #10b981, #059669)" }}
                  >
                    继续启动
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
      </div>
    </main>
  );
}
