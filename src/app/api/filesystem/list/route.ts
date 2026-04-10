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
    const dirs = entries
      .filter((entry) => {
        if (!entry.isDirectory()) return false;
        if (!showHidden && entry.name.startsWith(".")) return false;
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    const items: DirectoryItem[] = await Promise.all(
      dirs.map(async (entry) => {
        const fullPath = join(dirPath, entry.name);
        const [hasGit, hasRalph] = await Promise.all([
          access(join(fullPath, ".git")).then(() => true, () => false),
          access(join(fullPath, "scripts", "ralph")).then(() => true, () => false),
        ]);
        return {
          name: entry.name,
          type: "directory" as const,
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
