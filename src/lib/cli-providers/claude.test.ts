import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { ClaudeProvider } from "./claude";
import type { RalphEvent } from "./types";

const OPTS = { cwd: "/tmp/proj", skipPermissions: true };
const OPTS_NO_SKIP = { cwd: "/tmp/proj", skipPermissions: false };

function p() {
  return new ClaudeProvider();
}

describe("ClaudeProvider.buildArgs", () => {
  test("baseline args without skipPermissions", () => {
    const args = p().buildArgs("hi", OPTS_NO_SKIP);
    assert.deepEqual(args, [
      "-p",
      "hi",
      "--output-format",
      "stream-json",
      "--verbose",
      "--include-partial-messages",
    ]);
  });

  test("appends --dangerously-skip-permissions when skipPermissions=true", () => {
    const args = p().buildArgs("hi", OPTS);
    assert.ok(args.includes("--dangerously-skip-permissions"));
    assert.equal(args[0], "-p");
    assert.equal(args[1], "hi");
  });
});

describe("ClaudeProvider.buildSpawnOptions", () => {
  test("returns cwd + detached + piped stdio", () => {
    const opts = p().buildSpawnOptions(OPTS);
    assert.equal(opts.cwd, "/tmp/proj");
    assert.equal(opts.detached, true);
    assert.deepEqual(opts.stdio, ["ignore", "pipe", "pipe"]);
  });
});

describe("ClaudeProvider.parseLine — basic", () => {
  test("empty line returns empty array", () => {
    assert.deepEqual(p().parseLine(""), []);
    assert.deepEqual(p().parseLine("   "), []);
  });

  test("non-JSON returns empty array", () => {
    assert.deepEqual(p().parseLine("not json at all"), []);
  });

  test("JSON without type returns empty array", () => {
    assert.deepEqual(p().parseLine('{"foo":"bar"}'), []);
  });
});

describe("ClaudeProvider.parseLine — stream_event mapping", () => {
  test("message_start → message_start", () => {
    const line = JSON.stringify({
      type: "stream_event",
      event: { type: "message_start", message: { id: "msg_1" } },
    });
    const events = p().parseLine(line);
    assert.deepEqual(events, [{ kind: "message_start" }]);
  });

  test("content_block_start (text) → block_start", () => {
    const line = JSON.stringify({
      type: "stream_event",
      event: {
        type: "content_block_start",
        index: 0,
        content_block: { type: "text", text: "" },
      },
    });
    const events = p().parseLine(line);
    assert.deepEqual(events, [
      { kind: "block_start", index: 0, block: { type: "text", text: "" } },
    ]);
  });

  test("content_block_start (thinking) → block_start", () => {
    const line = JSON.stringify({
      type: "stream_event",
      event: {
        type: "content_block_start",
        index: 0,
        content_block: { type: "thinking", thinking: "" },
      },
    });
    const events = p().parseLine(line);
    assert.deepEqual(events, [
      { kind: "block_start", index: 0, block: { type: "thinking", thinking: "" } },
    ]);
  });

  test("content_block_start (tool_use) → block_start", () => {
    const line = JSON.stringify({
      type: "stream_event",
      event: {
        type: "content_block_start",
        index: 1,
        content_block: {
          type: "tool_use",
          id: "tool_123",
          name: "Read",
          input: {},
        },
      },
    });
    const events = p().parseLine(line);
    assert.deepEqual(events, [
      {
        kind: "block_start",
        index: 1,
        block: { type: "tool_use", id: "tool_123", name: "Read", input: {} },
      },
    ]);
  });

  test("content_block_delta (text_delta) → block_delta", () => {
    const line = JSON.stringify({
      type: "stream_event",
      event: {
        type: "content_block_delta",
        index: 1,
        delta: { type: "text_delta", text: "Hello" },
      },
    });
    const events = p().parseLine(line);
    assert.deepEqual(events, [
      {
        kind: "block_delta",
        index: 1,
        delta: { type: "text_delta", text: "Hello" },
      },
    ]);
  });

  test("content_block_delta (thinking_delta) → block_delta", () => {
    const line = JSON.stringify({
      type: "stream_event",
      event: {
        type: "content_block_delta",
        index: 0,
        delta: { type: "thinking_delta", thinking: "Let me think" },
      },
    });
    const events = p().parseLine(line);
    assert.deepEqual(events, [
      {
        kind: "block_delta",
        index: 0,
        delta: { type: "thinking_delta", thinking: "Let me think" },
      },
    ]);
  });

  test("content_block_delta (input_json_delta) → block_delta", () => {
    const line = JSON.stringify({
      type: "stream_event",
      event: {
        type: "content_block_delta",
        index: 1,
        delta: { type: "input_json_delta", partial_json: '{"file_path"' },
      },
    });
    const events = p().parseLine(line);
    assert.deepEqual(events, [
      {
        kind: "block_delta",
        index: 1,
        delta: { type: "input_json_delta", partial_json: '{"file_path"' },
      },
    ]);
  });

  test("content_block_stop → block_stop", () => {
    const line = JSON.stringify({
      type: "stream_event",
      event: { type: "content_block_stop", index: 1 },
    });
    const events = p().parseLine(line);
    assert.deepEqual(events, [{ kind: "block_stop", index: 1 }]);
  });

  test("unknown stream_event subtype → raw", () => {
    const event = { type: "message_delta", delta: { usage: { output_tokens: 5 } } };
    const line = JSON.stringify({ type: "stream_event", event });
    const events = p().parseLine(line);
    assert.equal(events.length, 1);
    assert.equal(events[0].kind, "raw");
    if (events[0].kind === "raw") {
      assert.equal(events[0].provider, "claude");
      assert.deepEqual(events[0].payload, event);
    }
  });
});

