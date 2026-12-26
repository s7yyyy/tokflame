import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AgentSession, AgentTurn, LogAdapter, ToolInvocation } from "./types.js";

interface TraceBodySnapshotRaw {
  contentType?: string;
  bytes?: number;
  sha256?: string;
  preview?: string;
  truncated?: boolean;
}

interface TraceCallRecordRaw {
  id?: string;
  sessionId?: string;
  source?: string; // "anthropic" | "proxy"
  querySource?: string;
  agentId?: string;
  provider?: {
    id?: string | null;
    name?: string;
    format?: string;
  };
  model?: string;
  status?: string; // "pending" | "ok" | "error"
  startedAt?: string | number;
  completedAt?: string | number;
  durationMs?: number;
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    cacheReadInputTokens?: number;
    cacheCreationInputTokens?: number;
  };
  metadata?: Record<string, unknown>;
  request?: {
    method?: string;
    url?: string;
    body?: TraceBodySnapshotRaw;
    semantic?: {
      version?: number;
      request?: Record<string, unknown>;
    };
  };
  response?: {
    status?: number;
    body?: TraceBodySnapshotRaw;
  };
  error?: {
    name?: string;
    message?: string;
    code?: string;
  };
}

interface TraceFileEntryRaw {
  type?: string; // "call" | "event"
  record?: TraceCallRecordRaw;
  event?: {
    phase?: string;
    title?: string;
    message?: string;
  };
  // Flat TraceCallRecord shape
  id?: string;
  sessionId?: string;
  source?: string;
  startedAt?: string | number;
  usage?: TraceCallRecordRaw["usage"];
  request?: TraceCallRecordRaw["request"];
}

interface TraceSessionExportRaw {
  sessionId?: string;
  session?: {
    id?: string;
    title?: string;
    projectPath?: string;
    workDir?: string | null;
  } | null;
  calls?: TraceCallRecordRaw[];
}

function parseTs(ts: string | number | undefined, fallback: number): number {
  if (typeof ts === "number" && Number.isFinite(ts)) return ts > 1e12 ? ts : ts * 1000;
  if (typeof ts === "string") {
    const p = Date.parse(ts);
    if (!Number.isNaN(p)) return p;
  }
  return fallback;
}

function getTraceStorageDirs(): string[] {
  const dirs: string[] = [];
  if (process.env.CC_HAHA_TRACE_DIR?.trim()) {
    dirs.push(path.resolve(process.env.CC_HAHA_TRACE_DIR.trim()));
  }
  const claudeHome = process.env.CLAUDE_CONFIG_DIR?.trim()
    ? path.resolve(process.env.CLAUDE_CONFIG_DIR.trim())
    : path.join(os.homedir(), ".claude");
  dirs.push(path.join(claudeHome, "cc-haha", "traces"));
  return Array.from(new Set(dirs));
}

async function discoverTraceFiles(): Promise<string[]> {
  const found: string[] = [];
  for (const dir of getTraceStorageDirs()) {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.isFile() && (entry.name.endsWith(".jsonl") || entry.name.endsWith(".json"))) {
        found.push(path.join(dir, entry.name));
      }
    }
  }
  return found;
}

function extractPromptFromRequest(call: TraceCallRecordRaw): string | undefined {
  const semReq = call.request?.semantic?.request;
  if (semReq && Array.isArray(semReq.messages)) {
    for (let i = semReq.messages.length - 1; i >= 0; i--) {
      const m = semReq.messages[i] as { role?: string; content?: unknown } | undefined;
      if (m?.role === "user") {
        if (typeof m.content === "string" && m.content.trim()) {
          return m.content.replace(/\s+/g, " ").trim().slice(0, 88);
        }
        if (Array.isArray(m.content)) {
          for (const b of m.content) {
            if (b && typeof b === "object" && typeof (b as { text?: string }).text === "string") {
              const t = (b as { text: string }).text.replace(/\s+/g, " ").trim();
              if (t) return t.slice(0, 88);
            }
          }
        }
      }
    }
  }
  const providerName = call.provider?.name;
  const querySrc = call.querySource;
  if (querySrc || providerName) {
    return [providerName, querySrc].filter(Boolean).join(" · ");
  }
  return undefined;
}

