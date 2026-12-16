// vite.config.ts
// Includes a zero-dependency in-memory WebRTC signaling middleware (/api/signal/*)
// so invite-code P2P matchmaking works immediately under `npm run dev` with no
// separate signaling server process required.

import { defineConfig, type Plugin } from "vite";
import type { IncomingMessage, ServerResponse } from "node:http";

interface Room {
  hostRes: ServerResponse | null;
  guestRes: ServerResponse | null;
  /** Messages queued before the target peer opens its SSE stream. */
  forHost: string[];
  forGuest: string[];
  createdAt: number;
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk: Buffer) => {
      data += chunk.toString("utf8");
    });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

function webrtcSignalPlugin(): Plugin {
  const rooms = new Map<string, Room>();

  const getOrCreate = (code: string): Room => {
    let r = rooms.get(code);
    if (!r) {
      r = { hostRes: null, guestRes: null, forHost: [], forGuest: [], createdAt: Date.now() };
      rooms.set(code, r);
    }
    return r;
  };

  const pushTo = (room: Room, target: "host" | "guest", payload: string): void => {
    const res = target === "host" ? room.hostRes : room.guestRes;
    if (res && !res.writableEnded) {
      res.write(`data: ${payload}\n\n`);
    } else {
      (target === "host" ? room.forHost : room.forGuest).push(payload);
    }
  };

  return {
    name: "vexel-webrtc-signal",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? "/", "http://localhost");
        if (!url.pathname.startsWith("/api/signal/")) {
          next();
          return;
        }

        if (url.pathname === "/api/signal/events" && req.method === "GET") {
          const code = (url.searchParams.get("code") ?? "").trim().toUpperCase();
          const role = url.searchParams.get("role") === "guest" ? "guest" : "host";
          if (!code) {
            res.statusCode = 400;
            res.end("Missing code");
            return;
          }

          res.writeHead(200, {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache",
            Connection: "keep-alive",
          });
          res.write(": connected\n\n");

          const room = getOrCreate(code);
          if (role === "host") {
            room.hostRes = res;
            for (const msg of room.forHost) res.write(`data: ${msg}\n\n`);
            room.forHost.length = 0;
          } else {
            room.guestRes = res;
            for (const msg of room.forGuest) res.write(`data: ${msg}\n\n`);
            room.forGuest.length = 0;
          }

          req.on("close", () => {
            if (role === "host" && room.hostRes === res) room.hostRes = null;
            if (role === "guest" && room.guestRes === res) room.guestRes = null;
            if (!room.hostRes && !room.guestRes && Date.now() - room.createdAt > 60_000) {
              rooms.delete(code);
            }
          });
          return;
        }

        if (url.pathname === "/api/signal/send" && req.method === "POST") {
          try {
            const raw = await readBody(req);
            const msg = JSON.parse(raw) as { code?: string; from?: "host" | "guest" };
            const code = (msg.code ?? "").trim().toUpperCase();
            if (!code || (msg.from !== "host" && msg.from !== "guest")) {
              res.statusCode = 400;
              res.end("Invalid signal payload");
              return;
            }
            const room = getOrCreate(code);
            const target = msg.from === "host" ? "guest" : "host";
            pushTo(room, target, raw);
            res.statusCode = 200;
            res.end("ok");
          } catch {
            res.statusCode = 400;
            res.end("Bad JSON");
          }
          return;
        }

        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [webrtcSignalPlugin()],
});
