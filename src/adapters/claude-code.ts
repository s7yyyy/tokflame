import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AgentSession, AgentTurn, LogAdapter, ToolInvocation } from "./types.js";

interface ClaudeRawRecord {
  type?: string;
  uuid?: string;
  parentUuid?: string;
  sessionId?: string;
  timestamp?: string | number;
  isSidechain?: boolean;
  agentId?: string;
  cwd?: string;
  requestId?: string;
  subtype?: string;
  message?: {
    id?: string;
    role?: string;
    model?: string;
    content?: unknown;
    usage?: {
      input_tokens?: number;
      output_tokens?: number;
      cache_creation_input_tokens?: number;
      cache_read_input_tokens?: number;
    };
  };
}

const MCP_TOOL_RE = /^mcp__([^_]+(?:_[^_]+)*)__(.+)$/;

function parseTimestamp(ts: string | number | undefined, fallback: number): number {
  if (typeof ts === "number" && Number.isFinite(ts)) {
    return ts > 1e12 ? ts : ts * 1000;
  }
  if (typeof ts === "string") {
    const parsed = Date.parse(ts);
    if (!Number.isNaN(parsed)) return parsed;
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

function extractTarget(toolName: string, input: Record<string, unknown> | undefined): string | undefined {
  if (!input) return undefined;
  const candidate =
    input.file_path ??
    input.path ??
    input.command ??
    input.pattern ??
    input.query ??
    input.url ??
    input.description;
  if (typeof candidate === "string" && candidate.trim().length > 0) {
    const compact = candidate.replace(/\s+/g, " ").trim();
    return compact.length > 90 ? `${compact.slice(0, 87)}...` : compact;
  }
  if (toolName.toLowerCase().includes("task") && typeof input.prompt === "string") {
    const compact = input.prompt.replace(/\s+/g, " ").trim();
    return compact.length > 72 ? `${compact.slice(0, 69)}...` : compact;
  }
  return undefined;
}

function extractTextPreview(content: unknown): string | undefined {
  if (typeof content === "string") {
    const trimmed = content.replace(/\s+/g, " ").trim();
    return trimmed ? (trimmed.length > 88 ? `${trimmed.slice(0, 85)}...` : trimmed) : undefined;
  }
  if (Array.isArray(content)) {
    for (const block of content) {
      if (block && typeof block === "object" && (block as { type?: string }).type === "text") {
        const text = (block as { text?: string }).text;
        if (typeof text === "string" && text.trim()) {
          const trimmed = text.replace(/\s+/g, " ").trim();
          return trimmed.length > 88 ? `${trimmed.slice(0, 85)}...` : trimmed;
        }
      }
    }
  }
  return undefined;
}

function extractProjectName(filePath: string, cwd?: string): string {
  if (cwd) {
    const base = path.basename(cwd);
    if (base) return base;
  }
  const parentDir = path.basename(path.dirname(filePath));
  if (parentDir && parentDir !== "projects" && parentDir !== ".") {
    const segments = parentDir.split("-").filter(Boolean);
    return segments[segments.length - 1] ?? parentDir;
  }
  return path.basename(filePath, path.extname(filePath));
}

async function walkJsonl(dir: string, results: string[] = [], maxDepth = 4): Promise<string[]> {
  if (maxDepth < 0) return results;
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return results;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await walkJsonl(full, results, maxDepth - 1);
    } else if (entry.isFile() && entry.name.endsWith(".jsonl")) {
      results.push(full);
    }
  }
  return results;
}

export class ClaudeCodeAdapter implements LogAdapter {
  readonly id = "claude-code" as const;
  readonly displayName = "Claude Code";

  async discoverFiles(): Promise<string[]> {
    const root = process.env.CLAUDE_CONFIG_DIR
      ? path.join(process.env.CLAUDE_CONFIG_DIR, "projects")
      : path.join(os.homedir(), ".claude", "projects");
    return walkJsonl(root);
  }

  canParse(sampleContent: string, filePath?: string): boolean {
    if (filePath && filePath.toLowerCase().includes(".claude")) return true;
    return (
      sampleContent.includes("cache_creation_input_tokens") ||
      sampleContent.includes("cache_read_input_tokens") ||
      (sampleContent.includes('"message"') && sampleContent.includes('"sessionId"'))
    );
  }

