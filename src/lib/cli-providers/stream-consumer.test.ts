import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { consumeProviderStream } from "./stream-consumer";
import { ClaudeProvider } from "./claude";
import type { CliProvider, RalphEvent } from "./types";

function runWithChunks(
  provider: CliProvider,
  chunks: string[],
): Promise<{ events: RalphEvent[]; result: { turnEnd: string | null; eventsEmitted: number } }> {
  const stream = new PassThrough();
  const events: RalphEvent[] = [];
  const done = consumeProviderStream(stream, provider, (e) => {
    events.push(e);
  });
  for (const c of chunks) stream.write(c);
  stream.end();
  return done.then((result) => ({ events, result }));
}

describe("consumeProviderStream", () => {
  test("emits events for Claude stream_event lines", async () => {
    const provider = new ClaudeProvider();
    const lines = [
      JSON.stringify({ type: "stream_event", event: { type: "message_start" } }),
      JSON.stringify({
        type: "stream_event",
        event: {
          type: "content_block_start",
          index: 0,
          content_block: { type: "text", text: "" },
        },
      }),
      JSON.stringify({
        type: "stream_event",
        event: {
          type: "content_block_delta",
          index: 0,
          delta: { type: "text_delta", text: "hi" },
        },
      }),
    ];
    const input = lines.join("\n") + "\n";
    const { events, result } = await runWithChunks(provider, [input]);
    assert.equal(events.length, 3);
    assert.equal(events[0].kind, "message_start");
    assert.equal(events[1].kind, "block_start");
    assert.equal(events[2].kind, "block_delta");
    assert.equal(result.turnEnd, null);
    assert.equal(result.eventsEmitted, 3);
  });

  test("detects turnEnd = success on result event", async () => {
    const provider = new ClaudeProvider();
    const line = JSON.stringify({ type: "result", subtype: "success" }) + "\n";
    const { result } = await runWithChunks(provider, [line]);
    assert.equal(result.turnEnd, "success");
  });

  test("detects turnEnd = error on is_error result", async () => {
    const provider = new ClaudeProvider();
    const line = JSON.stringify({ type: "result", is_error: true, result: "oops" }) + "\n";
    const { result } = await runWithChunks(provider, [line]);
    assert.equal(result.turnEnd, "error");
  });

  test("buffers partial lines across chunks", async () => {
    const provider = new ClaudeProvider();
    const obj = { type: "stream_event", event: { type: "message_start" } };
    const full = JSON.stringify(obj) + "\n";
    const mid = Math.floor(full.length / 2);
    const { events } = await runWithChunks(provider, [full.slice(0, mid), full.slice(mid)]);
    assert.equal(events.length, 1);
    assert.equal(events[0].kind, "message_start");
  });

  test("flushes final line without trailing newline", async () => {
    const provider = new ClaudeProvider();
    const line = JSON.stringify({ type: "stream_event", event: { type: "message_start" } });
    const { events } = await runWithChunks(provider, [line]);
    assert.equal(events.length, 1);
  });

  test("ignores empty lines and invalid JSON", async () => {
    const provider = new ClaudeProvider();
    const input = "\n\nnot json\n\n" +
      JSON.stringify({ type: "stream_event", event: { type: "message_start" } }) +
      "\n\n";
    const { events } = await runWithChunks(provider, [input]);
    assert.equal(events.length, 1);
  });

  test("expands type:user with multiple tool_results into multiple events", async () => {
    const provider = new ClaudeProvider();
    const line =
      JSON.stringify({
        type: "user",
        message: {
          content: [
            { type: "tool_result", tool_use_id: "t1", content: "a", is_error: false },
            { type: "tool_result", tool_use_id: "t2", content: "b", is_error: false },
          ],
        },
      }) + "\n";
    const { events, result } = await runWithChunks(provider, [line]);
    assert.equal(events.length, 2);
    assert.equal(result.eventsEmitted, 2);
  });

  test("empty stream returns turnEnd null and 0 events", async () => {
    const provider = new ClaudeProvider();
    const { events, result } = await runWithChunks(provider, []);
    assert.equal(events.length, 0);
    assert.equal(result.turnEnd, null);
    assert.equal(result.eventsEmitted, 0);
  });
});
