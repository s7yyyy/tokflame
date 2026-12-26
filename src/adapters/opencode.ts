import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AgentSession, AgentTurn, LogAdapter, ToolInvocation } from "./types.js";

interface OpenCodeMessageRaw {
  id?: string;
  sessionID?: string;
  sessionId?: string;
  role?: string;
  parentID?: string;
  time?: { created?: number; completed?: number };
  timestamp?: string | number;
  modelID?: string;
  providerID?: string;
  model?: string | { providerID?: string; id?: string; modelID?: string };
  tokens?: {
    input?: number;
    output?: number;
    reasoning?: number;
    cache?: { read?: number; write?: number };
  };
  parts?: OpenCodePartRaw[];
  content?: string;
  summary?: boolean;
}

interface OpenCodePartRaw {
  id?: string;
  type?: string; // "text" | "tool" | "reasoning" | "compaction" | "patch" | "step-finish"
  text?: string;
  tool?: string;
  name?: string;
  callID?: string;
  state?: {
    status?: string;
    input?: Record<string, unknown>;
    output?: unknown;
    error?: unknown;
  };
}

interface OpenCodeExportRaw {
  info?: {
    id?: string;
    title?: string;
    directory?: string;
    parentID?: string;
  };
  session?: {
    id?: string;
    title?: string;
    directory?: string;
  };
  messages?: OpenCodeMessageRaw[];
}

const MCP_RE = /^mcp__([^_]+(?:_[^_]+)*)__(.+)$/;

function parseTs(ts: string | number | undefined, fallback: number): number {
  if (typeof ts === "number" && Number.isFinite(ts)) return ts > 1e12 ? ts : ts * 1000;
  if (typeof ts === "string") {
    const p = Date.parse(ts);
    if (!Number.isNaN(p)) return p;
  }
  return fallback;
}

function byteLen(val: unknown): number {
  if (val == null) return 0;
  if (typeof val === "string") return Buffer.byteLength(val, "utf8");
  try {
    return Buffer.byteLength(JSON.stringify(val), "utf8");
  } catch {
    return 0;
  }
}

function resolveModel(msg: OpenCodeMessageRaw): string {
  if (typeof msg.model === "string" && msg.model) return msg.model;
  if (msg.model && typeof msg.model === "object") {
    const id = msg.model.id ?? msg.model.modelID;
    if (id) return id;
  }
  if (msg.modelID) return msg.modelID;
  return "claude-sonnet-4-6";
}

function extractPartsTools(parts: OpenCodePartRaw[] | undefined, turnIdx: number): {
  tools: ToolInvocation[];
  hasCompaction: boolean;
  textPreview?: string;
} {
  const tools: ToolInvocation[] = [];
  let hasCompaction = false;
  let textPreview: string | undefined;

  if (!Array.isArray(parts)) return { tools, hasCompaction };

  for (const part of parts) {
    if (part.type === "compaction") {
      hasCompaction = true;
      continue;
    }
    if (part.type === "text" && part.text && !textPreview) {
      const compact = part.text.replace(/\s+/g, " ").trim();
      if (compact) textPreview = compact.length > 88 ? `${compact.slice(0, 85)}...` : compact;
      continue;
    }
    if (part.type === "tool") {
      const name = part.tool ?? part.name ?? "tool";
      const mcpMatch = MCP_RE.exec(name);
      const input = part.state?.input;
      const cand =
        input?.filePath ?? input?.file_path ?? input?.path ?? input?.command ?? input?.pattern;
      const target =
        typeof cand === "string" ? cand.replace(/\s+/g, " ").trim().slice(0, 90) : undefined;
      const outBytes = byteLen(part.state?.output ?? part.state?.error);
      const isErr = part.state?.status === "error" || Boolean(part.state?.error);
      const errStr =
        typeof part.state?.error === "string"
          ? part.state.error
          : part.state?.error != null
            ? JSON.stringify(part.state.error)
            : undefined;

      tools.push({
        id: part.callID ?? part.id ?? `oc-tool-${turnIdx}-${tools.length}`,
        name,
        mcpServer: mcpMatch?.[1],
        target,
        inputBytes: byteLen(input),
        outputBytes: outBytes,
        outputTokensEst: Math.ceil(outBytes / 4),
        isError: isErr,
        errorSnippet: errStr ? errStr.replace(/\s+/g, " ").trim().slice(0, 90) : undefined,
      });
    }
  }

  return { tools, hasCompaction, textPreview };
}

