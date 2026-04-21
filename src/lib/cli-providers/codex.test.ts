import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { CodexProvider } from "./codex";
import type { RalphEvent } from "./types";

const OPTS = { cwd: "/tmp/proj", skipPermissions: true };
const OPTS_NO_SKIP = { cwd: "/tmp/proj", skipPermissions: false };

function p() {
  return new CodexProvider();
}

describe("CodexProvider.buildArgs", () => {
  test("baseline args without skipPermissions", () => {
    const args = p().buildArgs("task", OPTS_NO_SKIP);
    // Must contain exec, --json, --skip-git-repo-check, and the prompt as the tail positional
    assert.ok(args.includes("exec"));
    assert.ok(args.includes("--json"));
    assert.ok(args.includes("--skip-git-repo-check"));
    assert.ok(!args.includes("--dangerously-bypass-approvals-and-sandbox"));
    assert.equal(args[args.length - 1], "task");
  });

  test("inserts --dangerously-bypass-approvals-and-sandbox when skipPermissions=true", () => {
    const args = p().buildArgs("task", OPTS);
    assert.ok(args.includes("--dangerously-bypass-approvals-and-sandbox"));
    assert.equal(args[args.length - 1], "task");
  });
});

describe("CodexProvider.buildSpawnOptions", () => {
  test("returns cwd + detached + piped stdio", () => {
    const opts = p().buildSpawnOptions(OPTS);
    assert.equal(opts.cwd, "/tmp/proj");
    assert.equal(opts.detached, true);
    assert.deepEqual(opts.stdio, ["ignore", "pipe", "pipe"]);
  });
});

describe("CodexProvider.parseLine — basic", () => {
  test("empty / non-JSON / missing type → []", () => {
    const pr = p();
    assert.deepEqual(pr.parseLine(""), []);
    assert.deepEqual(pr.parseLine("  "), []);
    assert.deepEqual(pr.parseLine("junk"), []);
    assert.deepEqual(pr.parseLine('{"foo":1}'), []);
  });

  test("thread.started → raw", () => {
    const events = p().parseLine(JSON.stringify({ type: "thread.started", thread_id: "t1" }));
    assert.equal(events.length, 1);
    assert.equal(events[0].kind, "raw");
    if (events[0].kind === "raw") assert.equal(events[0].provider, "codex");
  });

  test("turn.started → raw", () => {
    const events = p().parseLine(JSON.stringify({ type: "turn.started" }));
    assert.equal(events[0].kind, "raw");
  });
});

describe("CodexProvider.parseLine — item.started", () => {
  test("command_execution emits block_start + input_json_delta at index 0", () => {
    const pr = p();
    const events = pr.parseLine(
      JSON.stringify({
        type: "item.started",
        item: {
          id: "i1",
          type: "command_execution",
          command: "/bin/zsh -lc 'echo hello'",
          aggregated_output: "",
          exit_code: null,
          status: "in_progress",
        },
      }),
    );
    assert.equal(events.length, 2);
    assert.equal(events[0].kind, "block_start");
    if (events[0].kind === "block_start") {
      assert.equal(events[0].index, 0);
      assert.deepEqual(events[0].block, {
        type: "tool_use",
        id: "i1",
        name: "shell",
        input: {},
      });
    }
    assert.equal(events[1].kind, "block_delta");
    if (events[1].kind === "block_delta") {
      assert.equal(events[1].index, 0);
      assert.equal(events[1].delta.type, "input_json_delta");
      if (events[1].delta.type === "input_json_delta") {
        const parsed = JSON.parse(events[1].delta.partial_json);
        assert.deepEqual(parsed, { command: "/bin/zsh -lc 'echo hello'" });
      }
    }
  });

  test("second command_execution bumps to index 1 (and emits its own delta)", () => {
    const pr = p();
    pr.parseLine(
      JSON.stringify({
        type: "item.started",
        item: { id: "i1", type: "command_execution", command: "a" },
      }),
    );
    const events = pr.parseLine(
      JSON.stringify({
        type: "item.started",
        item: { id: "i2", type: "command_execution", command: "b" },
      }),
    );
    if (events[0].kind === "block_start") assert.equal(events[0].index, 1);
    if (events[1].kind === "block_delta") assert.equal(events[1].index, 1);
  });

  test("mcp_tool_call emits block_start + input_json_delta with arguments", () => {
    const pr = p();
    const events = pr.parseLine(
      JSON.stringify({
        type: "item.started",
        item: {
          id: "i2",
          type: "mcp_tool_call",
          name: "fs.read",
          arguments: { path: "/x" },
        },
      }),
    );
    assert.equal(events.length, 2);
    assert.equal(events[0].kind, "block_start");
    if (events[0].kind === "block_start") {
      assert.deepEqual(events[0].block, {
        type: "tool_use",
        id: "i2",
        name: "fs.read",
        input: {},
      });
    }
    if (events[1].kind === "block_delta" && events[1].delta.type === "input_json_delta") {
      assert.deepEqual(JSON.parse(events[1].delta.partial_json), { path: "/x" });
    }
  });
});

