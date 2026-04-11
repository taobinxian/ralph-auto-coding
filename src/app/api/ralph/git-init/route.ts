import { NextRequest, NextResponse } from "next/server";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const BLOCKED_PREFIXES = ["/etc", "/var", "/sys", "/proc", "/dev", "/private"];

export async function POST(request: NextRequest) {
  let body: { projectPath?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const { projectPath } = body;
  if (!projectPath || typeof projectPath !== "string") {
    return NextResponse.json({ success: false, error: "Missing projectPath" }, { status: 400 });
  }
  if (!projectPath.startsWith("/")) {
    return NextResponse.json({ success: false, error: "路径必须为绝对路径" }, { status: 400 });
  }
  if (projectPath.includes("..")) {
    return NextResponse.json({ success: false, error: "路径不安全" }, { status: 400 });
  }
  if (BLOCKED_PREFIXES.some((p) => projectPath.startsWith(p))) {
    return NextResponse.json({ success: false, error: "路径不安全" }, { status: 400 });
  }

  // Check path exists and is directory
  try {
    const s = await stat(projectPath);
    if (!s.isDirectory()) {
      return NextResponse.json({ success: false, error: "路径不是目录" }, { status: 400 });
    }
  } catch {
    return NextResponse.json({ success: false, error: "路径不存在" }, { status: 400 });
  }

  // Check if already a git repo
  try {
    await stat(join(projectPath, ".git"));
    return NextResponse.json({ success: true, message: "已经是 Git 仓库" });
  } catch {
    // Not a git repo, proceed with init
  }

  try {
    await execFileAsync("git", ["init"], { cwd: projectPath, timeout: 10000 });
    return NextResponse.json({ success: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "git init 执行失败";
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