function buildSessionFromMessages(
  sessionId: string,
  project: string,
  filePath: string,
  messages: OpenCodeMessageRaw[],
): AgentSession | null {
  const turns: AgentTurn[] = [];
  let lastUserPrompt: string | undefined;
  let pendingCompaction = false;
  let fallbackTs = Date.now() - messages.length * 10_000;

  for (const msg of messages) {
    const partInfo = extractPartsTools(msg.parts, turns.length + 1);
    if (partInfo.hasCompaction || msg.summary) {
      pendingCompaction = true;
    }

    if (msg.role === "user") {
      const preview =
        partInfo.textPreview ??
        (typeof msg.content === "string" ? msg.content.replace(/\s+/g, " ").trim().slice(0, 88) : undefined);
      if (preview && !partInfo.hasCompaction) lastUserPrompt = preview;
      continue;
    }

    if (msg.role !== "assistant" || !msg.tokens) continue;

    const input = Math.max(0, msg.tokens.input ?? 0);
    const cacheRead = Math.max(0, msg.tokens.cache?.read ?? 0);
    const cacheWrite = Math.max(0, msg.tokens.cache?.write ?? 0);
    const output = Math.max(0, msg.tokens.output ?? 0);
    const reasoning = Math.max(0, msg.tokens.reasoning ?? 0);
    if (input + cacheRead + cacheWrite + output === 0) continue;

    const ts = parseTs(msg.time?.created ?? msg.timestamp, fallbackTs);
    const completed = msg.time?.completed ? parseTs(msg.time.completed, ts + 4_000) : undefined;
    fallbackTs = (completed ?? ts) + 3_000;

    const isSub = Boolean(msg.parentID && msg.parentID !== sessionId);
    turns.push({
      id: msg.id ?? `oc-turn-${turns.length + 1}`,
      index: turns.length + 1,
      timestamp: ts,
      durationMs: completed && completed > ts ? completed - ts : undefined,
      model: resolveModel(msg),
      agentName: isSub ? `subagent:${msg.parentID!.slice(0, 8)}` : "main",
      isSubagent: isSub,
      parentTurnId: msg.parentID,
      promptPreview: lastUserPrompt,
      usage: {
        inputTokens: input,
        cacheCreationTokens: cacheWrite,
        cacheReadTokens: cacheRead,
        outputTokens: output + (reasoning > output ? 0 : 0),
        reasoningTokens: reasoning > 0 ? reasoning : undefined,
      },
      tools: partInfo.tools,
      isCompaction: pendingCompaction || undefined,
    });
    pendingCompaction = false;
  }

  if (turns.length === 0) return null;

  for (let i = 0; i < turns.length; i++) {
    const curr = turns[i]!;
    if (curr.durationMs == null) {
      const next = turns[i + 1];
      curr.durationMs =
        next && next.timestamp >= curr.timestamp
          ? Math.min(next.timestamp - curr.timestamp, 30 * 60_000)
          : 5_000;
    }
  }

  return {
    id: sessionId,
    agent: "opencode",
    project,
    filePath,
    startedAt: turns[0]!.timestamp,
    endedAt: turns[turns.length - 1]!.timestamp + (turns[turns.length - 1]!.durationMs ?? 0),
    turns,
  };
}

function getOpenCodeDataDirs(): string[] {
  const dirs: string[] = [];
  if (process.env.OPENCODE_DATA) dirs.push(process.env.OPENCODE_DATA);
  if (process.env.XDG_DATA_HOME) dirs.push(path.join(process.env.XDG_DATA_HOME, "opencode"));
  if (process.env.LOCALAPPDATA) dirs.push(path.join(process.env.LOCALAPPDATA, "opencode"));
  dirs.push(path.join(os.homedir(), ".local", "share", "opencode"));
  return Array.from(new Set(dirs));
}