function buildToolsFromCall(call: TraceCallRecordRaw, idx: number): ToolInvocation[] {
  const tools: ToolInvocation[] = [];
  const reqBytes = call.request?.body?.bytes ?? 0;
  const respBytes = call.response?.body?.bytes ?? 0;
  const isError =
    call.status === "error" ||
    Boolean(call.error) ||
    (typeof call.response?.status === "number" && call.response.status >= 400);

  // Extract tool calls if present in response preview JSON, otherwise represent the API wire call
  const preview = call.response?.body?.preview;
  if (preview && preview.includes('"tool_use"')) {
    try {
      const parsed = JSON.parse(preview) as {
        content?: Array<{ type?: string; id?: string; name?: string; input?: unknown }>;
      };
      if (Array.isArray(parsed.content)) {
        for (const block of parsed.content) {
          if (block?.type === "tool_use" && block.name) {
            const mcpMatch = /^mcp__([^_]+(?:_[^_]+)*)__(.+)$/.exec(block.name);
            const inBytes = block.input ? Buffer.byteLength(JSON.stringify(block.input), "utf8") : 0;
            tools.push({
              id: block.id ?? `cchaha-tool-${idx}-${tools.length}`,
              name: block.name,
              mcpServer: mcpMatch?.[1],
              inputBytes: inBytes,
              outputBytes: 0,
              outputTokensEst: 0,
              isError,
              errorSnippet: isError ? call.error?.message?.slice(0, 90) : undefined,
            });
          }
        }
      }
    } catch {
      // Truncated preview JSON is expected for large responses
    }
  }

  // Always expose error wire calls so retry-loop detector catches API/proxy failure streaks
  if (tools.length === 0 && (isError || respBytes >= 16_000)) {
    const label = call.provider?.name
      ? `api:${call.provider.name}`
      : call.source === "proxy"
        ? "proxy_api"
        : "anthropic_api";
    tools.push({
      id: `cchaha-wire-${call.id ?? idx}`,
      name: label,
      target: call.request?.url ? call.request.url.replace(/^https?:\/\//, "").slice(0, 72) : undefined,
      inputBytes: reqBytes,
      outputBytes: respBytes,
      outputTokensEst: Math.ceil(respBytes / 4),
      isError,
      errorSnippet: isError
        ? (call.error?.message ?? `HTTP ${call.response?.status ?? "error"}`).slice(0, 90)
        : undefined,
    });
  }

  return tools;
}

export class CcHahaAdapter implements LogAdapter {
  readonly id = "cc-haha" as const;
  readonly displayName = "cc-haha";

  async discoverFiles(): Promise<string[]> {
    return discoverTraceFiles();
  }

  canParse(sampleContent: string, filePath?: string): boolean {
    const norm = filePath?.replace(/\\/g, "/").toLowerCase() ?? "";
    if (norm.includes("/cc-haha/traces/")) return true;
    return (
      sampleContent.includes('"cacheCreationInputTokens"') ||
      sampleContent.includes('"cacheReadInputTokens"') ||
      (sampleContent.includes('"type":"call"') && sampleContent.includes('"startedAt"')) ||
      (sampleContent.includes('"type": "call"') && sampleContent.includes('"startedAt"')) ||
      (sampleContent.includes('"querySource"') && sampleContent.includes('"request"'))
    );
  }

  parseContent(content: string, filePath: string): AgentSession | null {
    const trimmed = content.trim();
    if (!trimmed) return null;

    let sessionId = path.basename(filePath, path.extname(filePath));
    let project = `cc-haha-${sessionId.slice(0, 8)}`;
    const callOrder: string[] = [];
    const callsById = new Map<string, TraceCallRecordRaw>();
    let compactionNext = false;
    const compactionIds = new Set<string>();

    const upsertCall = (call: TraceCallRecordRaw) => {
      if (call.sessionId) sessionId = call.sessionId;
      const key = call.id ?? `call-${callOrder.length}`;
      const existing = callsById.get(key);
      if (!existing) {
        callOrder.push(key);
        callsById.set(key, call);
      } else {
        // Merge pending -> completed/ok/error updates cleanly without double-counting
        callsById.set(key, {
          ...existing,
          ...call,
          usage: call.usage ?? existing.usage,
          response: call.response ?? existing.response,
          error: call.error ?? existing.error,
        });
      }
      if (compactionNext) {
        compactionIds.add(key);
        compactionNext = false;
      }
    };

    // 1) Support exported TraceSession JSON snapshot (`{ sessionId, session, calls }`)
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      try {
        const parsed = JSON.parse(trimmed) as TraceSessionExportRaw;
        if (Array.isArray(parsed.calls)) {
          if (parsed.sessionId) sessionId = parsed.sessionId;
          if (parsed.session?.projectPath) {
            project = path.basename(parsed.session.projectPath) || project;
          } else if (parsed.session?.title) {
            project = parsed.session.title.slice(0, 32);
          }
          for (const c of parsed.calls) upsertCall(c);
        }
      } catch {
        // Fall through to JSONL
      }
    }

    // 2) Native JSONL trace file (`~/.claude/cc-haha/traces/<sessionId>.jsonl`)
    if (callOrder.length === 0) {
      for (const line of trimmed.split(/\r?\n/)) {
        const l = line.trim();
        if (!l) continue;
        let entry: TraceFileEntryRaw;
        try {
          entry = JSON.parse(l) as TraceFileEntryRaw;
        } catch {
          continue;
        }

        if (entry.type === "event") {
          const ev = entry.event;
          const phaseText = `${ev?.phase ?? ""} ${ev?.title ?? ""}`.toLowerCase();
          if (phaseText.includes("compact")) {
            compactionNext = true;
          }
          continue;
        }

        if (entry.type === "call" && entry.record) {
          upsertCall(entry.record);
        } else if (entry.startedAt && (entry.request || entry.usage)) {
          upsertCall(entry as TraceCallRecordRaw);
        }
      }
    }

    if (callOrder.length === 0) return null;

    const turns: AgentTurn[] = [];
    let fallbackTs = Date.now() - callOrder.length * 10_000;

    for (const key of callOrder) {
      const call = callsById.get(key)!;
      const u = call.usage;
      const inputTokens = Math.max(0, u?.inputTokens ?? 0);
      const cacheCreationTokens = Math.max(0, u?.cacheCreationInputTokens ?? 0);
      const cacheReadTokens = Math.max(0, u?.cacheReadInputTokens ?? 0);
      const outputTokens = Math.max(0, u?.outputTokens ?? 0);

      // Skip pending/empty trace entries that never received usage or error
      if (inputTokens + cacheCreationTokens + cacheReadTokens + outputTokens === 0 && !call.error) {
        continue;
      }

      const ts = parseTs(call.startedAt, fallbackTs);
      fallbackTs = ts + (call.durationMs ?? 5_000);

      const isSubagent = Boolean(call.agentId && call.agentId !== "main");
      const agentName = isSubagent ? `subagent:${call.agentId!.slice(0, 14)}` : "main";

      turns.push({
        id: call.id ?? `cchaha-turn-${turns.length + 1}`,
        index: turns.length + 1,
        timestamp: ts,
        durationMs: call.durationMs ?? 4_000,
        model: call.model ?? "claude-sonnet-4-6",
        agentName,
        isSubagent,
        promptPreview: extractPromptFromRequest(call),
        usage: {
          inputTokens,
          cacheCreationTokens,
          cacheReadTokens,
          outputTokens,
        },
        tools: buildToolsFromCall(call, turns.length + 1),
        isCompaction: compactionIds.has(key) || undefined,
      });
    }

    if (turns.length === 0) return null;

    return {
      id: sessionId,
      agent: "cc-haha",
      project,
      filePath,
      startedAt: turns[0]!.timestamp,
      endedAt: turns[turns.length - 1]!.timestamp + (turns[turns.length - 1]!.durationMs ?? 0),
      turns,
    };
  }
}
