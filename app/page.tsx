"use client";

import { useState, useEffect, useRef, useCallback } from "react";

interface ValidationChecks {
  exists: boolean;
  isDirectory: boolean;
  isGitRepo: boolean;
  hasRalphSh: boolean;
  hasPrdJson: boolean;
  claudeAvailable: boolean;
}

interface ValidationResponse {
  valid: boolean;
  checks: ValidationChecks;
  error?: string;
}

export default function Home() {
  const [path, setPath] = useState("");
  const [validating, setValidating] = useState(false);
  const [result, setResult] = useState<ValidationResponse | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
          claudeAvailable: false,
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

  const allPathChecksPassed = result !== null && !result.error && result.checks.exists &&
    result.checks.isDirectory && result.checks.isGitRepo &&
    result.checks.hasRalphSh && result.checks.hasPrdJson;

  const isFullyValid = result?.valid === true;
  const claudeWarning = allPathChecksPassed && !result?.checks.claudeAvailable;

  return (
    <main className="min-h-screen bg-gray-50 p-8">
      <h1 className="text-3xl font-bold text-gray-900 mb-8">Ralph Dashboard</h1>

      {/* Path Input Section */}
      <div className="max-w-2xl">
        <label htmlFor="project-path" className="block text-sm font-medium text-gray-700 mb-2">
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
              className="w-full rounded-lg border border-gray-300 px-4 py-2.5 pr-10 text-sm text-gray-900 placeholder-gray-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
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
            {!validating && allPathChecksPassed && claudeWarning && (
              <div className="absolute right-3 top-1/2 -translate-y-1/2">
                <svg className="h-5 w-5 text-yellow-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
            )}
          </div>
          <button
            onClick={() => validate(path)}
            disabled={!path.trim() || validating}
            className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            校验
          </button>
        </div>

        {/* Error message */}
        {!validating && result && result.error && (
          <p className="mt-2 text-sm text-red-600">{result.error}</p>
        )}

        {/* Claude CLI warning */}
        {!validating && claudeWarning && (
          <p className="mt-2 text-sm text-yellow-600">
            未检测到 claude CLI，请先安装 Claude Code
          </p>
        )}

        {/* Start Ralph button */}
        <div className="mt-6">
          <button
            disabled={!isFullyValid}
            className={`rounded-lg px-6 py-2.5 text-sm font-medium text-white ${
              isFullyValid
                ? "bg-green-600 hover:bg-green-700 cursor-pointer"
                : "bg-gray-400 cursor-not-allowed"
            }`}
          >
            启动 Ralph
          </button>
        </div>
      </div>
    </main>
  );
}
