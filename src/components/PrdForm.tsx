"use client";

import { useState, useEffect } from "react";

interface PrdFormProps {
  open: boolean;
  onClose: () => void;
  onGenerate: (projectName: string, description: string) => void;
  defaultProjectName: string;
}

export default function PrdForm({
  open,
  onClose,
  onGenerate,
  defaultProjectName,
}: PrdFormProps) {
  const [projectName, setProjectName] = useState(defaultProjectName);
  const [description, setDescription] = useState("");

  // Sync projectName when defaultProjectName changes (e.g. user switches project path)
  useEffect(() => {
    setProjectName(defaultProjectName);
  }, [defaultProjectName]);

  if (!open) return null;

  const handleGenerate = () => {
    if (!projectName.trim() || !description.trim()) return;
    onGenerate(projectName.trim(), description.trim());
    setDescription("");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" data-testid="prd-form-overlay">
      <div className="w-full max-w-lg rounded-2xl p-6 shadow-2xl bg-slate-900/90 backdrop-blur-xl border border-white/10">
        <h2 className="mb-4 text-lg font-semibold" style={{ color: "var(--color-text-primary)" }}>
          生成 PRD
        </h2>

        <div className="space-y-4">
          <div>
            <label
              htmlFor="prd-project-name"
              className="mb-1 block text-sm font-medium"
              style={{ color: "var(--color-text-secondary)" }}
            >
              项目名称
            </label>
            <input
              id="prd-project-name"
              type="text"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              className="w-full rounded-lg border px-3 py-2 text-sm bg-white/5 border-white/10 text-white focus:outline-none transition-all duration-200"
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

          <div>
            <label
              htmlFor="prd-description"
              className="mb-1 block text-sm font-medium"
              style={{ color: "var(--color-text-secondary)" }}
            >
              功能描述
            </label>
            <textarea
              id="prd-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={4}
              placeholder="描述你想要的功能，例如：添加用户通知系统，支持站内通知和邮件通知"
              className="w-full resize-none rounded-lg border px-3 py-2 text-sm bg-white/5 border-white/10 text-white placeholder-white/30 focus:outline-none transition-all duration-200"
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

        <div className="mt-6 flex justify-end gap-3">
          <button
            onClick={onClose}
            className="rounded-lg border px-4 py-2 text-sm font-medium bg-white/10 border-white/20 hover:bg-white/15 transition-colors"
            style={{ color: "var(--color-text-secondary)" }}
          >
            取消
          </button>
          <button
            onClick={handleGenerate}
            disabled={!projectName.trim() || !description.trim()}
            className="rounded-lg px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50 transition-all hover:brightness-110"
            style={{ background: "linear-gradient(135deg, #8b5cf6, #7c3aed)" }}
          >
            生成
          </button>
        </div>
      </div>
    </div>
  );
}
