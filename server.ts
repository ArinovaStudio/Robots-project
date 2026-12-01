import "dotenv/config";
import dns from "node:dns";

dns.setDefaultResultOrder("ipv4first");

import { createServer } from "http";
import path from "path";
import next from "next";
import { Server } from "socket.io";
import registerDirectChatHandlers from "./socket/directChatHandler";
import { startInteractionFlushWorker } from "./lib/interaction-write-behind";
import { createUploadsHandler } from "./lib/serve-uploads";
import { isAdminRequest } from "./lib/admin-request";

const dev = process.env.NODE_ENV !== "production";
const hostname = dev ? "localhost" : "0.0.0.0";
const port = parseInt(process.env.PORT || "3000", 10);

const app = next({ dev, hostname, port, dir: process.cwd() });
const handle = app.getRequestHandler();

const onlineUsers = new Map<string, Set<string>>();

app.prepare().then(() => {
  // Persist Redis-buffered likes and comments every 30 seconds.
  startInteractionFlushWorker();

  const handleUpload = createUploadsHandler({
    rootDir: path.join(process.cwd(), "public", "uploads"),
    isAdmin: isAdminRequest,
  });

  const httpServer = createServer((req, res) => {
    if (handleUpload(req, res)) return;
    handle(req, res); 
  });

  const io = new Server(httpServer, {
    cors: { 
      origin: "*", 
      methods: ["GET", "POST"] 
    }
  });

  io.on("connection", (socket) => {

    socket.on("user_connected", (userId: string) => {
      socket.join("user_" + userId);

      if (!onlineUsers.has(userId)) {
        onlineUsers.set(userId, new Set());
      }
      
      const userSockets = onlineUsers.get(userId)!;
      userSockets.add(socket.id);

      if (userSockets.size === 1) {
        io.emit("user_status_change", { userId, isOnline: true });
      }
    });

    socket.on("check_user_status", (userId: string) => {
      const isOnline = onlineUsers.has(userId) && onlineUsers.get(userId)!.size > 0;
      socket.emit("user_status_result", { userId, isOnline });
    });

    socket.on("check_multiple_users_status", (userIds: string[]) => {
      if (!Array.isArray(userIds)) return;
      
      const statuses: Record<string, boolean> = {};
      userIds.forEach((id) => {
        statuses[id] = onlineUsers.has(id) && onlineUsers.get(id)!.size > 0;
      });
      
      socket.emit("multiple_users_status_result", statuses);
    });

    registerDirectChatHandlers(io, socket);

    socket.on("disconnect", () => {
      
      for (const [userId, socketIds] of onlineUsers.entries()) {
        if (socketIds.has(socket.id)) {
          socketIds.delete(socket.id); 
          
          if (socketIds.size === 0) {
            onlineUsers.delete(userId);
            io.emit("user_status_change", { userId, isOnline: false });
          }
          break;
        }
      }
    });
  });

  httpServer.listen(port, () => {
    console.log(`Next.js App Ready on http://${hostname}:${port}`);
    console.log(`WebSocket Server is securely attached and running`);
  });
});