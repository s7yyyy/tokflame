import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AgentSession, AgentTurn, LogAdapter, ToolInvocation } from "./types.js";

interface CodexRawRecord {
  timestamp?: string | number;
  type?: string;
  payload?: Record<string, unknown>;
}

interface CodexTokenUsageBlock {
  input_tokens?: number;
  cached_input_tokens?: number;
  output_tokens?: number;
  reasoning_output_tokens?: number;
  total_tokens?: number;
}

function parseTimestamp(ts: string | number | undefined, fallback: number): number {
  if (typeof ts === "number" && Number.isFinite(ts)) return ts > 1e12 ? ts : ts * 1000;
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

async function walkJsonl(dir: string, results: string[] = [], maxDepth = 5): Promise<string[]> {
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

export class CodexAdapter implements LogAdapter {
  readonly id = "codex" as const;
  readonly displayName = "Codex CLI";

  async discoverFiles(): Promise<string[]> {
    const base = process.env.CODEX_HOME ?? path.join(os.homedir(), ".codex");
    const active = await walkJsonl(path.join(base, "sessions"));
    const archived = await walkJsonl(path.join(base, "archived_sessions"));
    return [...active, ...archived];
  }

  canParse(sampleContent: string, filePath?: string): boolean {
    if (filePath && filePath.toLowerCase().includes(".codex")) return true;
    return (
      sampleContent.includes('"session_meta"') ||
      sampleContent.includes('"turn_context"') ||
      (sampleContent.includes('"event_msg"') && sampleContent.includes('"token_count"'))
    );
  }

  parseContent(content: string, filePath: string): AgentSession | null {
    const lines = content.split(/\r?\n/);
    const records: CodexRawRecord[] = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        records.push(JSON.parse(trimmed) as CodexRawRecord);
      } catch {
        // Ignore malformed lines
      }
    }
    if (records.length === 0) return null;

    let sessionId = path.basename(filePath, ".jsonl");
    let project = "codex-workspace";
    let currentModel = "gpt-5-codex";
    let lastPrompt: string | undefined;
    let pendingTools: ToolInvocation[] = [];
    const callById = new Map<string, ToolInvocation>();
    let pendingCompaction = false;

    let prevCumulativeInput = 0;
    let prevCumulativeCached = 0;
    let prevCumulativeOutput = 0;
    let prevCumulativeReasoning = 0;

    const turns: AgentTurn[] = [];
    let fallbackTs = Date.now() - 60_000;

    for (const rec of records) {
      const payload = rec.payload ?? {};
      const ts = parseTimestamp(rec.timestamp, fallbackTs);
      fallbackTs = ts + 2_000;

      if (rec.type === "session_meta") {
        if (typeof payload.id === "string") sessionId = payload.id;
        if (typeof payload.cwd === "string") {
          project = path.basename(payload.cwd) || project;
        }
        continue;
      }

      if (rec.type === "turn_context") {
        if (typeof payload.model === "string") currentModel = payload.model;
        if (typeof payload.cwd === "string") {
          project = path.basename(payload.cwd) || project;
        }
        continue;
      }

      if (rec.type === "response_item") {
        const itemType = payload.type;
        if (itemType === "function_call" || itemType === "custom_tool_call") {
          const callId = String(payload.call_id ?? payload.id ?? `call-${pendingTools.length}`);
          const name = String(payload.name ?? "shell");
          const rawArgs = payload.arguments ?? payload.input;
          let target: string | undefined;
          if (typeof rawArgs === "string") {
            try {
              const parsed = JSON.parse(rawArgs) as Record<string, unknown>;
              const cand = parsed.cmd ?? parsed.command ?? parsed.path ?? parsed.file_path;
              if (typeof cand === "string") {
                target = cand.replace(/\s+/g, " ").trim().slice(0, 90);
              }
            } catch {
              target = rawArgs.replace(/\s+/g, " ").trim().slice(0, 90);
            }
          }
          const mcpMatch = /^mcp__([^_]+(?:_[^_]+)*)__(.+)$/.exec(name);
          const tool: ToolInvocation = {
            id: callId,
            name,
            mcpServer: mcpMatch?.[1],
            target,
            inputBytes: byteLen(rawArgs),
            outputBytes: 0,
            outputTokensEst: 0,
            isError: false,
          };
          pendingTools.push(tool);
          callById.set(callId, tool);
        } else if (itemType === "function_call_output" || itemType === "custom_tool_call_output") {
          const callId = String(payload.call_id ?? "");
          const tool = callById.get(callId);
          const output = payload.output;
          if (tool) {
            tool.outputBytes = byteLen(output);
            tool.outputTokensEst = Math.ceil(tool.outputBytes / 4);
            const outputStr = typeof output === "string" ? output : JSON.stringify(output ?? "");
            if (/\b(error:|failed|exit code [1-9]|traceback|exception)\b/i.test(outputStr)) {
              tool.isError = true;
              tool.errorSnippet = outputStr.replace(/\s+/g, " ").trim().slice(0, 90);
            }
          }
        }
        continue;
      }

      if (rec.type === "event_msg") {
        const msgType = payload.type;
        if (msgType === "user_message" && typeof payload.message === "string") {
          lastPrompt = payload.message.replace(/\s+/g, " ").trim().slice(0, 88);
        } else if (msgType === "context_compacted" || msgType === "compaction") {
          pendingCompaction = true;
        } else if (msgType === "token_count") {
          const info = payload.info as
            | {
                last_token_usage?: CodexTokenUsageBlock;
                total_token_usage?: CodexTokenUsageBlock;
              }
            | undefined;
          if (!info) continue;

          let rawInput = 0;
          let cached = 0;
          let output = 0;
          let reasoning = 0;

          if (info.last_token_usage) {
            rawInput = info.last_token_usage.input_tokens ?? 0;
            cached = info.last_token_usage.cached_input_tokens ?? 0;
            output = info.last_token_usage.output_tokens ?? 0;
            reasoning = info.last_token_usage.reasoning_output_tokens ?? 0;
          } else if (info.total_token_usage) {
            const t = info.total_token_usage;
            rawInput = Math.max(0, (t.input_tokens ?? 0) - prevCumulativeInput);
            cached = Math.max(0, (t.cached_input_tokens ?? 0) - prevCumulativeCached);
            output = Math.max(0, (t.output_tokens ?? 0) - prevCumulativeOutput);
            reasoning = Math.max(0, (t.reasoning_output_tokens ?? 0) - prevCumulativeReasoning);
            prevCumulativeInput = t.input_tokens ?? prevCumulativeInput;
            prevCumulativeCached = t.cached_input_tokens ?? prevCumulativeCached;
            prevCumulativeOutput = t.output_tokens ?? prevCumulativeOutput;
            prevCumulativeReasoning = t.reasoning_output_tokens ?? prevCumulativeReasoning;
          }

          if (rawInput + output + cached === 0) continue;

          // Codex reports cached_input_tokens as a subset of input_tokens
          const uncachedInput = Math.max(0, rawInput - cached);
          const turnTools = pendingTools;
          pendingTools = [];

          turns.push({
            id: `codex-turn-${turns.length + 1}`,
            index: turns.length + 1,
            timestamp: ts,
            model: currentModel,
            agentName: "main",
            isSubagent: false,
            promptPreview: lastPrompt,
            usage: {
              inputTokens: uncachedInput,
              cacheCreationTokens: 0,
              cacheReadTokens: cached,
              outputTokens: output,
              reasoningTokens: reasoning > 0 ? reasoning : undefined,
            },
            tools: turnTools,
            isCompaction: pendingCompaction || undefined,
          });
          pendingCompaction = false;
        }
      }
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
      agent: "codex",
      project,
      filePath,
      startedAt: turns[0]!.timestamp,
      endedAt: turns[turns.length - 1]!.timestamp + (turns[turns.length - 1]!.durationMs ?? 0),
      turns,
    };
  }
}
