import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseRawLog, type AgentSession } from "./adapters/index.js";
import { analyzeSessions, type AnalysisOptions, type TokflameReport } from "./analyzer/index.js";

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon",
};

const MAX_UPLOAD_BYTES = 32 * 1024 * 1024; // 32 MB

function resolveWebDistDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  // Built layout: dist/cli.js -> dist/web/
  return path.resolve(here, "web");
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

async function readBody(req: http.IncomingMessage, maxBytes: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Upload exceeds 32 MB limit"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export interface ServerHandle {
  url: string;
  port: number;
  close: () => Promise<void>;
}

function parseOptionsFromUrl(url: URL): AnalysisOptions {
  const ttlRaw = Number(url.searchParams.get("ttlMin"));
  const bloatRaw = Number(url.searchParams.get("bloatKb"));
  return {
    cacheTtlMinutes: Number.isFinite(ttlRaw) && ttlRaw > 0 ? ttlRaw : undefined,
    toolBloatKb: Number.isFinite(bloatRaw) && bloatRaw > 0 ? bloatRaw : undefined,
  };
}

export async function startLocalServer(
  initialReport: TokflameReport,
  preferredPort = 4318,
  rawSessions?: AgentSession[],
): Promise<ServerHandle> {
  const webDir = resolveWebDistDir();
  let currentReport: TokflameReport = initialReport;
  let currentMode: "local" | "demo" | "file" = initialReport.mode;
  let sessionStore: AgentSession[] | null = rawSessions ? [...rawSessions] : null;

  const server = http.createServer(async (req, res) => {
    const method = req.method ?? "GET";
    const parsedUrl = new URL(req.url ?? "/", "http://127.0.0.1");
    const pathname = parsedUrl.pathname;

    if (pathname === "/api/health") {
      sendJson(res, 200, { ok: true, mode: currentReport.mode });
      return;
    }

    if (pathname === "/api/report" && method === "GET") {
      const opts = parseOptionsFromUrl(parsedUrl);
      if (sessionStore && (opts.cacheTtlMinutes !== undefined || opts.toolBloatKb !== undefined)) {
        sendJson(res, 200, analyzeSessions(sessionStore, currentMode, opts));
        return;
      }
      sendJson(res, 200, currentReport);
      return;
    }

    if (pathname === "/api/upload" && method === "POST") {
      try {
        const raw = await readBody(req, MAX_UPLOAD_BYTES);
        const body = JSON.parse(raw) as {
          fileName?: string;
          content?: string;
          ttlMin?: number;
          bloatKb?: number;
        };
        if (!body.content || typeof body.content !== "string") {
          sendJson(res, 400, { error: "Missing JSONL content" });
          return;
        }
        const fileName = (body.fileName ?? "uploaded.jsonl").replace(/[^a-zA-Z0-9._-]/g, "_");
        const parsedSession = parseRawLog(body.content, fileName);
        if (!parsedSession) {
          sendJson(res, 400, {
            error:
              "Could not recognize Claude Code, cc-haha, Codex CLI, Gemini CLI, OpenCode, Cursor, or Antigravity records in this file.",
          });
          return;
        }
        currentMode = "file";
        if (sessionStore) {
          sessionStore = [
            parsedSession,
            ...sessionStore.filter((s) => s.id !== parsedSession.id),
          ];
          const opts: AnalysisOptions = {
            cacheTtlMinutes: body.ttlMin && body.ttlMin > 0 ? body.ttlMin : undefined,
            toolBloatKb: body.bloatKb && body.bloatKb > 0 ? body.bloatKb : undefined,
          };
          currentReport = analyzeSessions(sessionStore, currentMode, opts);
          sendJson(res, 200, currentReport);
          return;
        }
        const uploadedReport = analyzeSessions([parsedSession], currentMode);
        const analyzed = uploadedReport.sessions[0]!;
        const sessions = [analyzed, ...currentReport.sessions.filter((s) => s.id !== analyzed.id)];
        const totalCostUsd = sessions.reduce((s, r) => s + r.totalCostUsd, 0);
        const totalRecoverableWasteUsd = sessions.reduce((s, r) => s + r.recoverableWasteUsd, 0);
        const totalCacheSavingsUsd = sessions.reduce((s, r) => s + r.cacheSavingsUsd, 0);
        const totalTokens = sessions.reduce((s, r) => s + r.totalTokens, 0);
        const totalContext = sessions.reduce(
          (s, r) => s + r.totalInputTokens + r.totalCacheWriteTokens + r.totalCacheReadTokens,
          0,
        );
        const totalCacheRead = sessions.reduce((s, r) => s + r.totalCacheReadTokens, 0);

        currentReport = {
          ...currentReport,
          mode: "file",
          generatedAt: Date.now(),
          sessionCount: sessions.length,
          totalCostUsd,
          totalRecoverableWasteUsd,
          totalCacheSavingsUsd,
          totalTokens,
          averageCacheHitRate: totalContext > 0 ? totalCacheRead / totalContext : 0,
          sessions,
        };
        sendJson(res, 200, currentReport);
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : "Failed to parse uploaded log",
        });
      }
      return;
    }

    // Serve static frontend files strictly within dist/web
    const relPath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const candidate = path.resolve(webDir, relPath);
    if (!candidate.startsWith(webDir)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }

    try {
      const data = await fs.readFile(candidate);
      const ext = path.extname(candidate);
      res.writeHead(200, {
        "Content-Type": MIME_TYPES[ext] ?? "application/octet-stream",
      });
      res.end(data);
    } catch {
      // SPA fallback to index.html
      try {
        const indexHtml = await fs.readFile(path.join(webDir, "index.html"));
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(indexHtml);
      } catch {
        res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("tokflame web bundle not built. Run `npm run build` first.");
      }
    }
  });

  // Bind strictly to 127.0.0.1 (never expose local logs to LAN)
  const port = await new Promise<number>((resolve, reject) => {
    const onError = (err: NodeJS.ErrnoException) => {
      if (err.code === "EADDRINUSE" && preferredPort !== 0) {
        server.removeListener("error", onError);
        server.listen(0, "127.0.0.1", () => {
          const addr = server.address();
          resolve(typeof addr === "object" && addr ? addr.port : preferredPort);
        });
      } else {
        reject(err);
      }
    };
    server.once("error", onError);
    server.listen(preferredPort, "127.0.0.1", () => {
      server.removeListener("error", onError);
      const addr = server.address();
      resolve(typeof addr === "object" && addr ? addr.port : preferredPort);
    });
  });

  return {
    url: `http://127.0.0.1:${port}`,
    port,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
