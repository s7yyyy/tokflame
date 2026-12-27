import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AgentSession, AgentTurn, LogAdapter, ToolInvocation } from "./types.js";

interface AntigravityToolCallRaw {
  name?: string;
  args?: Record<string, unknown>;
}

interface AntigravityRecord {
  step_index?: number;
  source?: string;
  type?: string; // "USER_INPUT" | "SYSTEM_MESSAGE" | "PLANNER_RESPONSE" | "GENERIC"
  status?: string;
  created_at?: string | number;
  content?: unknown;
  model?: string;
  input_tokens?: number;
  cache_read_tokens?: number;
  output_tokens?: number;
  thinking?: string;
  tool_calls?: AntigravityToolCallRaw[];
  truncated_fields?: unknown;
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

function cleanPreview(content: unknown, maxLen = 88): string | undefined {
  if (typeof content !== "string") return undefined;
  const cleaned = content
    .replace(/<\/?USER_REQUEST>/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return undefined;
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 3)}...` : cleaned;
}

function unquote(val: unknown): string | undefined {
  if (typeof val !== "string") return undefined;
  let s = val.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    try {
      const parsed = JSON.parse(s);
      if (typeof parsed === "string") s = parsed.trim();
    } catch {
      s = s.slice(1, -1).trim();
    }
  }
  return s || undefined;
}

function extractTarget(args: Record<string, unknown> | undefined): string | undefined {
  if (!args) return undefined;
  const cand =
    unquote(args.Path) ??
    unquote(args.path) ??
    unquote(args.file_path) ??
    unquote(args.CommandLine) ??
    unquote(args.command) ??
    unquote(args.query) ??
    unquote(args.ToolName) ??
    unquote(args.Role) ??
    unquote(args.focus);
  if (cand) {
    const compact = cand.replace(/\s+/g, " ").trim();
    return compact.length > 90 ? `${compact.slice(0, 87)}...` : compact;
  }
  return undefined;
}

function extractMcpServer(name: string, args: Record<string, unknown> | undefined): string | undefined {
  if (name === "call_mcp_tool") {
    const srv = unquote(args?.ServerName);
    if (srv) return srv;
  }
  const m = /^mcp__([^_]+(?:_[^_]+)*)__(.+)$/.exec(name);
  return m?.[1];
}

function extractConvId(filePath: string): string {
  const parts = filePath.replace(/\\/g, "/").split("/");
  const brainIdx = parts.lastIndexOf("brain");
  if (brainIdx >= 0 && parts[brainIdx + 1]) {
    return parts[brainIdx + 1]!;
  }
  return path.basename(filePath, path.extname(filePath));
}

async function discoverAntigravityTranscripts(): Promise<string[]> {
  const roots = [
    path.join(os.homedir(), ".gemini", "antigravity", "brain"),
  ];
  const files: string[] = [];

  for (const brainDir of roots) {
    let convDirs;
    try {
      convDirs = await fs.readdir(brainDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const dir of convDirs) {
      if (!dir.isDirectory()) continue;
      const transcriptPath = path.join(
        brainDir,
        dir.name,
        ".system_generated",
        "logs",
        "transcript.jsonl",
      );
      try {
        await fs.access(transcriptPath);
        files.push(transcriptPath);
      } catch {
        // Conversation without transcript.jsonl
      }
    }
  }
  return files;
}

export class AntigravityAdapter implements LogAdapter {
  readonly id = "antigravity" as const;
  readonly displayName = "Antigravity";

  async discoverFiles(): Promise<string[]> {
    return discoverAntigravityTranscripts();
  }

  canParse(sampleContent: string, filePath?: string): boolean {
    const norm = filePath?.replace(/\\/g, "/").toLowerCase() ?? "";
    if (norm.includes("/.gemini/antigravity/brain/") && norm.endsWith(".jsonl")) {
      return true;
    }
    return (
      sampleContent.includes('"PLANNER_RESPONSE"') ||
      (sampleContent.includes('"step_index"') && sampleContent.includes('"cache_read_tokens"'))
    );
  }

  parseContent(content: string, filePath: string): AgentSession | null {
    const records: AntigravityRecord[] = [];
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        records.push(JSON.parse(trimmed) as AntigravityRecord);
      } catch {
        // Skip corrupt lines
      }
    }
    if (records.length === 0) return null;

    const turns: AgentTurn[] = [];
    let firstUserPrompt: string | undefined;
    let lastUserPrompt: string | undefined;
    let fallbackTs = Date.now() - records.length * 5_000;

    for (let i = 0; i < records.length; i++) {
      const rec = records[i]!;

      if (rec.type === "USER_INPUT") {
        const preview = cleanPreview(rec.content);
        if (preview) {
          if (!firstUserPrompt) firstUserPrompt = preview;
          lastUserPrompt = preview;
        }
        continue;
      }

      if (rec.type !== "PLANNER_RESPONSE") continue;

      const inputTokens = Math.max(0, rec.input_tokens ?? 0);
      const cacheReadTokens = Math.max(0, rec.cache_read_tokens ?? 0);
      const outputTokens = Math.max(0, rec.output_tokens ?? 0);
      if (inputTokens + cacheReadTokens + outputTokens === 0) continue;

      const ts = parseTs(rec.created_at, fallbackTs);
      fallbackTs = ts + 4_000;

      // Pair tool_calls with the immediately following GENERIC tool-result records
      const rawCalls = Array.isArray(rec.tool_calls) ? rec.tool_calls : [];
      const followingResults: AntigravityRecord[] = [];
      for (let j = i + 1; j < records.length; j++) {
        const nextRec = records[j]!;
        if (nextRec.type === "PLANNER_RESPONSE" || nextRec.type === "USER_INPUT") break;
        if (nextRec.type === "GENERIC") followingResults.push(nextRec);
      }

      const tools: ToolInvocation[] = rawCalls.map((tc, idx) => {
        const name = tc.name ?? "tool";
        const unwrappedMcpTool = name === "call_mcp_tool" ? unquote(tc.args?.ToolName) : undefined;
        const displayName = unwrappedMcpTool ?? name;
        const resultRec = followingResults[idx];
        const outputBytes = resultRec ? byteLen(resultRec.content) : 0;
        const resultStr =
          typeof resultRec?.content === "string" ? resultRec.content : "";
        const isError =
          resultRec?.status === "ERROR" ||
          /\b(command exited with code [1-9]|error:|failed|exception)\b/i.test(resultStr);

        return {
          id: `agy-tool-${rec.step_index ?? turns.length}-${idx}`,
          name: displayName,
          mcpServer: extractMcpServer(name, tc.args),
          target: extractTarget(tc.args),
          inputBytes: byteLen(tc.args),
          outputBytes,
          outputTokensEst: Math.ceil(outputBytes / 4),
          isError,
          errorSnippet: isError ? cleanPreview(resultStr, 90) : undefined,
        };
      });

      const thinkingTokensEst =
        typeof rec.thinking === "string" && rec.thinking.length > 0
          ? Math.min(outputTokens, Math.ceil(Buffer.byteLength(rec.thinking, "utf8") / 4))
          : undefined;

      turns.push({
        id: `agy-step-${rec.step_index ?? turns.length + 1}`,
        index: turns.length + 1,
        timestamp: ts,
        model: rec.model ?? "gemini-3-pro",
        agentName: "main",
        isSubagent: false,
        promptPreview: lastUserPrompt,
        usage: {
          inputTokens,
          cacheCreationTokens: 0,
          cacheReadTokens,
          outputTokens,
          reasoningTokens: thinkingTokensEst,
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
          : 4_000;
    }

    const convId = extractConvId(filePath);
    const shortTitle = firstUserPrompt
      ? firstUserPrompt.slice(0, 26)
      : `agy-${convId.slice(0, 8)}`;

    return {
      id: convId,
      agent: "antigravity",
      project: shortTitle,
      filePath,
      startedAt: turns[0]!.timestamp,
      endedAt: turns[turns.length - 1]!.timestamp + (turns[turns.length - 1]!.durationMs ?? 0),
      turns,
    };
  }
}
