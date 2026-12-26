import type { AgentSession } from "../adapters/types.js";
import { runCacheAutopsy } from "./cache-autopsy.js";
import { buildFlamegraph } from "./flamegraph.js";
import { computeTurnCost } from "./pricing.js";
import type {
  AnalysisOptions,
  SessionReport,
  TokflameReport,
  ToolSummary,
  TurnAnalytics,
} from "./types.js";
import { runWasteDetector } from "./waste-detector.js";

export * from "./types.js";
export { computeTurnCost, getModelRate } from "./pricing.js";
export { redactProjectName, redactText } from "./redactor.js";

const SEVERITY_ORDER = { critical: 0, warning: 1, info: 2 } as const;

function computeGrade(wastePercent: number, cacheHitRate: number): "A" | "B" | "C" | "D" | "F" {
  const score = 100 - wastePercent * 1.15 - Math.max(0, 0.75 - cacheHitRate) * 45;
  if (score >= 86) return "A";
  if (score >= 72) return "B";
  if (score >= 56) return "C";
  if (score >= 40) return "D";
  return "F";
}

export function analyzeSession(
  session: AgentSession,
  options: AnalysisOptions = {},
): SessionReport {
  const turns: TurnAnalytics[] = session.turns.map((t) => {
    const cost = computeTurnCost(t.model, t.usage);
    const contextTokens =
      t.usage.inputTokens + t.usage.cacheCreationTokens + t.usage.cacheReadTokens;
    const totalTokens = contextTokens + t.usage.outputTokens;
    const cacheHitRate = contextTokens > 0 ? t.usage.cacheReadTokens / contextTokens : 0;

    return {
      id: t.id,
      index: t.index,
      timestamp: t.timestamp,
      durationMs: t.durationMs ?? 5_000,
      model: t.model,
      agentName: t.agentName,
      isSubagent: t.isSubagent,
      promptPreview: t.promptPreview,
      usage: t.usage,
      tools: t.tools,
      cost,
      totalTokens,
      contextTokens,
      cacheHitRate,
      cacheStatus: "healthy",
      isCompaction: t.isCompaction,
      wastedUsd: 0,
      findingIds: [],
    };
  });

  const cacheFindings = runCacheAutopsy(turns, options);
  const wasteFindings = runWasteDetector(turns, options);
  const findings = [...cacheFindings, ...wasteFindings].sort((a, b) => {
    const sevDiff = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (sevDiff !== 0) return sevDiff;
    return b.wastedUsd - a.wastedUsd;
  });

  const totalInputTokens = turns.reduce((s, t) => s + t.usage.inputTokens, 0);
  const totalCacheWriteTokens = turns.reduce((s, t) => s + t.usage.cacheCreationTokens, 0);
  const totalCacheReadTokens = turns.reduce((s, t) => s + t.usage.cacheReadTokens, 0);
  const totalOutputTokens = turns.reduce((s, t) => s + t.usage.outputTokens, 0);
  const totalContext = totalInputTokens + totalCacheWriteTokens + totalCacheReadTokens;
  const totalTokens = totalContext + totalOutputTokens;

  const totalCostUsd = turns.reduce((s, t) => s + t.cost.totalUsd, 0);
  const cacheSavingsUsd = turns.reduce((s, t) => s + t.cost.cacheSavingsUsd, 0);

  // Cap recoverable waste per turn to avoid double-counting overlapping causes
  const recoverableWasteUsd = Math.min(
    totalCostUsd * 0.85,
    turns.reduce((s, t) => s + Math.min(t.wastedUsd, t.cost.totalUsd * 0.85), 0),
  );
  const wastePercent = totalCostUsd > 0 ? (recoverableWasteUsd / totalCostUsd) * 100 : 0;
  const overallCacheHitRate = totalContext > 0 ? totalCacheReadTokens / totalContext : 0;

  // Tool aggregation
  const toolMap = new Map<string, ToolSummary>();
  for (const turn of turns) {
    for (const tool of turn.tools) {
      const existing = toolMap.get(tool.name) ?? {
        name: tool.name,
        mcpServer: tool.mcpServer,
        calls: 0,
        errors: 0,
        totalOutputBytes: 0,
        estimatedOutputTokens: 0,
      };
      existing.calls += 1;
      if (tool.isError) existing.errors += 1;
      existing.totalOutputBytes += tool.outputBytes;
      existing.estimatedOutputTokens += tool.outputTokensEst;
      toolMap.set(tool.name, existing);
    }
  }
  const topTools = Array.from(toolMap.values()).sort(
    (a, b) => b.totalOutputBytes - a.totalOutputBytes,
  );

  const subagentNames = new Set(turns.filter((t) => t.isSubagent).map((t) => t.agentName));
  const models = Array.from(new Set(turns.map((t) => t.model)));
  const flamegraph = buildFlamegraph(session.id, session.project, turns);

  return {
    id: session.id,
    agent: session.agent,
    project: session.project,
    filePath: session.filePath,
    isDemo: Boolean(session.isDemo),
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    durationMs: Math.max(0, session.endedAt - session.startedAt),
    models,
    turnCount: turns.length,
    subagentCount: subagentNames.size,
    totalTokens,
    totalInputTokens,
    totalCacheWriteTokens,
    totalCacheReadTokens,
    totalOutputTokens,
    totalCostUsd,
    cacheSavingsUsd,
    recoverableWasteUsd,
    wastePercent,
    overallCacheHitRate,
    healthGrade: computeGrade(wastePercent, overallCacheHitRate),
    turns,
    findings,
    flamegraph,
    topTools,
  };
}

export function analyzeSessions(
  sessions: AgentSession[],
  mode: "local" | "demo" | "file",
  options: AnalysisOptions = {},
): TokflameReport {
  const reports = sessions.map((s) => analyzeSession(s, options));
  const totalCostUsd = reports.reduce((s, r) => s + r.totalCostUsd, 0);
  const totalRecoverableWasteUsd = reports.reduce((s, r) => s + r.recoverableWasteUsd, 0);
  const totalCacheSavingsUsd = reports.reduce((s, r) => s + r.cacheSavingsUsd, 0);
  const totalTokens = reports.reduce((s, r) => s + r.totalTokens, 0);

  const totalContext = reports.reduce(
    (s, r) => s + r.totalInputTokens + r.totalCacheWriteTokens + r.totalCacheReadTokens,
    0,
  );
  const totalCacheRead = reports.reduce((s, r) => s + r.totalCacheReadTokens, 0);

  return {
    version: "0.1.0",
    mode,
    generatedAt: Date.now(),
    sessionCount: reports.length,
    totalCostUsd,
    totalRecoverableWasteUsd,
    totalCacheSavingsUsd,
    totalTokens,
    averageCacheHitRate: totalContext > 0 ? totalCacheRead / totalContext : 0,
    sessions: reports,
  };
}