describe("CodexProvider.parseLine — item.completed", () => {
  test("command_execution completed exit_code=0 → block_stop + tool_result isError=false", () => {
    const pr = p();
    pr.parseLine(
      JSON.stringify({
        type: "item.started",
        item: { id: "i1", type: "command_execution", command: "ls" },
      }),
    );
    // Real Codex payload: status:"completed", exit_code:0, aggregated_output:"..."
    const events = pr.parseLine(
      JSON.stringify({
        type: "item.completed",
        item: {
          id: "i1",
          type: "command_execution",
          status: "completed",
          exit_code: 0,
          aggregated_output: "done\n",
        },
      }),
    );
    assert.equal(events.length, 2);
    assert.equal(events[0].kind, "block_stop");
    if (events[0].kind === "block_stop") assert.equal(events[0].index, 0);
    assert.equal(events[1].kind, "tool_result");
    if (events[1].kind === "tool_result") {
      assert.equal(events[1].toolUseId, "i1");
      assert.equal(events[1].content, "done\n");
      assert.equal(events[1].isError, false);
    }
  });

  test("command_execution non-zero exit_code → isError=true (regardless of status=completed)", () => {
    const pr = p();
    pr.parseLine(
      JSON.stringify({
        type: "item.started",
        item: { id: "i1", type: "command_execution", command: "x" },
      }),
    );
    const events = pr.parseLine(
      JSON.stringify({
        type: "item.completed",
        item: {
          id: "i1",
          type: "command_execution",
          status: "completed",
          exit_code: 1,
          aggregated_output: "oops",
        },
      }),
    );
    const tr = events.find((e) => e.kind === "tool_result");
    assert.ok(tr);
    if (tr && tr.kind === "tool_result") {
      assert.equal(tr.isError, true);
      assert.equal(tr.content, "oops");
    }
  });

  test("command_execution status='failed' without exit_code → isError=true", () => {
    const pr = p();
    pr.parseLine(
      JSON.stringify({
        type: "item.started",
        item: { id: "i1", type: "command_execution", command: "x" },
      }),
    );
    const events = pr.parseLine(
      JSON.stringify({
        type: "item.completed",
        item: { id: "i1", type: "command_execution", status: "failed", aggregated_output: "" },
      }),
    );
    const tr = events.find((e) => e.kind === "tool_result");
    if (tr && tr.kind === "tool_result") assert.equal(tr.isError, true);
  });

  test("mcp_tool_call completed → block_stop + tool_result (result)", () => {
    const pr = p();
    pr.parseLine(
      JSON.stringify({
        type: "item.started",
        item: { id: "m1", type: "mcp_tool_call", name: "foo" },
      }),
    );
    const events = pr.parseLine(
      JSON.stringify({
        type: "item.completed",
        item: { id: "m1", type: "mcp_tool_call", status: "completed", result: { ok: 1 } },
      }),
    );
    assert.equal(events.length, 2);
    assert.equal(events[0].kind, "block_stop");
    if (events[1].kind === "tool_result") {
      assert.equal(events[1].toolUseId, "m1");
      assert.equal(events[1].isError, false);
    }
  });

  test("agent_message → block_start + block_delta + block_stop on fresh index", () => {
    const pr = p();
    const events = pr.parseLine(
      JSON.stringify({
        type: "item.completed",
        item: { id: "m1", type: "agent_message", text: "整段回复" },
      }),
    );
    assert.equal(events.length, 3);
    assert.equal(events[0].kind, "block_start");
    if (events[0].kind === "block_start") {
      assert.equal(events[0].index, 0);
      assert.deepEqual(events[0].block, { type: "text", text: "" });
    }
    assert.equal(events[1].kind, "block_delta");
    if (events[1].kind === "block_delta") {
      assert.equal(events[1].index, 0);
      assert.deepEqual(events[1].delta, { type: "text_delta", text: "整段回复" });
    }
    assert.equal(events[2].kind, "block_stop");
    if (events[2].kind === "block_stop") assert.equal(events[2].index, 0);
  });

  test("agent_message after a tool use uses next index", () => {
    const pr = p();
    pr.parseLine(
      JSON.stringify({
        type: "item.started",
        item: { id: "t1", type: "command_execution", command: "ls" },
      }),
    );
    const events = pr.parseLine(
      JSON.stringify({
        type: "item.completed",
        item: { id: "m1", type: "agent_message", text: "done" },
      }),
    );
    if (events[0].kind === "block_start") assert.equal(events[0].index, 1);
  });

  test("item.completed without prior item.started still handles gracefully", () => {
    const pr = p();
    const events = pr.parseLine(
      JSON.stringify({
        type: "item.completed",
        item: {
          id: "never-started",
          type: "command_execution",
          status: "completed",
          exit_code: 0,
          aggregated_output: "x",
        },
      }),
    );
    // No block_stop (since no index was recorded), but tool_result still emitted
    assert.equal(events.length, 1);
    assert.equal(events[0].kind, "tool_result");
  });

  test("agent_message completed without prior started still emits full triple", () => {
    const pr = p();
    const events = pr.parseLine(
      JSON.stringify({
        type: "item.completed",
        item: { id: "solo", type: "agent_message", text: "x" },
      }),
    );
    assert.equal(events.length, 3);
  });

  test("unhandled item types → raw", () => {
    const pr = p();
    const unhandled = ["file_change", "plan_update", "web_search", "reasoning"];
    for (const t of unhandled) {
      const events = pr.parseLine(
        JSON.stringify({ type: "item.completed", item: { id: "x", type: t } }),
      );
      assert.equal(events.length, 1);
      assert.equal(events[0].kind, "raw");
    }
  });
});

