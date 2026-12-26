import type { AgentSession, AgentType, TokenUsage, ToolInvocation } from "../adapters/types.js";

export interface CostBreakdown {
  inputUsd: number;
  cacheWriteUsd: number;
  cacheReadUsd: number;
  outputUsd: number;
  totalUsd: number;
  /** Estimated USD saved compared to paying standard input rate for cache reads */
  cacheSavingsUsd: number;
}

export type CacheStatus =
  | "healthy"
  | "cold-start"
  | "ttl-miss"
  | "model-switch"
  | "compaction"
  | "prefix-mutation";

export type DiagnosticSeverity = "critical" | "warning" | "info";

export type DiagnosticCategory =
  | "cache-ttl"
  | "cache-model-switch"
  | "cache-prefix-mutation"
  | "cache-compaction"
  | "tool-bloat"
  | "retry-loop"
  | "redundant-read"
  | "mcp-baseline-tax";

export interface AnalysisOptions {
  /** Prompt cache TTL window in minutes (default: 5; set 60 for 1h extended caching) */
  cacheTtlMinutes?: number;
  /** Tool output size threshold in KB to flag as context bloat (default: 16) */
  toolBloatKb?: number;
  /** Turn #1 prefix token threshold to flag heavy startup/MCP tax (default: 28000) */
  startupTaxTokens?: number;
}

export interface AutopsyFinding {
  id: string;
  severity: DiagnosticSeverity;
  category: DiagnosticCategory;
  title: string;
  detail: string;
  suggestion: string;
  affectedTurnIds: string[];
  wastedUsd: number;
  wastedTokens: number;
  evidence?: string;
  /** Structured metadata for UI localization */
  params?: Record<string, string | number>;
}

export interface TurnAnalytics {
  id: string;
  index: number;
  timestamp: number;
  durationMs: number;
  model: string;
  agentName: string;
  isSubagent: boolean;
  promptPreview?: string;
  usage: TokenUsage;
  tools: ToolInvocation[];
  cost: CostBreakdown;
  totalTokens: number;
  /** Total prompt context processed on this turn (input + cache write + cache read) */
  contextTokens: number;
  /** Ratio of cache_read / total prompt context (0..1) */
  cacheHitRate: number;
  cacheStatus: CacheStatus;
  isCompaction?: boolean;
  gapFromPrevMs?: number;
  wastedUsd: number;
  findingIds: string[];
}

export interface FlameNode {
  id: string;
  name: string;
  kind: "session" | "agent" | "turn" | "tool";
  valueTokens: number;
  costUsd: number;
  wastedUsd: number;
  cacheStatus?: CacheStatus;
  cacheHitRate?: number;
  model?: string;
  durationMs?: number;
  turnId?: string;
  meta?: Record<string, string | number | boolean>;
  children: FlameNode[];
}

export interface ToolSummary {
  name: string;
  mcpServer?: string;
  calls: number;
  errors: number;
  totalOutputBytes: number;
  estimatedOutputTokens: number;
}

export interface SessionReport {
  id: string;
  agent: AgentType;
  project: string;
  filePath: string;
  isDemo: boolean;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  models: string[];
  turnCount: number;
  subagentCount: number;
  totalTokens: number;
  totalInputTokens: number;
  totalCacheWriteTokens: number;
  totalCacheReadTokens: number;
  totalOutputTokens: number;
  totalCostUsd: number;
  cacheSavingsUsd: number;
  recoverableWasteUsd: number;
  wastePercent: number;
  overallCacheHitRate: number;
  healthGrade: "A" | "B" | "C" | "D" | "F";
  turns: TurnAnalytics[];
  findings: AutopsyFinding[];
  flamegraph: FlameNode;
  topTools: ToolSummary[];
}

export interface TokflameReport {
  version: string;
  mode: "local" | "demo" | "file";
  generatedAt: number;
  sessionCount: number;
  totalCostUsd: number;
  totalRecoverableWasteUsd: number;
  totalCacheSavingsUsd: number;
  totalTokens: number;
  averageCacheHitRate: number;
  sessions: SessionReport[];
}

export type SessionInput = AgentSession;
