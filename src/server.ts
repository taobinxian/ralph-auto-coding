import { createServer } from "node:http";
import { parse } from "node:url";
import next from "next";
import { WebSocketServer, WebSocket } from "ws";
import { processManager } from "./lib/process-manager";
import { claudeSessionManager } from "./lib/claude-session-manager";

const dev = process.env.NODE_ENV !== "production";
const hostname = "0.0.0.0";
const port = parseInt(process.env.PORT || "3000", 10);

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

app.prepare().then(() => {
  const server = createServer((req, res) => {
    const parsedUrl = parse(req.url || "", true);
    handle(req, res, parsedUrl);
  });

  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (request, socket, head) => {
    const { pathname, query } = parse(request.url || "", true);

    if (pathname === "/api/ralph/ws") {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit("connection", ws, request, query);
      });
    } else if (pathname === "/api/claude/ws") {
      claudeWss.handleUpgrade(request, socket, head, (ws) => {
        claudeWss.emit("connection", ws, request, query);
      });
    } else {
      socket.destroy();
    }
  });

  wss.on("connection", (ws: WebSocket, _request: unknown, query: Record<string, string | string[] | undefined>) => {
    const taskId = typeof query.taskId === "string" ? query.taskId : undefined;

    if (!taskId) {
      ws.close(4000, "Missing taskId query parameter");
      return;
    }

    const subscribed = processManager.subscribe(taskId, ws);
    if (!subscribed) {
      ws.close(4001, "Task not found");
      return;
    }

    ws.on("close", () => {
      processManager.unsubscribe(taskId, ws);
    });
  });

  // Claude session WebSocket
  const claudeWss = new WebSocketServer({ noServer: true });

  claudeWss.on("connection", (ws: WebSocket, _request: unknown, query: Record<string, string | string[] | undefined>) => {
    const sessionId = typeof query.sessionId === "string" ? query.sessionId : undefined;

    if (!sessionId) {
      ws.close(4000, "Missing sessionId query parameter");
      return;
    }

    const subscribed = claudeSessionManager.subscribe(sessionId, ws);
    if (!subscribed) {
      ws.close(4001, "Session not found");
      return;
    }

    ws.on("close", () => {
      claudeSessionManager.unsubscribe(sessionId, ws);
    });
  });

  server.listen(port, hostname, () => {
    console.log(`> Ready on http://${hostname}:${port}`);
  });
});