async function loadFromSqlite(dbPath: string, limit: number): Promise<AgentSession[]> {
  try {
    await fs.access(dbPath);
  } catch {
    return [];
  }

  // Use Node's built-in node:sqlite (Node >= 22.5) with zero external dependencies
  let DatabaseSync: new (path: string, opts?: { readOnly?: boolean }) => {
    prepare(sql: string): { all(...args: unknown[]): Array<Record<string, unknown>> };
    close(): void;
  };
  try {
    const mod = (await import("node:sqlite")) as unknown as {
      DatabaseSync: typeof DatabaseSync;
    };
    DatabaseSync = mod.DatabaseSync;
  } catch {
    return [];
  }

  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const sessionRows = db
      .prepare("SELECT id, title, directory FROM session ORDER BY time_updated DESC LIMIT ?")
      .all(limit);

    const sessions: AgentSession[] = [];
    for (const sRow of sessionRows) {
      const sid = String(sRow.id ?? "");
      if (!sid) continue;
      const msgRows = db
        .prepare("SELECT id, data FROM message WHERE session_id = ? ORDER BY time_created ASC")
        .all(sid);
      const partRows = db
        .prepare("SELECT message_id, data FROM part WHERE session_id = ? ORDER BY time_created ASC")
        .all(sid);

      const partsByMsg = new Map<string, OpenCodePartRaw[]>();
      for (const pRow of partRows) {
        const mid = String(pRow.message_id ?? "");
        if (!mid || typeof pRow.data !== "string") continue;
        try {
          const parsedPart = JSON.parse(pRow.data) as OpenCodePartRaw;
          const list = partsByMsg.get(mid) ?? [];
          list.push(parsedPart);
          partsByMsg.set(mid, list);
        } catch {
          // skip invalid JSON
        }
      }

      const messages: OpenCodeMessageRaw[] = [];
      for (const mRow of msgRows) {
        if (typeof mRow.data !== "string") continue;
        try {
          const parsedMsg = JSON.parse(mRow.data) as OpenCodeMessageRaw;
          const mid = String(mRow.id ?? parsedMsg.id ?? "");
          parsedMsg.id = mid;
          parsedMsg.parts = partsByMsg.get(mid) ?? parsedMsg.parts;
          messages.push(parsedMsg);
        } catch {
          // skip
        }
      }

      const dir = typeof sRow.directory === "string" ? sRow.directory : "";
      const proj = dir ? path.basename(dir) : String(sRow.title ?? "opencode-session").slice(0, 32);
      const session = buildSessionFromMessages(sid, proj, `${dbPath}#${sid}`, messages);
      if (session) sessions.push(session);
    }
    return sessions;
  } catch {
    return [];
  } finally {
    try {
      db?.close();
    } catch {
      // ignore
    }
  }
}

async function loadFromLegacyStorage(dataDir: string, limit: number): Promise<AgentSession[]> {
  const msgRoot = path.join(dataDir, "storage", "message");
  const partRoot = path.join(dataDir, "storage", "part");
  let sessionDirs;
  try {
    sessionDirs = await fs.readdir(msgRoot, { withFileTypes: true });
  } catch {
    return [];
  }

  const sessions: AgentSession[] = [];
  for (const sDir of sessionDirs.slice(0, limit)) {
    if (!sDir.isDirectory()) continue;
    const sid = sDir.name;
    const dirPath = path.join(msgRoot, sid);
    let files;
    try {
      files = await fs.readdir(dirPath);
    } catch {
      continue;
    }

    const messages: OpenCodeMessageRaw[] = [];
    for (const file of files.filter((f) => f.endsWith(".json")).sort()) {
      try {
        const raw = await fs.readFile(path.join(dirPath, file), "utf8");
        const msg = JSON.parse(raw) as OpenCodeMessageRaw;
        if (msg.id) {
          const pDir = path.join(partRoot, msg.id);
          try {
            const partFiles = await fs.readdir(pDir);
            const parts: OpenCodePartRaw[] = [];
            for (const pf of partFiles.filter((f) => f.endsWith(".json")).sort()) {
              const pRaw = await fs.readFile(path.join(pDir, pf), "utf8");
              parts.push(JSON.parse(pRaw) as OpenCodePartRaw);
            }
            msg.parts = parts;
          } catch {
            // no parts dir
          }
        }
        messages.push(msg);
      } catch {
        // skip
      }
    }

    const session = buildSessionFromMessages(sid, `opencode-${sid.slice(0, 8)}`, dirPath, messages);
    if (session) sessions.push(session);
  }
  return sessions;
}

