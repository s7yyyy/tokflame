import { getModelRate } from "./pricing.js";
import type { AnalysisOptions, AutopsyFinding, CacheStatus, TurnAnalytics } from "./types.js";

function formatDuration(ms: number): string {
  const totalSec = Math.round(ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return min > 0 ? `${min}m ${sec}s` : `${sec}s`;
}

/**
 * Traces each agent lane independently (`main`, `subagent:*`) so parallel subagent
 * calls do not trigger false cache-miss alarms on the main conversation thread.
 */
export function runCacheAutopsy(
  turns: TurnAnalytics[],
  options: AnalysisOptions = {},
): AutopsyFinding[] {
  const ttlMinutes = options.cacheTtlMinutes ?? 5;
  const ttlThresholdMs = ttlMinutes * 60_000;
  const findings: AutopsyFinding[] = [];
  const lastTurnByLane = new Map<string, TurnAnalytics>();

  for (const turn of turns) {
    const prev = lastTurnByLane.get(turn.agentName);
    lastTurnByLane.set(turn.agentName, turn);

    if (!prev) {
      turn.cacheStatus = "cold-start";
      continue;
    }

    const gapMs = Math.max(0, turn.timestamp - prev.timestamp);
    turn.gapFromPrevMs = gapMs;

    const prevWarmContext = prev.usage.cacheReadTokens + prev.usage.cacheCreationTokens + prev.usage.inputTokens;
    const prevHadWarmCache = prevWarmContext >= 10_000;
    const currFreshRebuild = turn.usage.cacheCreationTokens + turn.usage.inputTokens;

    const isCompactionDrop =
      prevHadWarmCache &&
      turn.cacheHitRate < 0.25 &&
      currFreshRebuild >= 8_000 &&
      (Boolean(turn.isCompaction) ||
        (prev.contextTokens > 0 && turn.contextTokens < prev.contextTokens * 0.65));

    // Did cache collapse sharply on a warm thread?
    const cacheDropped =
      isCompactionDrop ||
      (prevHadWarmCache &&
        turn.cacheHitRate < 0.25 &&
        currFreshRebuild >= Math.max(10_000, prevWarmContext * 0.5));

    if (!cacheDropped) {
      if (turn.isSubagent && turn.cacheHitRate < 0.2) {
        turn.cacheStatus = "cold-start";
      } else {
        turn.cacheStatus = "healthy";
      }
      continue;
    }

    const rate = getModelRate(turn.model);
    // Extra cost paid to rebuild instead of hitting prompt cache
    const rebuildRate = turn.usage.cacheCreationTokens > 0 ? rate.cacheWritePerM : rate.inputPerM;
    const wastedUsd = Math.max(
      0,
      (currFreshRebuild / 1_000_000) * (rebuildRate - rate.cacheReadPerM),
    );

    let status: CacheStatus;
    let finding: AutopsyFinding;

    if (turn.model !== prev.model) {
      status = "model-switch";
      finding = {
        id: `cache-model-${turn.id}`,
        severity: wastedUsd >= 0.5 ? "critical" : "warning",
        category: "cache-model-switch",
        title: `Mid-session model switch invalidated ${(currFreshRebuild / 1000).toFixed(1)}K cached tokens`,
        detail: `Turn #${turn.index} switched from ${prev.model} → ${turn.model}, forcing a full cold cache write across the entire prompt prefix.`,
        suggestion:
          "Hand off a concise summary to a fresh session (or spawn a scoped subagent) instead of switching models mid-thread with a >100K context.",
        affectedTurnIds: [turn.id],
        wastedUsd,
        wastedTokens: currFreshRebuild,
        evidence: `${prev.model} → ${turn.model} (${Math.round(prev.cacheHitRate * 100)}% → ${Math.round(turn.cacheHitRate * 100)}% hit)`,
        params: {
          turnIndex: turn.index,
          prevModel: prev.model,
          nextModel: turn.model,
          rebuiltK: (currFreshRebuild / 1000).toFixed(1),
        },
      };
    } else if (
      turn.isCompaction ||
      (prev.contextTokens > 0 && turn.contextTokens < prev.contextTokens * 0.65)
    ) {
      status = "compaction";
      finding = {
        id: `cache-compact-${turn.id}`,
        severity: "info",
        category: "cache-compaction",
        title: `Context compaction reset prompt cache at Turn #${turn.index}`,
        detail: `Context shrank from ${(prev.contextTokens / 1000).toFixed(1)}K to ${(turn.contextTokens / 1000).toFixed(1)}K tokens after compaction, rebuilding ${(currFreshRebuild / 1000).toFixed(1)}K tokens.`,
        suggestion:
          "Compaction prevents runaway context growth, but triggering it too frequently breaks cache warmth. Trim oversized tool outputs earlier to delay compaction.",
        affectedTurnIds: [turn.id],
        wastedUsd: wastedUsd * 0.4,
        wastedTokens: currFreshRebuild,
        evidence: `${(prev.contextTokens / 1000).toFixed(1)}K → ${(turn.contextTokens / 1000).toFixed(1)}K context`,
        params: {
          turnIndex: turn.index,
          prevK: (prev.contextTokens / 1000).toFixed(1),
          currK: (turn.contextTokens / 1000).toFixed(1),
          rebuiltK: (currFreshRebuild / 1000).toFixed(1),
        },
      };
    } else if (gapMs >= ttlThresholdMs) {
      status = "ttl-miss";
      finding = {
        id: `cache-ttl-${turn.id}`,
        severity: wastedUsd >= 0.3 ? "critical" : "warning",
        category: "cache-ttl",
        title: `${ttlMinutes}-min Cache TTL expired after ${formatDuration(gapMs)} idle gap (Turn #${turn.index})`,
        detail: `Paused ${formatDuration(gapMs)} between Turn #${prev.index} and Turn #${turn.index}. Cache hit rate collapsed from ${Math.round(prev.cacheHitRate * 100)}% to ${Math.round(turn.cacheHitRate * 100)}%, forcing a ${(currFreshRebuild / 1000).toFixed(1)}K rebuild.`,
        suggestion:
          "Batch follow-up prompts inside the warm cache window, enable 1-hour extended prompt caching when available, or start a clean session after long breaks.",
        affectedTurnIds: [turn.id],
        wastedUsd,
        wastedTokens: currFreshRebuild,
        evidence: `Idle ${formatDuration(gapMs)} · rebuilt ${(currFreshRebuild / 1000).toFixed(1)}K tokens`,
        params: {
          ttlMinutes,
          turnIndex: turn.index,
          prevIndex: prev.index,
          gap: formatDuration(gapMs),
          prevHit: Math.round(prev.cacheHitRate * 100),
          currHit: Math.round(turn.cacheHitRate * 100),
          rebuiltK: (currFreshRebuild / 1000).toFixed(1),
        },
      };
    } else {
      status = "prefix-mutation";
      finding = {
        id: `cache-prefix-${turn.id}`,
        severity: "critical",
        category: "cache-prefix-mutation",
        title: `Unexpected prefix cache invalidation after only ${formatDuration(gapMs)} (Turn #${turn.index})`,
        detail: `Same model (${turn.model}) and well inside the ${ttlMinutes}-min TTL, yet cache hit collapsed from ${Math.round(prev.cacheHitRate * 100)}% to ${Math.round(turn.cacheHitRate * 100)}%.`,
        suggestion:
          "Check for unstable prefix mutations: dynamic timestamps in system instructions, MCP servers toggling tool definitions mid-session, or hooks rewriting CLAUDE.md.",
        affectedTurnIds: [turn.id],
        wastedUsd,
        wastedTokens: currFreshRebuild,
        evidence: `Gap ${formatDuration(gapMs)} · same model · ${(currFreshRebuild / 1000).toFixed(1)}K uncached`,
        params: {
          ttlMinutes,
          turnIndex: turn.index,
          model: turn.model,
          gap: formatDuration(gapMs),
          prevHit: Math.round(prev.cacheHitRate * 100),
          currHit: Math.round(turn.cacheHitRate * 100),
        },
      };
    }

    turn.cacheStatus = status;
    turn.wastedUsd += finding.wastedUsd;
    turn.findingIds.push(finding.id);
    findings.push(finding);
  }

  return findings;
}
