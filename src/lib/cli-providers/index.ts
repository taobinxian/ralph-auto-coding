import type { CliProvider, ProviderName } from "./types";
import { ClaudeProvider } from "./claude";
import { CodexProvider } from "./codex";

export type {
  CliProvider,
  CliRunOpts,
  ProviderName,
  RalphEvent,
  BlockInit,
  BlockDelta,
  ToolResultContent,
} from "./types";

export {
  isBlockStart,
  isBlockDelta,
  isBlockStop,
  isToolResult,
  isMessageStart,
  isResult,
  isRaw,
} from "./types";

export function createProvider(name: ProviderName): CliProvider {
  switch (name) {
    case "claude":
      return new ClaudeProvider();
    case "codex":
      return new CodexProvider();
    default: {
      const exhaustive: never = name;
      throw new Error(`Unknown CLI provider: ${String(exhaustive)}`);
    }
  }
}
