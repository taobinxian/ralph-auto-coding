import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { readPrdCli, installHint } from "./cli-detect";

let dirs: string[] = [];

async function newDir(): Promise<string> {
  const d = await mkdtemp(path.join(tmpdir(), "cli-detect-test-"));
  dirs.push(d);
  return d;
}

async function writePrd(projectPath: string, body: Record<string, unknown>): Promise<void> {
  const scriptsDir = path.join(projectPath, "scripts", "ralph");
  await mkdir(scriptsDir, { recursive: true });
  await writeFile(path.join(scriptsDir, "prd.json"), JSON.stringify(body));
}

beforeEach(() => {
  dirs = [];
});
afterEach(async () => {
  for (const d of dirs) {
    await rm(d, { recursive: true, force: true }).catch(() => {});
  }
});

describe("readPrdCli", () => {
  test("no prd.json → claude default (not explicit)", async () => {
    const dir = await newDir();
    const r = await readPrdCli(dir);
    assert.equal(r.cliName, "claude");
    assert.equal(r.explicit, false);
    assert.equal(r.invalidCli, undefined);
  });

  test("prd.json without cli field → claude default (not explicit)", async () => {
    const dir = await newDir();
    await writePrd(dir, { project: "test" });
    const r = await readPrdCli(dir);
    assert.equal(r.cliName, "claude");
    assert.equal(r.explicit, false);
  });

  test("prd.json with cli=claude → explicit=true", async () => {
    const dir = await newDir();
    await writePrd(dir, { cli: "claude" });
    const r = await readPrdCli(dir);
    assert.equal(r.cliName, "claude");
    assert.equal(r.explicit, true);
  });

  test("prd.json with cli=codex → explicit=true", async () => {
    const dir = await newDir();
    await writePrd(dir, { cli: "codex" });
    const r = await readPrdCli(dir);
    assert.equal(r.cliName, "codex");
    assert.equal(r.explicit, true);
  });

  test("invalid cli value → fallback to claude with invalidCli set", async () => {
    const dir = await newDir();
    await writePrd(dir, { cli: "gemini" });
    const r = await readPrdCli(dir);
    assert.equal(r.cliName, "claude");
    assert.equal(r.explicit, false);
    assert.ok(r.invalidCli);
    assert.ok(r.invalidCli!.includes("gemini"));
  });

  test("malformed prd.json → claude default", async () => {
    const dir = await newDir();
    const scriptsDir = path.join(dir, "scripts", "ralph");
    await mkdir(scriptsDir, { recursive: true });
    await writeFile(path.join(scriptsDir, "prd.json"), "not json");
    const r = await readPrdCli(dir);
    assert.equal(r.cliName, "claude");
    assert.equal(r.explicit, false);
  });

  test("cli=null treated as absent", async () => {
    const dir = await newDir();
    await writePrd(dir, { cli: null });
    const r = await readPrdCli(dir);
    assert.equal(r.cliName, "claude");
    assert.equal(r.explicit, false);
    assert.equal(r.invalidCli, undefined);
  });
});

describe("installHint", () => {
  test("claude hint mentions claude code", () => {
    assert.ok(installHint("claude").toLowerCase().includes("claude"));
  });
  test("codex hint suggests npm i -g @openai/codex", () => {
    assert.ok(installHint("codex").includes("@openai/codex"));
  });
});