  parseContent(content: string, filePath: string): AgentSession | null {
    const lines = content.split(/\r?\n/);
    const rawRecords: ClaudeRawRecord[] = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        rawRecords.push(JSON.parse(trimmed) as ClaudeRawRecord);
      } catch {
        // Ignore truncated or malformed lines cleanly
      }
    }
    if (rawRecords.length === 0) return null;

    // Map tool_result blocks by tool_use_id so we can attach output sizes & errors
    const toolResults = new Map<
      string,
      { outputBytes: number; isError: boolean; errorSnippet?: string }
    >();
    let detectedSessionId: string | undefined;
    let detectedCwd: string | undefined;
    let lastUserPrompt: string | undefined;

    // Deduplicate assistant streaming entries by message.id (or requestId / uuid)
    const assistantOrder: string[] = [];
    const assistantByKey = new Map<
      string,
      {
        record: ClaudeRawRecord;
        promptPreview?: string;
        compactionBefore: boolean;
      }
    >();

    let pendingCompaction = false;

    for (const rec of rawRecords) {
      if (!detectedSessionId && rec.sessionId) detectedSessionId = rec.sessionId;
      if (!detectedCwd && rec.cwd) detectedCwd = rec.cwd;

      if (
        rec.subtype === "compact_boundary" ||
        rec.type === "summary" ||
        (rec.type === "system" && rec.subtype?.includes("compact"))
      ) {
        pendingCompaction = true;
      }

      const role = rec.message?.role ?? rec.type;

      if (role === "user" && rec.message) {
        const blocks = rec.message.content;
        if (Array.isArray(blocks)) {
          for (const block of blocks) {
            if (
              block &&
              typeof block === "object" &&
              (block as { type?: string }).type === "tool_result"
            ) {
              const b = block as {
                tool_use_id?: string;
                content?: unknown;
                is_error?: boolean;
              };
              if (b.tool_use_id) {
                const size = byteLen(b.content);
                const text = extractTextPreview(b.content);
                const looksLikeError =
                  Boolean(b.is_error) ||
                  (typeof text === "string" &&
                    /\b(error:|failed|exception|exit code [1-9]|command failed)\b/i.test(text));
                toolResults.set(b.tool_use_id, {
                  outputBytes: size,
                  isError: looksLikeError,
                  errorSnippet: looksLikeError ? text : undefined,
                });
              }
            }
          }
        }
        const preview = extractTextPreview(rec.message.content);
        if (preview) lastUserPrompt = preview;
      }

      if (role === "assistant" && rec.message?.usage) {
        const dedupKey = rec.message.id ?? rec.requestId ?? rec.uuid ?? `line-${assistantOrder.length}`;
        const existing = assistantByKey.get(dedupKey);
        if (!existing) {
          assistantOrder.push(dedupKey);
          assistantByKey.set(dedupKey, {
            record: rec,
            promptPreview: lastUserPrompt,
            compactionBefore: pendingCompaction,
          });
          pendingCompaction = false;
        } else {
          // Keep the record with higher total token counts (final streamed chunk)
          const prevU = existing.record.message?.usage;
          const currU = rec.message.usage;
          const prevSum =
            (prevU?.input_tokens ?? 0) +
            (prevU?.output_tokens ?? 0) +
            (prevU?.cache_read_input_tokens ?? 0) +
            (prevU?.cache_creation_input_tokens ?? 0);
          const currSum =
            (currU.input_tokens ?? 0) +
            (currU.output_tokens ?? 0) +
            (currU.cache_read_input_tokens ?? 0) +
            (currU.cache_creation_input_tokens ?? 0);
          if (currSum >= prevSum) {
            existing.record = rec;
          }
        }
      }
    }

    if (assistantOrder.length === 0) return null;

    const turns: AgentTurn[] = [];
    let fallbackTs = Date.now() - assistantOrder.length * 15_000;

    for (let i = 0; i < assistantOrder.length; i++) {
      const key = assistantOrder[i]!;
      const entry = assistantByKey.get(key)!;
      const rec = entry.record;
      const u = rec.message?.usage;
      if (!u) continue;

      const ts = parseTimestamp(rec.timestamp, fallbackTs);
      fallbackTs = ts + 5_000;

      const tools: ToolInvocation[] = [];
      const contentBlocks = rec.message?.content;
      if (Array.isArray(contentBlocks)) {
        for (const block of contentBlocks) {
          if (
            block &&
            typeof block === "object" &&
            (block as { type?: string }).type === "tool_use"
          ) {
            const b = block as {
              id?: string;
              name?: string;
              input?: Record<string, unknown>;
            };
            const toolId = b.id ?? `tool-${i}-${tools.length}`;
            const toolName = b.name ?? "unknown_tool";
            const mcpMatch = MCP_TOOL_RE.exec(toolName);
            const res = toolResults.get(toolId);
            const outputBytes = res?.outputBytes ?? 0;
            tools.push({
              id: toolId,
              name: toolName,
              mcpServer: mcpMatch?.[1],
              target: extractTarget(toolName, b.input),
              inputBytes: byteLen(b.input),
              outputBytes,
              outputTokensEst: Math.ceil(outputBytes / 4),
              isError: res?.isError ?? false,
              errorSnippet: res?.errorSnippet,
            });
          }
        }
      }

      const isSubagent = Boolean(rec.isSidechain || rec.agentId);
      const agentName = isSubagent
        ? `subagent:${rec.agentId ? rec.agentId.slice(0, 12) : "sidechain"}`
        : "main";

      turns.push({
        id: rec.uuid ?? key,
        index: turns.length + 1,
        timestamp: ts,
        model: rec.message?.model ?? "claude-sonnet-4-6",
        agentName,
        isSubagent,
        parentTurnId: rec.parentUuid,
        promptPreview: entry.promptPreview,
        usage: {
          inputTokens: Math.max(0, u.input_tokens ?? 0),
          cacheCreationTokens: Math.max(0, u.cache_creation_input_tokens ?? 0),
          cacheReadTokens: Math.max(0, u.cache_read_input_tokens ?? 0),
          outputTokens: Math.max(0, u.output_tokens ?? 0),
        },
        tools,
        isCompaction: entry.compactionBefore || undefined,
      });
    }

    if (turns.length === 0) return null;

    // Fill turn durations from consecutive timestamps
    for (let i = 0; i < turns.length; i++) {
      const curr = turns[i]!;
      const next = turns[i + 1];
      if (next && next.timestamp >= curr.timestamp) {
        curr.durationMs = Math.min(next.timestamp - curr.timestamp, 30 * 60_000);
      } else {
        curr.durationMs = 4_000;
      }
    }

    return {
      id: detectedSessionId ?? path.basename(filePath, ".jsonl"),
      agent: "claude-code",
      project: extractProjectName(filePath, detectedCwd),
      filePath,
      startedAt: turns[0]!.timestamp,
      endedAt: turns[turns.length - 1]!.timestamp + (turns[turns.length - 1]!.durationMs ?? 0),
      turns,
    };
  }
}
