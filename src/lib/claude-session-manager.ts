import { spawn, ChildProcess } from "node:child_process";
import { v4 as uuidv4 } from "uuid";
import type { ChatMessage, SessionInfo } from "@/types";

interface InternalSession {
  sessionId: string;
  claudeSessionId?: string;
  projectPath: string;
  status: "idle" | "busy";
  messages: ChatMessage[];
  createdAt: number;
  currentProcess: ChildProcess | null;
  outputBuffer: string;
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
    const args = ["--print", "-p", message, "--output-format", "stream-json"];
    if (session.claudeSessionId) {
      args.push("--continue", "--session-id", session.claudeSessionId);
    }

    session.status = "busy";
    session.outputBuffer = "";

    const child = spawn("claude", args, {
      cwd: session.projectPath,
      stdio: ["ignore", "pipe", "pipe"],
    });

    session.currentProcess = child;

    child.stdout?.on("data", (data: Buffer) => {
      const text = data.toString();
      // Parse stream-json: each line is a JSON object
      const lines = text.split("\n").filter((line) => line.trim());
      for (const line of lines) {
        try {
          const parsed = JSON.parse(line);
          // Extract session ID from init message
          if (parsed.type === "system" && parsed.session_id) {
            session.claudeSessionId = parsed.session_id;
          }
          // Extract text content from assistant messages
          if (parsed.type === "content_block_delta" && parsed.delta?.text) {
            session.outputBuffer += parsed.delta.text;
            const lastMsg = session.messages[session.messages.length - 1];
            if (lastMsg.role === "assistant") {
              lastMsg.content = session.outputBuffer;
              lastMsg.status = "streaming";
            }
          }
          // Handle result message (final text)
          if (parsed.type === "result" && parsed.result) {
            session.outputBuffer = parsed.result;
            const lastMsg = session.messages[session.messages.length - 1];
            if (lastMsg.role === "assistant") {
              lastMsg.content = parsed.result;
            }
          }
        } catch {
          // Not valid JSON, accumulate as raw text
          session.outputBuffer += line;
        }
      }
    });

    child.stderr?.on("data", () => {
      // Ignore stderr for now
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
    });

    child.on("error", () => {
      session.status = "idle";
      session.currentProcess = null;
      const lastMsg = session.messages[session.messages.length - 1];
      if (lastMsg.role === "assistant") {
        lastMsg.status = "done";
        lastMsg.content = lastMsg.content || "Error: Failed to start Claude process";
      }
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

  getInternalSession(sessionId: string): InternalSession | undefined {
    return this.sessions.get(sessionId);
  }
}

// Singleton instance
export const claudeSessionManager = new ClaudeSessionManager();
