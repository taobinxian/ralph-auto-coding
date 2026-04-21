import { readFile } from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { ProviderName } from "@/lib/cli-providers/types";

const execFileAsync = promisify(execFile);
const VALID_PROVIDERS: readonly ProviderName[] = ["claude", "codex"];

export interface CliDetection {
  cliName: ProviderName;
  cliAvailable: boolean;
  /** True if prd.json exists and explicitly set `cli`. False means we defaulted. */
  explicit: boolean;
  /** Error string if prd.json's `cli` field is an illegal value. */
  invalidCli?: string;
}

/**
 * Read prd.json's `cli` field from projectPath. If prd.json doesn't exist,
 * or `cli` is absent, returns 'claude' with explicit=false. If `cli` is set
 * to an illegal value, returns 'claude' (fallback) with invalidCli set so the
 * caller can surface the error to the user.
 */
export async function readPrdCli(projectPath: string): Promise<{
  cliName: ProviderName;
  explicit: boolean;
  invalidCli?: string;
}> {
  const prdPath = path.join(projectPath, "scripts", "ralph", "prd.json");
  let rawCli: unknown;
  try {
    const content = await readFile(prdPath, "utf-8");
    rawCli = (JSON.parse(content) as { cli?: unknown }).cli;
  } catch {
    return { cliName: "claude", explicit: false };
  }
  if (rawCli === undefined || rawCli === null) {
    return { cliName: "claude", explicit: false };
  }
  if (typeof rawCli === "string" && (VALID_PROVIDERS as readonly string[]).includes(rawCli)) {
    return { cliName: rawCli as ProviderName, explicit: true };
  }
  return {
    cliName: "claude",
    explicit: false,
    invalidCli: `Invalid cli value ${JSON.stringify(rawCli)} — expected one of: ${VALID_PROVIDERS.join(", ")}`,
  };
}

export async function whichCli(name: ProviderName): Promise<boolean> {
  try {
    await execFileAsync("which", [name]);
    return true;
  } catch {
    return false;
  }
}

/** Whether RALPH_DISABLE_CODEX is set to force claude on codex-configured projects. */
export function isCodexDisabled(): boolean {
  const v = process.env.RALPH_DISABLE_CODEX;
  return v === "1" || v === "true";
}

/** Human-readable install hint for the given CLI. */
export function installHint(name: ProviderName): string {
  switch (name) {
    case "claude":
      return "claude CLI not found in PATH. Install from https://claude.com/claude-code.";
    case "codex":
      return "codex CLI not found in PATH. Install with: npm i -g @openai/codex";
  }
}
