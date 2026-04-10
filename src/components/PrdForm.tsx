"use client";

import { useState } from "react";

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

  if (!open) return null;

  const handleGenerate = () => {
    if (!projectName.trim() || !description.trim()) return;
    onGenerate(projectName.trim(), description.trim());
    setDescription("");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <div className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl">
        <h2 className="mb-4 text-lg font-semibold text-gray-900">
          生成 PRD
        </h2>

        <div className="space-y-4">
          <div>
            <label
              htmlFor="prd-project-name"
              className="mb-1 block text-sm font-medium text-gray-700"
            >
              项目名称
            </label>
            <input
              id="prd-project-name"
              type="text"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <div>
            <label
              htmlFor="prd-description"
              className="mb-1 block text-sm font-medium text-gray-700"
            >
              功能描述
            </label>
            <textarea
              id="prd-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={4}
              placeholder="描述你想要的功能，例如：添加用户通知系统，支持站内通知和邮件通知"
              className="w-full resize-none rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 placeholder-gray-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
        </div>

        <div className="mt-6 flex justify-end gap-3">
          <button
            onClick={onClose}
            className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            取消
          </button>
          <button
            onClick={handleGenerate}
            disabled={!projectName.trim() || !description.trim()}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            生成
          </button>
        </div>
      </div>
    </div>
  );
}
