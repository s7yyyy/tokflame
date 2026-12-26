import type { FlameNode, TurnAnalytics } from "./types.js";

/**
 * Builds a Speedscope-friendly hierarchical flamegraph tree:
 *   Session -> Agent Lanes (main + subagents) -> Turns -> Tool Calls / Reasoning
 */
export function buildFlamegraph(
  sessionId: string,
  project: string,
  turns: TurnAnalytics[],
): FlameNode {
  const laneMap = new Map<string, TurnAnalytics[]>();
  for (const turn of turns) {
    const arr = laneMap.get(turn.agentName) ?? [];
    arr.push(turn);
    laneMap.set(turn.agentName, arr);
  }

  const agentChildren: FlameNode[] = [];

  for (const [agentName, laneTurns] of laneMap) {
    const turnNodes: FlameNode[] = laneTurns.map((turn) => {
      const toolChildren: FlameNode[] = [];
      const totalToolEst = turn.tools.reduce(
        (sum, tool) => sum + Math.max(250, tool.outputTokensEst),
        0,
      );

      // Show tool calls proportional to their payload footprint within the turn
      for (const tool of turn.tools) {
        const share =
          totalToolEst > 0
            ? Math.min(0.85, Math.max(250, tool.outputTokensEst) / Math.max(turn.totalTokens, totalToolEst))
            : 0;
        const toolTokens = Math.max(200, Math.round(turn.totalTokens * share));
        const toolCost = turn.cost.totalUsd * share;
        const isBloated = tool.outputBytes >= 16_000;
        toolChildren.push({
          id: `${turn.id}:${tool.id}`,
          name: tool.target ? `${tool.name} (${tool.target.slice(0, 42)})` : tool.name,
          kind: "tool",
          valueTokens: toolTokens,
          costUsd: toolCost,
          wastedUsd: tool.isError || isBloated ? turn.wastedUsd * Math.max(0.25, share) : 0,
          cacheStatus: turn.cacheStatus,
          cacheHitRate: turn.cacheHitRate,
          model: turn.model,
          turnId: turn.id,
          meta: {
            toolName: tool.name,
            mcpServer: tool.mcpServer ?? "",
            outputKb: Number((tool.outputBytes / 1024).toFixed(1)),
            outputTokensEst: tool.outputTokensEst,
            isError: tool.isError,
            target: tool.target ?? "",
          },
          children: [],
        });
      }

      return {
        id: turn.id,
        name: `Turn #${turn.index}${turn.promptPreview ? ` · ${turn.promptPreview.slice(0, 46)}` : ""}`,
        kind: "turn",
        valueTokens: Math.max(1, turn.totalTokens),
        costUsd: turn.cost.totalUsd,
        wastedUsd: Math.min(turn.wastedUsd, turn.cost.totalUsd),
        cacheStatus: turn.cacheStatus,
        cacheHitRate: turn.cacheHitRate,
        model: turn.model,
        durationMs: turn.durationMs,
        turnId: turn.id,
        meta: {
          turnIndex: turn.index,
          inputTokens: turn.usage.inputTokens,
          cacheWriteTokens: turn.usage.cacheCreationTokens,
          cacheReadTokens: turn.usage.cacheReadTokens,
          outputTokens: turn.usage.outputTokens,
          reasoningTokens: turn.usage.reasoningTokens ?? 0,
          toolCount: turn.tools.length,
          findings: turn.findingIds.length,
        },
        children: toolChildren,
      };
    });

    const laneTokens = laneTurns.reduce((s, t) => s + t.totalTokens, 0);
    const laneCost = laneTurns.reduce((s, t) => s + t.cost.totalUsd, 0);
    const laneWaste = laneTurns.reduce((s, t) => s + Math.min(t.wastedUsd, t.cost.totalUsd), 0);
    const laneContext = laneTurns.reduce((s, t) => s + t.contextTokens, 0);
    const laneCacheRead = laneTurns.reduce((s, t) => s + t.usage.cacheReadTokens, 0);

    agentChildren.push({
      id: `${sessionId}:${agentName}`,
      name: agentName === "main" ? "main thread" : agentName,
      kind: "agent",
      valueTokens: Math.max(1, laneTokens),
      costUsd: laneCost,
      wastedUsd: laneWaste,
      cacheHitRate: laneContext > 0 ? laneCacheRead / laneContext : 0,
      durationMs: laneTurns.reduce((s, t) => s + t.durationMs, 0),
      meta: {
        turns: laneTurns.length,
        isSubagent: agentName !== "main",
      },
      children: turnNodes,
    });
  }

  const totalTokens = turns.reduce((s, t) => s + t.totalTokens, 0);
  const totalCost = turns.reduce((s, t) => s + t.cost.totalUsd, 0);
  const totalWaste = turns.reduce((s, t) => s + Math.min(t.wastedUsd, t.cost.totalUsd), 0);
  const totalContext = turns.reduce((s, t) => s + t.contextTokens, 0);
  const totalCacheRead = turns.reduce((s, t) => s + t.usage.cacheReadTokens, 0);

  return {
    id: sessionId,
    name: `${project} (${turns.length} turns)`,
    kind: "session",
    valueTokens: Math.max(1, totalTokens),
    costUsd: totalCost,
    wastedUsd: totalWaste,
    cacheHitRate: totalContext > 0 ? totalCacheRead / totalContext : 0,
    durationMs: turns.reduce((s, t) => s + t.durationMs, 0),
    children: agentChildren,
  };
}
