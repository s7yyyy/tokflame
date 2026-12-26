import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AgentSession, AgentTurn, LogAdapter, ToolInvocation } from "./types.js";

interface GeminiToolCallRaw {
  id?: string;
  name?: string;
  args?: Record<string, unknown>;
  result?: unknown;
  status?: string;
  error?: unknown;
}

interface GeminiMessageRaw {
  id?: string;
  type?: string; // "user" | "gemini" | "session_metadata" | "message_update" | "info"
  timestamp?: string | number;
  model?: string;
  content?: unknown;
  kind?: string; // "main" | "subagent"
  agentName?: string;
  thoughts?: Array<{ subject?: string; description?: string }> | string;
  toolCalls?: GeminiToolCallRaw[];
  tokens?: {
    input?: number;
    output?: number;
    cached?: number;
    thoughts?: number;
    tool?: number;
    total?: number;
  };
  // session_metadata fields when JSONL
  sessionId?: string;
  projectHash?: string;
  startTime?: string | number;
}

interface GeminiLegacySessionRaw {
  sessionId?: string;
  projectHash?: string;
  kind?: string;
  startTime?: string | number;
  lastUpdated?: string | number;
  messages?: GeminiMessageRaw[];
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

function extractPreview(content: unknown): string | undefined {
  if (typeof content === "string") {
    const t = content.replace(/\s+/g, " ").trim();
    return t ? (t.length > 88 ? `${t.slice(0, 85)}...` : t) : undefined;
  }
  if (Array.isArray(content)) {
    for (const part of content) {
      if (typeof part === "string" && part.trim()) return part.trim().slice(0, 88);
      if (part && typeof part === "object" && typeof (part as { text?: string }).text === "string") {
        return (part as { text: string }).text.replace(/\s+/g, " ").trim().slice(0, 88);
      }
    }
  }
  return undefined;
}

function extractToolTarget(args: Record<string, unknown> | undefined): string | undefined {
  if (!args) return undefined;
  const cand =
    args.file_path ?? args.path ?? args.absolute_path ?? args.command ?? args.pattern ?? args.query ?? args.url;
  if (typeof cand === "string" && cand.trim()) {
    const compact = cand.replace(/\s+/g, " ").trim();
    return compact.length > 90 ? `${compact.slice(0, 87)}...` : compact;
  }
  return undefined;
}

function mapToolCalls(rawCalls: GeminiToolCallRaw[] | undefined, turnIdx: number): ToolInvocation[] {
  if (!Array.isArray(rawCalls)) return [];
  return rawCalls.map((tc, idx) => {
    const name = tc.name ?? "tool";
    const mcpMatch = MCP_RE.exec(name);
    const outBytes = byteLen(tc.result ?? tc.error);
    const resultStr =
      typeof tc.result === "string" ? tc.result : tc.result != null ? JSON.stringify(tc.result) : "";
    const isErr =
      tc.status === "error" ||
      tc.status === "failed" ||
      Boolean(tc.error) ||
      /\b(error:|failed|exit code [1-9]|exception)\b/i.test(resultStr);

    return {
      id: tc.id ?? `gtool-${turnIdx}-${idx}`,
      name,
      mcpServer: mcpMatch?.[1],
      target: extractToolTarget(tc.args),
      inputBytes: byteLen(tc.args),
      outputBytes: outBytes,
      outputTokensEst: Math.ceil(outBytes / 4),
      isError: isErr,
      errorSnippet: isErr
        ? (typeof tc.error === "string" ? tc.error : resultStr).replace(/\s+/g, " ").trim().slice(0, 90)
        : undefined,
    };
  });
}

async function discoverGeminiChats(): Promise<string[]> {
  const base = path.join(os.homedir(), ".gemini", "tmp");
  const files: string[] = [];
  let projects;
  try {
    projects = await fs.readdir(base, { withFileTypes: true });
  } catch {
    return files;
  }
  for (const proj of projects) {
    if (!proj.isDirectory()) continue;
    const chatsDir = path.join(base, proj.name, "chats");
    let entries;
    try {
      entries = await fs.readdir(chatsDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (
        entry.isFile() &&
        entry.name.startsWith("session-") &&
        (entry.name.endsWith(".jsonl") || entry.name.endsWith(".json"))
      ) {
        files.push(path.join(chatsDir, entry.name));
      }
    }
  }
  return files;
}

export class GeminiCliAdapter implements LogAdapter {
  readonly id = "gemini-cli" as const;
  readonly displayName = "Gemini CLI";

  async discoverFiles(): Promise<string[]> {
    return discoverGeminiChats();
  }

  canParse(sampleContent: string, filePath?: string): boolean {
    const normalizedPath = filePath?.replace(/\\/g, "/").toLowerCase() ?? "";
    if (normalizedPath.includes("/.gemini/tmp/") && normalizedPath.includes("/chats/")) {
      return true;
    }
    return (
      sampleContent.includes('"projectHash"') ||
      sampleContent.includes('"session_metadata"') ||
      (sampleContent.includes('"type":"gemini"') || sampleContent.includes('"type": "gemini"')) ||
      (sampleContent.includes('"toolCalls"') && sampleContent.includes('"cached"'))
    );
  }

  parseContent(content: string, filePath: string): AgentSession | null {
    const trimmed = content.trim();
    if (!trimmed) return null;

    let sessionId = path.basename(filePath, path.extname(filePath));
    let project = "gemini-workspace";
    let sessionIsSubagent = false;
    let messages: GeminiMessageRaw[] = [];

    // 1) Try legacy monolithic JSON (`session-*.json`)
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      try {
        const parsed = JSON.parse(trimmed) as GeminiLegacySessionRaw;
        if (Array.isArray(parsed.messages)) {
          if (parsed.sessionId) sessionId = parsed.sessionId;
          if (parsed.projectHash) project = `gemini-${parsed.projectHash.slice(0, 8)}`;
          if (parsed.kind === "subagent") sessionIsSubagent = true;
          messages = parsed.messages;
        }
      } catch {
        // Fall through to JSONL parsing
      }
    }

    // 2) Current append-only JSONL (`session-*.jsonl`)
    if (messages.length === 0) {
      const msgOrder: string[] = [];
      const msgById = new Map<string, GeminiMessageRaw>();

      for (const line of trimmed.split(/\r?\n/)) {
        const l = line.trim();
        if (!l) continue;
        let rec: GeminiMessageRaw;
        try {
          rec = JSON.parse(l) as GeminiMessageRaw;
        } catch {
          continue;
        }

        if (rec.type === "session_metadata") {
          if (rec.sessionId) sessionId = rec.sessionId;
          if (rec.projectHash) project = `gemini-${rec.projectHash.slice(0, 8)}`;
          if (rec.kind === "subagent") sessionIsSubagent = true;
          continue;
        }

        if (rec.type === "message_update" && rec.id) {
          const prev = msgById.get(rec.id);
          if (prev) {
            msgById.set(rec.id, {
              ...prev,
              ...rec,
              type: prev.type,
              tokens: rec.tokens ?? prev.tokens,
              toolCalls: rec.toolCalls ?? prev.toolCalls,
            });
          }
          continue;
        }

        const key = rec.id ?? `gmsg-${msgOrder.length}`;
        if (!msgById.has(key)) msgOrder.push(key);
        msgById.set(key, rec);
      }

      messages = msgOrder.map((k) => msgById.get(k)!);
    }

    if (messages.length === 0) return null;

    // Infer nicer project name from path if available
    const pathParts = filePath.replace(/\\/g, "/").split("/");
    const chatsIdx = pathParts.lastIndexOf("chats");
    if (chatsIdx > 0 && project === "gemini-workspace") {
      const parent = pathParts[chatsIdx - 1];
      if (parent) project = parent.length > 16 ? `gemini-${parent.slice(0, 8)}` : parent;
    }

    const turns: AgentTurn[] = [];
    let lastUserPrompt: string | undefined;
    let fallbackTs = Date.now() - messages.length * 12_000;

    for (const msg of messages) {
      if (msg.type === "user") {
        lastUserPrompt = extractPreview(msg.content) ?? lastUserPrompt;
        continue;
      }
      if (msg.type !== "gemini" && msg.type !== "assistant") continue;
      if (!msg.tokens) continue;

      const rawInput = Math.max(0, msg.tokens.input ?? 0);
      const cached = Math.max(0, msg.tokens.cached ?? 0);
      const output = Math.max(0, msg.tokens.output ?? 0);
      const thoughts = Math.max(0, msg.tokens.thoughts ?? 0);
      const toolTok = Math.max(0, msg.tokens.tool ?? 0);

      // Gemini CLI reports `cached` as cached prompt tokens (subset of input when input >= cached)
      const uncachedInput = rawInput >= cached ? rawInput - cached : rawInput;
      const totalOutput = output + thoughts;

      if (uncachedInput + cached + totalOutput === 0) continue;

      const ts = parseTs(msg.timestamp, fallbackTs);
      fallbackTs = ts + 6_000;

      const isSub = sessionIsSubagent || msg.kind === "subagent" || Boolean(msg.agentName);
      const agentName = isSub ? `subagent:${msg.agentName ?? "worker"}` : "main";

      turns.push({
        id: msg.id ?? `gemini-turn-${turns.length + 1}`,
        index: turns.length + 1,
        timestamp: ts,
        model: msg.model ?? "gemini-2.5-pro",
        agentName,
        isSubagent: isSub,
        promptPreview: lastUserPrompt,
        usage: {
          inputTokens: uncachedInput + toolTok,
          cacheCreationTokens: 0,
          cacheReadTokens: cached,
          outputTokens: totalOutput,
          reasoningTokens: thoughts > 0 ? thoughts : undefined,
        },
        tools: mapToolCalls(msg.toolCalls, turns.length + 1),
      });
    }

    if (turns.length === 0) return null;

    for (let i = 0; i < turns.length; i++) {
      const curr = turns[i]!;
      const next = turns[i + 1];
      curr.durationMs =
        next && next.timestamp >= curr.timestamp
          ? Math.min(next.timestamp - curr.timestamp, 30 * 60_000)
          : 5_000;
    }

    return {
      id: sessionId,
      agent: "gemini-cli",
      project,
      filePath,
      startedAt: turns[0]!.timestamp,
      endedAt: turns[turns.length - 1]!.timestamp + (turns[turns.length - 1]!.durationMs ?? 0),
      turns,
    };
  }
}
