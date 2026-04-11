import { NextRequest, NextResponse } from "next/server";
import { stat } from "node:fs/promises";
import { resolve, join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { RalphInitResponse } from "@/types";

const execFileAsync = promisify(execFile);

const BLOCKED_PREFIXES = ["/etc", "/var", "/sys", "/proc", "/dev", "/private"];

export async function POST(request: NextRequest): Promise<NextResponse<RalphInitResponse>> {
  let body: { projectPath?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: "Invalid JSON body" },
      { status: 400 }
    );
  }

  const { projectPath } = body;

  if (!projectPath || typeof projectPath !== "string") {
    return NextResponse.json(
      { success: false, error: "Invalid JSON body" },
      { status: 400 }
    );
  }

  // Security: must be absolute path
  if (!projectPath.startsWith("/")) {
    return NextResponse.json(
      { success: false, error: "路径不安全" },
      { status: 400 }
    );
  }

  // Security: no path traversal
  if (projectPath.includes("..")) {
    return NextResponse.json(
      { success: false, error: "路径不安全" },
      { status: 400 }
    );
  }

  // Security: block system directories
  if (BLOCKED_PREFIXES.some((prefix) => projectPath.startsWith(prefix))) {
    return NextResponse.json(
      { success: false, error: "路径不安全" },
      { status: 400 }
    );
  }

  // Validate path exists and is a directory
  try {
    const s = await stat(projectPath);
    if (!s.isDirectory()) {
      return NextResponse.json(
        { success: false, error: "路径不存在或不是目录" },
        { status: 400 }
      );
    }
  } catch {
    return NextResponse.json(
      { success: false, error: "路径不存在或不是目录" },
      { status: 400 }
    );
  }

  // Validate is git repo
  try {
    await stat(join(projectPath, ".git"));
  } catch {
    return NextResponse.json(
      { success: false, error: "非 Git 仓库，请先执行 git init" },
      { status: 400 }
    );
  }

  // Locate setup-ralph.sh
  const setupScriptPath = resolve(process.cwd(), "scripts/setup-ralph.sh");
  try {
    await stat(setupScriptPath);
  } catch {
    return NextResponse.json(
      { success: false, error: "Dashboard 的 setup-ralph.sh 不存在" },
      { status: 500 }
    );
  }

  // Execute setup-ralph.sh
  try {
    await execFileAsync("bash", [setupScriptPath, "--no-skills"], {
      cwd: projectPath,
      timeout: 30000,
    });
    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    const error =
      (err as { stderr?: string })?.stderr?.trim() || "初始化脚本执行失败";
    return NextResponse.json(
      { success: false, error },
      { status: 500 }
    );
  }
}
