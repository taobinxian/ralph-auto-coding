import { NextRequest, NextResponse } from "next/server";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const VALID_CLI_VALUES = ["claude", "codex"] as const;
const BLOCKED_PREFIXES = ["/etc", "/var", "/sys", "/private"];

interface SetCliRequest {
  projectPath: string;
  cli: string;
}

interface SetCliResponse {
  success: boolean;
  error?: string;
}

export async function POST(
  request: NextRequest,
): Promise<NextResponse<SetCliResponse>> {
  let body: SetCliRequest;
  try {
    body = (await request.json()) as SetCliRequest;
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const { projectPath, cli } = body;

  if (!projectPath || typeof projectPath !== "string") {
    return NextResponse.json(
      { success: false, error: "Missing or invalid 'projectPath' field" },
      { status: 400 },
    );
  }
  if (!projectPath.startsWith("/") || projectPath.includes("..")) {
    return NextResponse.json(
      { success: false, error: "projectPath must be a safe absolute path" },
      { status: 400 },
    );
  }
  if (BLOCKED_PREFIXES.some((prefix) => projectPath.startsWith(prefix))) {
    return NextResponse.json(
      { success: false, error: "Access to system directories is not allowed" },
      { status: 403 },
    );
  }
  if (typeof cli !== "string" || !(VALID_CLI_VALUES as readonly string[]).includes(cli)) {
    return NextResponse.json(
      {
        success: false,
        error: `Invalid cli value. Expected one of: ${VALID_CLI_VALUES.join(", ")}`,
      },
      { status: 400 },
    );
  }

  const prdPath = path.join(projectPath, "scripts", "ralph", "prd.json");
  let prd: Record<string, unknown>;
  try {
    const content = await readFile(prdPath, "utf-8");
    prd = JSON.parse(content) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      {
        success: false,
        error: "prd.json not found — generate it first before setting the CLI",
      },
      { status: 404 },
    );
  }

  prd.cli = cli;

  try {
    await mkdir(path.dirname(prdPath), { recursive: true });
    await writeFile(prdPath, JSON.stringify(prd, null, 2) + "\n", "utf-8");
    return NextResponse.json({ success: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown write error";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