describe("ClaudeProvider.parseLine — type:user (tool_result)", () => {
  test("single tool_result", () => {
    const line = JSON.stringify({
      type: "user",
      message: {
        content: [
          {
            type: "tool_result",
            tool_use_id: "tool_123",
            content: "ok",
            is_error: false,
          },
        ],
      },
    });
    const events = p().parseLine(line);
    assert.deepEqual(events, [
      {
        kind: "tool_result",
        toolUseId: "tool_123",
        content: "ok",
        isError: false,
      },
    ]);
  });

  test("multiple tool_results preserve order", () => {
    const line = JSON.stringify({
      type: "user",
      message: {
        content: [
          { type: "tool_result", tool_use_id: "t1", content: "a", is_error: false },
          { type: "tool_result", tool_use_id: "t2", content: "b", is_error: true },
        ],
      },
    });
    const events = p().parseLine(line);
    assert.equal(events.length, 2);
    assert.equal(events[0].kind, "tool_result");
    if (events[0].kind === "tool_result") assert.equal(events[0].toolUseId, "t1");
    assert.equal(events[1].kind, "tool_result");
    if (events[1].kind === "tool_result") {
      assert.equal(events[1].toolUseId, "t2");
      assert.equal(events[1].isError, true);
    }
  });

  test("is_error absent defaults to false", () => {
    const line = JSON.stringify({
      type: "user",
      message: {
        content: [
          { type: "tool_result", tool_use_id: "t1", content: "x" },
        ],
      },
    });
    const events = p().parseLine(line);
    if (events[0].kind === "tool_result") {
      assert.equal(events[0].isError, false);
    }
  });

  test("array content preserved as-is", () => {
    const arrayContent = [{ type: "text", text: "foo" }];
    const line = JSON.stringify({
      type: "user",
      message: {
        content: [
          { type: "tool_result", tool_use_id: "t1", content: arrayContent, is_error: false },
        ],
      },
    });
    const events = p().parseLine(line);
    if (events[0].kind === "tool_result") {
      assert.deepEqual(events[0].content, arrayContent);
    }
  });

  test("non tool_result items in content are skipped", () => {
    const line = JSON.stringify({
      type: "user",
      message: {
        content: [
          { type: "text", text: "ignored" },
          { type: "tool_result", tool_use_id: "t1", content: "x", is_error: false },
        ],
      },
    });
    const events = p().parseLine(line);
    assert.equal(events.length, 1);
  });
});

describe("ClaudeProvider.parseLine — type:result", () => {
  test("success → result success=true with usage", () => {
    const usage = { input_tokens: 100, output_tokens: 50 };
    const line = JSON.stringify({
      type: "result",
      subtype: "success",
      usage,
      is_error: false,
    });
    const events = p().parseLine(line);
    assert.equal(events.length, 1);
    if (events[0].kind === "result") {
      assert.equal(events[0].success, true);
      assert.deepEqual(events[0].usage, usage);
    }
  });

  test("is_error=true → result success=false with error", () => {
    const line = JSON.stringify({
      type: "result",
      is_error: true,
      result: "something broke",
    });
    const events = p().parseLine(line);
    assert.equal(events.length, 1);
    if (events[0].kind === "result") {
      assert.equal(events[0].success, false);
      assert.ok(events[0].error && events[0].error.length > 0);
    }
  });
});

describe("ClaudeProvider.parseLine — unknown top-level type", () => {
  test("unknown top-level type → raw", () => {
    const payload = { type: "system", level: "info" };
    const line = JSON.stringify(payload);
    const events = p().parseLine(line);
    assert.equal(events.length, 1);
    assert.equal(events[0].kind, "raw");
    if (events[0].kind === "raw") {
      assert.equal(events[0].provider, "claude");
      assert.deepEqual(events[0].payload, payload);
    }
  });
});

describe("ClaudeProvider.isTurnEnd", () => {
  test("returns 'success' for result success=true", () => {
    const e: RalphEvent = { kind: "result", success: true };
    assert.equal(p().isTurnEnd(e), "success");
  });

  test("returns 'error' for result success=false", () => {
    const e: RalphEvent = { kind: "result", success: false, error: "x" };
    assert.equal(p().isTurnEnd(e), "error");
  });

  test("returns null for non-result kinds", () => {
    const cases: RalphEvent[] = [
      { kind: "block_start", index: 0, block: { type: "text", text: "" } },
      { kind: "block_delta", index: 0, delta: { type: "text_delta", text: "x" } },
      { kind: "block_stop", index: 0 },
      { kind: "tool_result", toolUseId: "t", content: "x", isError: false },
      { kind: "message_start" },
      { kind: "raw", provider: "claude", payload: {} },
    ];
    for (const e of cases) {
      assert.equal(p().isTurnEnd(e), null);
    }
  });
});