describe("CodexProvider.parseLine — turn lifecycle", () => {
  test("turn.completed with usage → result success=true", () => {
    const events = p().parseLine(
      JSON.stringify({
        type: "turn.completed",
        usage: { input_tokens: 1, cached_input_tokens: 0, output_tokens: 2 },
      }),
    );
    assert.equal(events.length, 1);
    if (events[0].kind === "result") {
      assert.equal(events[0].success, true);
      assert.deepEqual(events[0].usage, {
        input_tokens: 1,
        cached_input_tokens: 0,
        output_tokens: 2,
      });
    }
  });

  test("turn.failed → result success=false", () => {
    const events = p().parseLine(
      JSON.stringify({ type: "turn.failed", error: "rate limit" }),
    );
    assert.equal(events.length, 1);
    if (events[0].kind === "result") {
      assert.equal(events[0].success, false);
      assert.ok(events[0].error && events[0].error.length > 0);
    }
  });

  test("error event → result success=false", () => {
    const events = p().parseLine(JSON.stringify({ type: "error", message: "bad" }));
    assert.equal(events.length, 1);
    if (events[0].kind === "result") {
      assert.equal(events[0].success, false);
    }
  });
});

describe("CodexProvider.isTurnEnd", () => {
  test("returns 'success' for result success=true", () => {
    const e: RalphEvent = { kind: "result", success: true };
    assert.equal(p().isTurnEnd(e), "success");
  });

  test("returns 'error' for result success=false", () => {
    const e: RalphEvent = { kind: "result", success: false, error: "x" };
    assert.equal(p().isTurnEnd(e), "error");
  });

  test("returns null for other kinds", () => {
    const cases: RalphEvent[] = [
      { kind: "block_start", index: 0, block: { type: "text", text: "" } },
      { kind: "block_delta", index: 0, delta: { type: "text_delta", text: "x" } },
      { kind: "block_stop", index: 0 },
      { kind: "tool_result", toolUseId: "t", content: "x", isError: false },
      { kind: "message_start" },
      { kind: "raw", provider: "codex", payload: {} },
    ];
    for (const e of cases) assert.equal(p().isTurnEnd(e), null);
  });
});

describe("CodexProvider — createProvider returns fresh state", () => {
  test("separate instances do not share block indices", () => {
    const a = new CodexProvider();
    const b = new CodexProvider();
    a.parseLine(
      JSON.stringify({
        type: "item.started",
        item: { id: "x", type: "command_execution", command: "c" },
      }),
    );
    const events = b.parseLine(
      JSON.stringify({
        type: "item.started",
        item: { id: "y", type: "command_execution", command: "c" },
      }),
    );
    // b's first block_start should still be index 0
    if (events[0].kind === "block_start") assert.equal(events[0].index, 0);
  });
});

describe("CodexProvider.reset — per-iteration state isolation", () => {
  test("reset() clears nextBlockIndex and itemId map", () => {
    const pr = new CodexProvider();
    // Simulate iteration 1: a tool use, then agent_message
    pr.parseLine(
      JSON.stringify({
        type: "item.started",
        item: { id: "t1", type: "command_execution", command: "ls" },
      }),
    );
    pr.parseLine(
      JSON.stringify({
        type: "item.completed",
        item: { id: "t1", type: "command_execution", status: "success", output: "" },
      }),
    );
    pr.parseLine(
      JSON.stringify({
        type: "item.completed",
        item: { id: "m1", type: "agent_message", text: "hi" },
      }),
    );

    pr.reset();

    // Iteration 2 should restart at index 0
    const events = pr.parseLine(
      JSON.stringify({
        type: "item.started",
        item: { id: "t2", type: "command_execution", command: "pwd" },
      }),
    );
    assert.equal(events[0].kind, "block_start");
    if (events[0].kind === "block_start") {
      assert.equal(events[0].index, 0);
    }
  });

  test("reset() before any use is a no-op", () => {
    const pr = new CodexProvider();
    pr.reset();
    const events = pr.parseLine(
      JSON.stringify({
        type: "item.started",
        item: { id: "a", type: "command_execution", command: "ls" },
      }),
    );
    if (events[0].kind === "block_start") assert.equal(events[0].index, 0);
  });
});
