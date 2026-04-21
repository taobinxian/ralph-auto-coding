import type { RalphEvent } from "@/lib/cli-providers/types";

export type {
  RalphEvent,
  BlockInit,
  BlockDelta,
  ToolResultContent,
  ProviderName,
  CliProvider,
  CliRunOpts,
} from "@/lib/cli-providers/types";

export interface ValidationChecks {
  exists: boolean;
  isDirectory: boolean;
  isGitRepo: boolean;
  hasRalphSh: boolean;
  hasPrdJson: boolean;
  /** The selected CLI for this project ('claude' | 'codex'). Defaults to 'claude'. */
  cliName: "claude" | "codex";
  /** Whether the selected CLI binary is locatable on PATH. */
  cliAvailable: boolean;
  /** True if prd.json explicitly set `cli`, false if we defaulted. */
  cliExplicit: boolean;
  /** Error message when prd.json has an illegal `cli` value (falls back to claude). */
  cliConfigError?: string;
}

export interface ValidationResponse {
  valid: boolean;
  checks: ValidationChecks;
  error?: string;
}

export interface TaskInfo {
  taskId: string;
  projectPath: string;
  pid: number | undefined;
  startTime: number;
  status: "running" | "stopped" | "completed";
}

export interface WsMessage {
  type: "stdout" | "stderr" | "exit" | "replay" | "stream-event" | "iteration-start" | "iteration-end" | "progress-update";
  data?: string;
  timestamp: number;
  code?: number;
  lines?: string[];
  event?: RalphEvent;
  iteration?: number;
  storyId?: string;
  storyTitle?: string;
  success?: boolean;
  progress?: {
    project: string;
    description: string;
    stories: Array<{ id: string; title: string; passes: boolean }>;
    completed: number;
    total: number;
  };
}

export interface ChatMessageStats {
  durationMs: number;
  totalCostUsd: number;
  inputTokens: number;
  outputTokens: number;
  toolCallCount: number;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  timestamp: number;
  status: "pending" | "streaming" | "done";
  thinkingContent?: string;
  stats?: ChatMessageStats;
  blocks?: import("@/lib/stream-parser").ChatBlock[];
}

export interface SessionInfo {
  sessionId: string;
  projectPath: string;
  status: "idle" | "busy";
  messages: ChatMessage[];
  createdAt: number;
}

export interface ClaudeWsMessage {
  type: "claude-stdout" | "claude-done" | "claude-error" | "stream-event" | "tool-result";
  data?: string;
  timestamp: number;
  event?: Record<string, unknown>;
  stats?: ChatMessageStats;
}

export interface DirectoryItem {
  name: string;
  type: "directory" | "file";
  path: string;
  hasGit?: boolean;
  hasRalph?: boolean;
}

export interface DirectoryListResponse {
  path: string;
  items: DirectoryItem[];
  error?: string;
}

export interface RalphInstance {
  instanceId: string;
  pid: number | undefined;
  projectPath: string;
  status: "running" | "completed" | "stopped";
  startTime: number;
  source: "dashboard" | "external";
  progress: {
    projectName: string;
    totalStories: number;
    completedStories: number;
  } | null;
}

export interface InstancesResponse {
  instances: RalphInstance[];
}

export interface RalphInitResponse {
  success: boolean;
  error?: string;
}

// Auth types
export interface User {
  id: string;
  username: string;
  passwordHash: string;
  createdAt: string;
}

export interface LoginRequest {
  username: string;
  password: string;
}

export interface LoginResponse {
  success: boolean;
  token?: string;
  error?: string;
}

export interface RegisterRequest {
  username: string;
  password: string;
}

export interface RegisterResponse {
  success: boolean;
  error?: string;
}
