import fs from "node:fs/promises";
import path from "node:path";
import { AntigravityAdapter } from "./antigravity.js";
import { CcHahaAdapter } from "./cc-haha.js";
import { ClaudeCodeAdapter } from "./claude-code.js";
import { CodexAdapter } from "./codex.js";
import { CursorAdapter } from "./cursor.js";
import { GeminiCliAdapter } from "./gemini-cli.js";
import { OpenCodeAdapter } from "./opencode.js";
import type { AgentSession, LogAdapter } from "./types.js";

export * from "./types.js";
export { AntigravityAdapter } from "./antigravity.js";
export { CcHahaAdapter } from "./cc-haha.js";
export { ClaudeCodeAdapter } from "./claude-code.js";
export { CodexAdapter } from "./codex.js";
export { GeminiCliAdapter } from "./gemini-cli.js";
export { OpenCodeAdapter } from "./opencode.js";
export { CursorAdapter } from "./cursor.js";
export { buildDemoSessions } from "./demo.js";

export const DEFAULT_ADAPTERS: LogAdapter[] = [
  new CcHahaAdapter(),
  new ClaudeCodeAdapter(),
  new CodexAdapter(),
  new GeminiCliAdapter(),
  new OpenCodeAdapter(),
  new CursorAdapter(),
  new AntigravityAdapter(),
];

const SUPPORTED_EXTS = new Set([".jsonl", ".json", ".csv"]);

export function parseRawLog(
  content: string,
  filePath: string,
  adapters: LogAdapter[] = DEFAULT_ADAPTERS,
): AgentSession | null {
  const sample = content.slice(0, 8_192);
  for (const adapter of adapters) {
    if (adapter.canParse(sample, filePath)) {
      const parsed = adapter.parseContent(content, filePath);
      if (parsed) return parsed;
    }
  }
  // Fallback: try every adapter even if sample heuristic missed
  for (const adapter of adapters) {
    const parsed = adapter.parseContent(content, filePath);
    if (parsed) return parsed;
  }
  return null;
}

async function collectFilesFromPath(targetPath: string): Promise<string[]> {
  let stat;
  try {
    stat = await fs.stat(targetPath);
  } catch {
    return [];
  }
  if (stat.isFile()) return [targetPath];
  if (!stat.isDirectory()) return [];

  const found: string[] = [];
  const stack = [targetPath];
  while (stack.length > 0) {
    const dir = stack.pop()!;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile() && SUPPORTED_EXTS.has(path.extname(entry.name).toLowerCase())) {
        found.push(full);
      }
    }
  }
  return found;
}

export async function loadSessionsFromFiles(
  filePaths: string[],
  limit = 40,
): Promise<AgentSession[]> {
  const withMtime = await Promise.all(
    filePaths.map(async (fp) => {
      try {
        const st = await fs.stat(fp);
        return { fp, mtime: st.mtimeMs, size: st.size };
      } catch {
        return null;
      }
    }),
  );

  const sorted = withMtime
    .filter((x): x is { fp: string; mtime: number; size: number } => x !== null && x.size > 0)
    .sort((a, b) => b.mtime - a.mtime)
    .slice(0, limit);

  const sessions: AgentSession[] = [];
  for (const item of sorted) {
    try {
      const content = await fs.readFile(item.fp, "utf8");
      const session = parseRawLog(content, item.fp);
      if (session && session.turns.length > 0) {
        sessions.push(session);
      }
    } catch {
      // Skip unreadable file
    }
  }

  return sessions.sort((a, b) => b.startedAt - a.startedAt);
}

export async function discoverLocalSessions(
  customPath?: string,
  limit = 40,
): Promise<AgentSession[]> {
  if (customPath) {
    const files = await collectFilesFromPath(customPath);
    return loadSessionsFromFiles(files, limit);
  }

  const allFiles: string[] = [];
  const directSessions: AgentSession[] = [];

  for (const adapter of DEFAULT_ADAPTERS) {
    const files = await adapter.discoverFiles();
    allFiles.push(...files);
    if (adapter.discoverSessions) {
      const discovered = await adapter.discoverSessions(limit);
      directSessions.push(...discovered);
    }
  }

  const fileSessions = await loadSessionsFromFiles(allFiles, limit);
  const combined = [...fileSessions, ...directSessions];
  const dedup = new Map<string, AgentSession>();
  for (const s of combined) {
    const key = `${s.agent}:${s.id}`;
    if (!dedup.has(key)) dedup.set(key, s);
  }

  return Array.from(dedup.values())
    .sort((a, b) => b.startedAt - a.startedAt)
    .slice(0, limit);
}
