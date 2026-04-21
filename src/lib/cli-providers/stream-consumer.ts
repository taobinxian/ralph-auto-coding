import { StringDecoder } from "node:string_decoder";
import type { CliProvider, RalphEvent } from "./types";

export interface StreamConsumerResult {
  turnEnd: "success" | "error" | null;
  eventsEmitted: number;
}

export async function consumeProviderStream(
  stdout: NodeJS.ReadableStream,
  provider: CliProvider,
  onEvent: (event: RalphEvent) => void,
): Promise<StreamConsumerResult> {
  return new Promise((resolve) => {
    let remainder = "";
    let turnEnd: "success" | "error" | null = null;
    let count = 0;
    let resolved = false;
    // UTF-8 decoder: buffers partial multi-byte sequences across chunk boundaries
    // (critical for Chinese / multi-byte output from Codex/Claude).
    const decoder = new StringDecoder("utf8");

    const processLine = (line: string) => {
      const events = provider.parseLine(line);
      for (const event of events) {
        onEvent(event);
        count++;
        const te = provider.isTurnEnd(event);
        if (te) turnEnd = te;
      }
    };

    stdout.on("data", (data: Buffer) => {
      const text = remainder + decoder.write(data);
      const lines = text.split("\n");
      remainder = lines.pop() ?? "";
      for (const line of lines) processLine(line);
    });

    const done = () => {
      if (resolved) return;
      resolved = true;
      const tail = remainder + decoder.end();
      if (tail) {
        processLine(tail);
      }
      remainder = "";
      resolve({ turnEnd, eventsEmitted: count });
    };

    stdout.on("end", done);
    stdout.on("close", done);
    stdout.on("error", done);
  });
}
