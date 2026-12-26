import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AgentSession, AgentTurn, LogAdapter, ToolInvocation } from "./types.js";

interface CursorUsageRaw {
  inputTokens?: number;
  outputTokens?: number;
  cacheWriteTokens?: number;
  cacheReadTokens?: number;
  input_tokens?: number;
  output_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
}

interface CursorTranscriptRecord {
  id?: string;
  role?: string;
  type?: string;
  timestamp?: string | number;
  model?: string;
  content?: unknown;
  text?: string;
  message?: {
    role?: string;
    model?: string;
    content?: unknown;
    usage?: CursorUsageRaw;
  };
  usage?: CursorUsageRaw;
  toolCalls?: Array<{
    id?: string;
    name?: string;
    args?: Record<string, unknown>;
    result?: unknown;
    isError?: boolean;
  }>;
}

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

/** RFC-4180 aware single CSV line splitter */
function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseIntSafe(val: string | undefined): number {
  if (!val) return 0;
  const cleaned = val.replace(/[$,\s]/g, "");
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

/**
 * Parses Cursor Dashboard / `cursor-usage` exported CSV files:
 *   Date,Kind,Model,Max Mode,Input (w/ Cache Write),Input (w/o Cache Write),Cache Read,Output Tokens,Total Tokens,Cost
 */
function parseCursorUsageCsv(content: string, filePath: string): AgentSession | null {
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return null;

  const headers = splitCsvLine(lines[0]!).map((h) => h.toLowerCase());
  const dateIdx = headers.findIndex((h) => h.includes("date") || h.includes("time"));
  const modelIdx = headers.findIndex((h) => h.includes("model"));
  const kindIdx = headers.findIndex((h) => h.includes("kind") || h.includes("type"));
  const inputWithCacheWriteIdx = headers.findIndex(
    (h) => h.includes("w/ cache write") || h.includes("cache write"),
  );
  const inputNoCacheIdx = headers.findIndex(
    (h) => h.includes("w/o cache write") || h === "input" || h === "input tokens",
  );
  const cacheReadIdx = headers.findIndex((h) => h.includes("cache read"));
  const outputIdx = headers.findIndex((h) => h.includes("output"));

  if (modelIdx < 0 || (inputWithCacheWriteIdx < 0 && inputNoCacheIdx < 0 && outputIdx < 0)) {
    return null;
  }

  const rows: Array<{
    ts: number;
    model: string;
    kind: string;
    inputTokens: number;
    cacheWrite: number;
    cacheRead: number;
    outputTokens: number;
  }> = [];

  let fallbackTs = Date.now() - lines.length * 30_000;
  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]!);
    const model = cols[modelIdx] || "claude-sonnet-4-6";
    const kind = kindIdx >= 0 ? cols[kindIdx] || "Composer" : "Composer";
    const ts = dateIdx >= 0 ? parseTs(cols[dateIdx], fallbackTs) : fallbackTs;
    fallbackTs = ts + 15_000;

    const cacheWrite = inputWithCacheWriteIdx >= 0 ? parseIntSafe(cols[inputWithCacheWriteIdx]) : 0;
    const inputTokens = inputNoCacheIdx >= 0 ? parseIntSafe(cols[inputNoCacheIdx]) : 0;
    const cacheRead = cacheReadIdx >= 0 ? parseIntSafe(cols[cacheReadIdx]) : 0;
    const outputTokens = outputIdx >= 0 ? parseIntSafe(cols[outputIdx]) : 0;

    if (inputTokens + cacheWrite + cacheRead + outputTokens === 0) continue;

    rows.push({ ts, model, kind, inputTokens, cacheWrite, cacheRead, outputTokens });
  }

  if (rows.length === 0) return null;

  // Cursor CSV exports are often newest-first; sort chronologically for accurate cache-miss tracing!
  rows.sort((a, b) => a.ts - b.ts);

  const turns: AgentTurn[] = rows.map((r, idx) => ({
    id: `cursor-csv-${idx + 1}`,
    index: idx + 1,
    timestamp: r.ts,
    durationMs:
      rows[idx + 1] && rows[idx + 1]!.ts >= r.ts
        ? Math.min(rows[idx + 1]!.ts - r.ts, 30 * 60_000)
        : 8_000,
    model: r.model,
    agentName: "main",
    isSubagent: false,
    promptPreview: `${r.kind} request (${r.model})`,
    usage: {
      inputTokens: r.inputTokens,
      cacheCreationTokens: r.cacheWrite,
      cacheReadTokens: r.cacheRead,
      outputTokens: r.outputTokens,
    },
    tools: [],
  }));

  return {
    id: `cursor-${path.basename(filePath, path.extname(filePath))}`,
    agent: "cursor",
    project: path.basename(filePath, path.extname(filePath)),
    filePath,
    startedAt: turns[0]!.timestamp,
    endedAt: turns[turns.length - 1]!.timestamp + (turns[turns.length - 1]!.durationMs ?? 0),
    turns,
  };
}

async function discoverCursorTranscripts(): Promise<string[]> {
  const base = path.join(os.homedir(), ".cursor", "projects");
  const files: string[] = [];
  let projects;
  try {
    projects = await fs.readdir(base, { withFileTypes: true });
  } catch {
    return files;
  }

  const walk = async (dir: string, depth: number) => {
    if (depth < 0) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full, depth - 1);
      } else if (entry.isFile() && entry.name.endsWith(".jsonl")) {
        files.push(full);
      }
    }
  };

  for (const proj of projects) {
    if (!proj.isDirectory()) continue;
    await walk(path.join(base, proj.name, "agent-transcripts"), 2);
  }
  return files;
}

export class CursorAdapter implements LogAdapter {
  readonly id = "cursor" as const;
  readonly displayName = "Cursor";

