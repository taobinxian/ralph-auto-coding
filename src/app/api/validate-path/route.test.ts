import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { POST } from "./route";

interface ValidationBody {
  valid: boolean;
  checks: {
    exists: boolean;
    isDirectory: boolean;
    isGitRepo: boolean;
    hasRalphSh: boolean;
    hasPrdJson: boolean;
    cliName: string;
    cliAvailable: boolean;
    cliExplicit: boolean;
    cliConfigError?: string;
  };
  error?: string;
}

let dirs: string[] = [];

async function createRepo(opts: {
  prdCli?: string | null | "missing";
}): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "validate-path-test-"));
  dirs.push(dir);
  await mkdir(path.join(dir, ".git"), { recursive: true });
  const ralphDir = path.join(dir, "scripts", "ralph");
  await mkdir(ralphDir, { recursive: true });
  await writeFile(path.join(ralphDir, "ralph.sh"), "#!/bin/bash\n");
  if (opts.prdCli !== "missing") {
    const body: Record<string, unknown> = { project: "t" };
    if (opts.prdCli !== null && opts.prdCli !== undefined) body.cli = opts.prdCli;
    await writeFile(path.join(ralphDir, "prd.json"), JSON.stringify(body));
  }
  return dir;
}

async function invoke(body: unknown): Promise<{ status: number; json: ValidationBody }> {
  const req = new NextRequest("http://localhost/api/validate-path", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
  const res = await POST(req);
  const json = (await res.json()) as ValidationBody;
  return { status: res.status, json };
}

beforeEach(() => {
  dirs = [];
  delete process.env.RALPH_DISABLE_CODEX;
});
afterEach(async () => {
  delete process.env.RALPH_DISABLE_CODEX;
  for (const d of dirs) await rm(d, { recursive: true, force: true }).catch(() => {});
});

describe("POST /api/validate-path", () => {
  test("rejects non-absolute path", async () => {
    const { status, json } = await invoke({ path: "relative/path" });
    assert.equal(status, 400);
    assert.equal(json.valid, false);
    assert.ok(json.error);
  });

  test("rejects path containing ..", async () => {
    const { status } = await invoke({ path: "/tmp/../etc/passwd" });
    assert.equal(status, 400);
  });

  test("path does not exist → exists=false", async () => {
    const { json } = await invoke({ path: "/nonexistent/path/never/created/12345" });
    assert.equal(json.valid, false);
    assert.equal(json.checks.exists, false);
  });

  test("repo without prd.json defaults to cliName='claude' (not explicit)", async () => {
    const dir = await createRepo({ prdCli: "missing" });
    const { json } = await invoke({ path: dir });
    assert.equal(json.checks.exists, true);
    assert.equal(json.checks.isGitRepo, true);
    assert.equal(json.checks.hasRalphSh, true);
    assert.equal(json.checks.hasPrdJson, false);
    assert.equal(json.checks.cliName, "claude");
    assert.equal(json.checks.cliExplicit, false);
  });

  test("prd.json with cli=codex → cliName='codex' and cliExplicit=true", async () => {
    const dir = await createRepo({ prdCli: "codex" });
    const { json } = await invoke({ path: dir });
    assert.equal(json.checks.cliName, "codex");
    assert.equal(json.checks.cliExplicit, true);
  });

  test("prd.json with cli=gemini → cliConfigError set and cliName falls back to claude", async () => {
    const dir = await createRepo({ prdCli: "gemini" });
    const { json } = await invoke({ path: dir });
    assert.ok(json.checks.cliConfigError);
    assert.ok(json.checks.cliConfigError!.includes("gemini"));
    assert.equal(json.checks.cliName, "claude");
    assert.equal(json.valid, false);
  });

  test("RALPH_DISABLE_CODEX=1 with cli=codex → cliConfigError, valid=false", async () => {
    process.env.RALPH_DISABLE_CODEX = "1";
    const dir = await createRepo({ prdCli: "codex" });
    const { json } = await invoke({ path: dir });
    assert.equal(json.checks.cliName, "codex");
    assert.ok(json.checks.cliConfigError);
    assert.ok(
      json.checks.cliConfigError!.includes("RALPH_DISABLE_CODEX"),
      `expected RALPH_DISABLE_CODEX in error, got: ${json.checks.cliConfigError}`,
    );
    assert.equal(json.valid, false);
  });

  test("RALPH_DISABLE_CODEX=1 with cli=claude does NOT set cliConfigError", async () => {
    process.env.RALPH_DISABLE_CODEX = "1";
    const dir = await createRepo({ prdCli: "claude" });
    const { json } = await invoke({ path: dir });
    assert.equal(json.checks.cliConfigError, undefined);
  });

  test("error field surfaces install hint when selected CLI is unavailable", async () => {
    // Force an unlikely-to-exist CLI value via env manipulation is brittle;
    // instead rely on the fact that "codex" availability depends on environment.
    // If codex happens to not be installed, error should reflect it.
    const dir = await createRepo({ prdCli: "codex" });
    const { json } = await invoke({ path: dir });
    // If codex is not installed, we expect either cliAvailable=false + an error containing "codex"
    // If codex is installed, cliAvailable=true and valid is driven by other checks.
    if (!json.checks.cliAvailable) {
      assert.ok(json.error && json.error.toLowerCase().includes("codex"));
    }
  });
});