export class OpenCodeAdapter implements LogAdapter {
  readonly id = "opencode" as const;
  readonly displayName = "OpenCode";

  async discoverFiles(): Promise<string[]> {
    // OpenCode persists primarily via SQLite or multi-file storage trees; handled by discoverSessions
    return [];
  }

  async discoverSessions(limit: number): Promise<AgentSession[]> {
    const found: AgentSession[] = [];
    const seen = new Set<string>();

    if (process.env.OPENCODE_DB) {
      for (const s of await loadFromSqlite(process.env.OPENCODE_DB, limit)) {
        if (!seen.has(s.id)) {
          seen.add(s.id);
          found.push(s);
        }
      }
    }

    for (const dir of getOpenCodeDataDirs()) {
      const dbSessions = await loadFromSqlite(path.join(dir, "opencode.db"), limit);
      for (const s of dbSessions) {
        if (!seen.has(s.id)) {
          seen.add(s.id);
          found.push(s);
        }
      }
      const legacySessions = await loadFromLegacyStorage(dir, limit);
      for (const s of legacySessions) {
        if (!seen.has(s.id)) {
          seen.add(s.id);
          found.push(s);
        }
      }
    }

    return found.slice(0, limit);
  }

  canParse(sampleContent: string, filePath?: string): boolean {
    if (filePath && filePath.toLowerCase().includes("opencode")) return true;
    return (
      sampleContent.includes('"providerID"') ||
      (sampleContent.includes('"tokens"') &&
        sampleContent.includes('"cache"') &&
        (sampleContent.includes('"read"') || sampleContent.includes('"write"')))
    );
  }

  parseContent(content: string, filePath: string): AgentSession | null {
    const trimmed = content.trim();
    if (!trimmed) return null;

    let sessionId = path.basename(filePath, path.extname(filePath));
    let project = "opencode-project";
    let messages: OpenCodeMessageRaw[] = [];

    // 1) Exported OpenCode session JSON ({ info, messages } or array of messages)
    if ((trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
      try {
        const parsed = JSON.parse(trimmed) as OpenCodeExportRaw | OpenCodeMessageRaw[];
        if (Array.isArray(parsed)) {
          messages = parsed;
        } else if (Array.isArray(parsed.messages)) {
          const meta = parsed.info ?? parsed.session;
          if (meta?.id) sessionId = meta.id;
          if (meta?.directory) project = path.basename(meta.directory) || project;
          else if (meta?.title) project = meta.title.slice(0, 32);
          messages = parsed.messages;
        }
      } catch {
        // Fall through to JSONL
      }
    }

    // 2) JSONL stream of OpenCode message records
    if (messages.length === 0) {
      for (const line of trimmed.split(/\r?\n/)) {
        const l = line.trim();
        if (!l) continue;
        try {
          const rec = JSON.parse(l) as OpenCodeMessageRaw;
          if (rec.sessionID || rec.sessionId) {
            sessionId = rec.sessionID ?? rec.sessionId ?? sessionId;
          }
          messages.push(rec);
        } catch {
          // skip
        }
      }
    }

    if (messages.length === 0) return null;
    return buildSessionFromMessages(sessionId, project, filePath, messages);
  }
}
