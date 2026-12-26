export type AgentType =
  | "claude-code"
  | "codex"
  | "gemini-cli"
  | "opencode"
  | "cursor"
  | "antigravity"
  | "cc-haha"
  | "custom";

export interface TokenUsage {
  /** Fresh uncached input tokens billed at standard input rate */
  inputTokens: number;
  /** Prompt cache write tokens billed at cache-write rate */
  cacheCreationTokens: number;
  /** Prompt cache hit tokens billed at discounted cache-read rate */
  cacheReadTokens: number;
  /** Output tokens (includes reasoning/thought tokens when present) */
  outputTokens: number;
  /** Optional reasoning/thought token subset (Codex, Gemini thoughts, OpenCode reasoning) */
  reasoningTokens?: number;
}

export interface ToolInvocation {
  id: string;
  name: string;
  /** Target file path, shell command snippet, or query */
  target?: string;
  /** Extracted MCP server name if tool originates from an MCP server */
  mcpServer?: string;
  inputBytes: number;
  outputBytes: number;
  outputTokensEst: number;
  isError: boolean;
  errorSnippet?: string;
}

export interface AgentTurn {
  id: string;
  index: number;
  /** Epoch milliseconds */
  timestamp: number;
  durationMs?: number;
  model: string;
  /** "main" or subagent label such as "subagent:test-runner" */
  agentName: string;
  isSubagent: boolean;
  parentTurnId?: string;
  /** Short, non-sensitive summary of the turn intent */
  promptPreview?: string;
  usage: TokenUsage;
  tools: ToolInvocation[];
  /** Explicit or inferred context compaction marker */
  isCompaction?: boolean;
}

export interface AgentSession {
  id: string;
  agent: AgentType;
  project: string;
  filePath: string;
  startedAt: number;
  endedAt: number;
  turns: AgentTurn[];
  isDemo?: boolean;
}

export interface LogAdapter {
  readonly id: AgentType;
  readonly displayName: string;
  /** Discover default local log files for this agent */
  discoverFiles(): Promise<string[]>;
  /** Optional hook for adapters that also read structured stores (e.g. SQLite DB or multi-file trees) */
  discoverSessions?(limit: number): Promise<AgentSession[]>;
  /** Quick check if raw text belongs to this adapter */
  canParse(sampleContent: string, filePath?: string): boolean;
  /** Parse raw file text (.jsonl, .json, or .csv) into a normalized AgentSession */
  parseContent(content: string, filePath: string): AgentSession | null;
}