  async discoverFiles(): Promise<string[]> {
    return discoverCursorTranscripts();
  }

  canParse(sampleContent: string, filePath?: string): boolean {
    const lowerPath = filePath?.replace(/\\/g, "/").toLowerCase() ?? "";
    if (lowerPath.includes("/.cursor/") || lowerPath.includes("cursor")) return true;
    const firstLine = sampleContent.split(/\r?\n/)[0]?.toLowerCase() ?? "";
    if (
      firstLine.includes("cache read") &&
      (firstLine.includes("w/ cache write") || firstLine.includes("output tokens"))
    ) {
      return true;
    }
    return false;
  }

  parseContent(content: string, filePath: string): AgentSession | null {
    const trimmed = content.trim();
    if (!trimmed) return null;

    // 1) Cursor Usage CSV export (most accurate token + cache breakdown for Cursor!)
    const firstLine = trimmed.split(/\r?\n/)[0]?.toLowerCase() ?? "";
    if (
      filePath.toLowerCase().endsWith(".csv") ||
      (firstLine.includes(",") && firstLine.includes("model") && firstLine.includes("output"))
    ) {
      const csvSession = parseCursorUsageCsv(trimmed, filePath);
      if (csvSession) return csvSession;
    }

    // 2) Cursor local agent-transcripts JSONL (~/.cursor/projects/<proj>/agent-transcripts/*.jsonl)
    const records: CursorTranscriptRecord[] = [];
    for (const line of trimmed.split(/\r?\n/)) {
      const l = line.trim();
      if (!l) continue;
      try {
        records.push(JSON.parse(l) as CursorTranscriptRecord);
      } catch {
        // skip
      }
    }
    if (records.length === 0) return null;

    const turns: AgentTurn[] = [];
    let lastUserPrompt: string | undefined;
    let cumulativeContextEst = 8_000;
    let fallbackTs = Date.now() - records.length * 10_000;

    for (const rec of records) {
      const role = rec.role ?? rec.message?.role ?? rec.type;
      const rawContent = rec.content ?? rec.message?.content ?? rec.text;
      const contentBytes = byteLen(rawContent);

      if (role === "user") {
        if (typeof rawContent === "string") {
          lastUserPrompt = rawContent.replace(/\s+/g, " ").trim().slice(0, 88);
        }
        cumulativeContextEst += Math.ceil(contentBytes / 4);
        continue;
      }

      if (role !== "assistant" && role !== "model") continue;

      const u = rec.usage ?? rec.message?.usage;
      const hasExactUsage = Boolean(u);
      const outputEst = Math.max(120, Math.ceil(contentBytes / 4));

      const inputTokens = hasExactUsage
        ? Math.max(0, u?.inputTokens ?? u?.input_tokens ?? 0)
        : turns.length === 0
          ? cumulativeContextEst
          : Math.min(2_400, Math.ceil(contentBytes / 4));
      const cacheWrite = hasExactUsage
        ? Math.max(0, u?.cacheWriteTokens ?? u?.cache_creation_input_tokens ?? 0)
        : turns.length === 0
          ? 0
          : Math.max(400, Math.round(outputEst * 0.6));
      const cacheRead = hasExactUsage
        ? Math.max(0, u?.cacheReadTokens ?? u?.cache_read_input_tokens ?? 0)
        : turns.length === 0
          ? 0
          : cumulativeContextEst;
      const outputTokens = hasExactUsage
        ? Math.max(0, u?.outputTokens ?? u?.output_tokens ?? 0)
        : outputEst;

      cumulativeContextEst += outputTokens;

      const tools: ToolInvocation[] = (rec.toolCalls ?? []).map((tc, idx) => {
        const outB = byteLen(tc.result);
        return {
          id: tc.id ?? `cur-tool-${turns.length}-${idx}`,
          name: tc.name ?? "tool",
          inputBytes: byteLen(tc.args),
          outputBytes: outB,
          outputTokensEst: Math.ceil(outB / 4),
          isError: Boolean(tc.isError),
        };
      });

      const ts = parseTs(rec.timestamp, fallbackTs);
      fallbackTs = ts + 8_000;

      turns.push({
        id: rec.id ?? `cursor-turn-${turns.length + 1}`,
        index: turns.length + 1,
        timestamp: ts,
        model: rec.model ?? rec.message?.model ?? "claude-sonnet-4-6",
        agentName: "main",
        isSubagent: false,
        promptPreview: lastUserPrompt,
        usage: {
          inputTokens,
          cacheCreationTokens: cacheWrite,
          cacheReadTokens: cacheRead,
          outputTokens,
        },
        tools,
      });
    }

    if (turns.length === 0) return null;

    for (let i = 0; i < turns.length; i++) {
      const curr = turns[i]!;
      const next = turns[i + 1];
      curr.durationMs =
        next && next.timestamp >= curr.timestamp
          ? Math.min(next.timestamp - curr.timestamp, 30 * 60_000)
          : 6_000;
    }

    // Extract project folder from ~/.cursor/projects/<project>/agent-transcripts/...
    const parts = filePath.replace(/\\/g, "/").split("/");
    const atIdx = parts.lastIndexOf("agent-transcripts");
    const project =
      atIdx > 0 && parts[atIdx - 1]
        ? parts[atIdx - 1]!
        : path.basename(filePath, path.extname(filePath));

    return {
      id: `cursor-${path.basename(filePath, path.extname(filePath))}`,
      agent: "cursor",
      project,
      filePath,
      startedAt: turns[0]!.timestamp,
      endedAt: turns[turns.length - 1]!.timestamp + (turns[turns.length - 1]!.durationMs ?? 0),
      turns,
    };
  }
}
