import { spawn, ChildProcess } from "node:child_process";
import { v4 as uuidv4 } from "uuid";
import type { WebSocket } from "ws";
import type { ChatMessage, ClaudeWsMessage, SessionInfo } from "@/types";

const MAX_WS_BUFFER = 500;

interface InternalSession {
  sessionId: string;
  claudeSessionId?: string;
  projectPath: string;
  status: "idle" | "busy";
  messages: ChatMessage[];
  createdAt: number;
  currentProcess: ChildProcess | null;
  outputBuffer: string;
  wsOutputBuffer: ClaudeWsMessage[];
  subscribers: Set<WebSocket>;
}

class ClaudeSessionManager {
  private sessions = new Map<string, InternalSession>();

  create(projectPath: string): string {
    const sessionId = uuidv4();
    const session: InternalSession = {
      sessionId,
      projectPath,
      status: "idle",
      messages: [],
      createdAt: Date.now(),
      currentProcess: null,
      outputBuffer: "",
      wsOutputBuffer: [],
      subscribers: new Set(),
    };
    this.sessions.set(sessionId, session);
    return sessionId;
  }

  send(sessionId: string, message: string): { success: boolean; error?: string } {
    const session = this.sessions.get(sessionId);
    if (!session) {
      return { success: false, error: "Session not found" };
    }
    if (session.status === "busy") {
      return { success: false, error: "Session is busy, wait for current request to complete" };
    }

    // Add user message
    const userMessage: ChatMessage = {
      role: "user",
      content: message,
      timestamp: Date.now(),
      status: "done",
    };
    session.messages.push(userMessage);

    // Add pending assistant message
    const assistantMessage: ChatMessage = {
      role: "assistant",
      content: "",
      timestamp: Date.now(),
      status: "pending",
    };
    session.messages.push(assistantMessage);

    // Build claude CLI args
    // claude -p <prompt> --output-format stream-json --verbose --dangerously-skip-permissions [--resume <sessionId>]
    const args = ["-p", message, "--output-format", "stream-json", "--verbose", "--dangerously-skip-permissions"];
    if (session.claudeSessionId) {
      args.push("--resume", session.claudeSessionId);
    }

    session.status = "busy";
    session.outputBuffer = "";
    session.wsOutputBuffer = [];

    const child = spawn("claude", args, {
      cwd: session.projectPath,
      stdio: ["ignore", "pipe", "pipe"],
    });

    session.currentProcess = child;

    child.stdout?.on("data", (data: Buffer) => {
      const text = data.toString();
      const lines = text.split("\n").filter((line) => line.trim());
      for (const line of lines) {
        try {
          const parsed = JSON.parse(line);

          // Capture session_id from any message
          if (parsed.session_id && !session.claudeSessionId) {
            session.claudeSessionId = parsed.session_id;
          }

          // Handle assistant messages with text content
          if (parsed.type === "assistant" && parsed.message?.content) {
            for (const block of parsed.message.content) {
              if (block.type === "text" && block.text) {
                const deltaText = block.text as string;
                session.outputBuffer += deltaText;
                const lastMsg = session.messages[session.messages.length - 1];
                if (lastMsg.role === "assistant") {
                  lastMsg.content = session.outputBuffer;
                  lastMsg.status = "streaming";
                }
                this.broadcast(session, { type: "claude-stdout", data: deltaText, timestamp: Date.now() });
              }
            }
          }

          // Handle final result
          if (parsed.type === "result" && parsed.result) {
            session.outputBuffer = parsed.result;
            const lastMsg = session.messages[session.messages.length - 1];
            if (lastMsg.role === "assistant") {
              lastMsg.content = parsed.result;
            }
          }
        } catch {
          // Non-JSON output, pass through
          session.outputBuffer += line;
          this.broadcast(session, { type: "claude-stdout", data: line, timestamp: Date.now() });
        }
      }
    });

    child.stderr?.on("data", () => {
      // Ignore stderr
    });

    child.on("close", () => {
      session.status = "idle";
      session.currentProcess = null;
      const lastMsg = session.messages[session.messages.length - 1];
      if (lastMsg.role === "assistant") {
        lastMsg.status = "done";
        if (!lastMsg.content && session.outputBuffer) {
          lastMsg.content = session.outputBuffer;
        }
      }
      this.broadcast(session, { type: "claude-done", timestamp: Date.now() });
    });

    child.on("error", (err) => {
      session.status = "idle";
      session.currentProcess = null;
      const lastMsg = session.messages[session.messages.length - 1];
      if (lastMsg.role === "assistant") {
        lastMsg.status = "done";
        lastMsg.content = lastMsg.content || "Error: Failed to start Claude process";
      }
      this.broadcast(session, { type: "claude-error", data: err.message, timestamp: Date.now() });
    });

    return { success: true };
  }

  stop(sessionId: string): { success: boolean; error?: string } {
    const session = this.sessions.get(sessionId);
    if (!session) {
      return { success: false, error: "Session not found" };
    }
    if (!session.currentProcess) {
      return { success: false, error: "No running process" };
    }

    try {
      session.currentProcess.kill("SIGTERM");
    } catch {
      // Process may have already exited
    }

    session.status = "idle";
    session.currentProcess = null;
    const lastMsg = session.messages[session.messages.length - 1];
    if (lastMsg && lastMsg.role === "assistant" && lastMsg.status !== "done") {
      lastMsg.status = "done";
    }

    return { success: true };
  }

  subscribe(sessionId: string, ws: WebSocket): boolean {
    const session = this.sessions.get(sessionId);
    if (!session) return false;

    // Replay buffered output for new connections
    for (const msg of session.wsOutputBuffer) {
      if (ws.readyState === 1) {
        ws.send(JSON.stringify(msg));
      }
    }

    session.subscribers.add(ws);
    return true;
  }

  unsubscribe(sessionId: string, ws: WebSocket): void {
    const session = this.sessions.get(sessionId);
    if (session) {
      session.subscribers.delete(ws);
    }
  }

  private broadcast(session: InternalSession, message: ClaudeWsMessage): void {
    session.wsOutputBuffer.push(message);
    if (session.wsOutputBuffer.length > MAX_WS_BUFFER) {
      session.wsOutputBuffer = session.wsOutputBuffer.slice(-MAX_WS_BUFFER);
    }

    const data = JSON.stringify(message);
    for (const ws of session.subscribers) {
      if (ws.readyState === 1) {
        ws.send(data);
      } else {
        session.subscribers.delete(ws);
      }
    }
  }

  getSession(sessionId: string): SessionInfo | null {
    const session = this.sessions.get(sessionId);
    if (!session) return null;
    return {
      sessionId: session.sessionId,
      projectPath: session.projectPath,
      status: session.status,
      messages: session.messages,
      createdAt: session.createdAt,
    };
  }

  getAll(): SessionInfo[] {
    return Array.from(this.sessions.values()).map((session) => ({
      sessionId: session.sessionId,
      projectPath: session.projectPath,
      status: session.status,
      messages: session.messages,
      createdAt: session.createdAt,
    }));
  }
}

// Singleton instance — use globalThis to ensure the same instance is shared
const globalKey = "__claude_session_manager__";

export const claudeSessionManager: ClaudeSessionManager =
  ((globalThis as Record<string, unknown>)[globalKey] as ClaudeSessionManager) ??
  (((globalThis as Record<string, unknown>)[globalKey] = new ClaudeSessionManager()) as ClaudeSessionManager);
