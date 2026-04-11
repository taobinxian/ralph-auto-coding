import { NextRequest, NextResponse } from "next/server";
import { readFile, stat } from "node:fs/promises";

const BLOCKED_PREFIXES = ["/etc", "/var", "/sys", "/private", "/proc", "/dev"];
const MAX_FILE_SIZE = 1024 * 1024; // 1MB

export async function GET(request: NextRequest) {
  const filePath = request.nextUrl.searchParams.get("path");
  if (!filePath) {
    return NextResponse.json({ error: "缺少 path 参数" }, { status: 400 });
  }
  if (!filePath.startsWith("/") || filePath.includes("..")) {
    return NextResponse.json({ error: "路径不安全" }, { status: 400 });
  }
  if (BLOCKED_PREFIXES.some((p) => filePath.startsWith(p))) {
    return NextResponse.json({ error: "路径不安全" }, { status: 400 });
  }

  try {
    const s = await stat(filePath);
    if (!s.isFile()) {
      return NextResponse.json({ error: "不是文件" }, { status: 400 });
    }
    if (s.size > MAX_FILE_SIZE) {
      return NextResponse.json({ error: `文件过大 (${(s.size / 1024).toFixed(0)}KB，最大 1MB)` }, { status: 400 });
    }

    const content = await readFile(filePath, "utf-8");
    const ext = filePath.split(".").pop()?.toLowerCase() ?? "";
    return NextResponse.json({ path: filePath, content, size: s.size, extension: ext });
  } catch {
    return NextResponse.json({ error: "无法读取文件" }, { status: 500 });
  }
}
