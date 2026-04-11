import { NextRequest, NextResponse } from "next/server";
import { readdir, stat, access } from "node:fs/promises";
import { join } from "node:path";
import type { DirectoryItem, DirectoryListResponse } from "@/types";

const BLOCKED_PREFIXES = ["/etc", "/var", "/sys", "/private", "/proc", "/dev"];

function isPathSafe(path: string): boolean {
  if (!path.startsWith("/")) return false;
  if (path.includes("..")) return false;
  for (const prefix of BLOCKED_PREFIXES) {
    if (path === prefix || path.startsWith(prefix + "/")) return false;
  }
  return true;
}

export async function GET(request: NextRequest): Promise<NextResponse<DirectoryListResponse>> {
  const searchParams = request.nextUrl.searchParams;
  const dirPath = searchParams.get("path") || "/Users";
  const showHidden = searchParams.get("showHidden") === "true";
  const includeFiles = searchParams.get("includeFiles") === "true";

  if (!isPathSafe(dirPath)) {
    return NextResponse.json(
      { path: dirPath, items: [], error: "路径不安全：必须为绝对路径、不含 ..、不允许访问系统目录" },
      { status: 400 }
    );
  }

  try {
    const dirStat = await stat(dirPath);
    if (!dirStat.isDirectory()) {
      return NextResponse.json(
        { path: dirPath, items: [], error: "路径不是目录" },
        { status: 400 }
      );
    }
  } catch {
    return NextResponse.json(
      { path: dirPath, items: [], error: "路径不存在或无权限" },
      { status: 404 }
    );
  }

  try {
    const entries = await readdir(dirPath, { withFileTypes: true });
    const filtered = entries
      .filter((entry) => {
        if (!showHidden && entry.name.startsWith(".")) return false;
        if (!includeFiles && !entry.isDirectory()) return false;
        return true;
      })
      .sort((a, b) => {
        // Directories first, then files
        if (a.isDirectory() && !b.isDirectory()) return -1;
        if (!a.isDirectory() && b.isDirectory()) return 1;
        return a.name.localeCompare(b.name);
      });

    const items: DirectoryItem[] = await Promise.all(
      filtered.map(async (entry) => {
        const fullPath = join(dirPath, entry.name);
        const isDir = entry.isDirectory();
        let hasGit = false;
        let hasRalph = false;
        if (isDir) {
          [hasGit, hasRalph] = await Promise.all([
            access(join(fullPath, ".git")).then(() => true, () => false),
            access(join(fullPath, "scripts", "ralph")).then(() => true, () => false),
          ]);
        }
        return {
          name: entry.name,
          type: isDir ? "directory" as const : "file" as const,
          path: fullPath,
          ...(hasGit && { hasGit }),
          ...(hasRalph && { hasRalph }),
        };
      })
    );

    return NextResponse.json({ path: dirPath, items });
  } catch {
    return NextResponse.json(
      { path: dirPath, items: [], error: "无法读取目录内容" },
      { status: 500 }
    );
  }
}
