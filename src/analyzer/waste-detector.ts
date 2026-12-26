import { getModelRate } from "./pricing.js";
import type { AnalysisOptions, AutopsyFinding, TurnAnalytics } from "./types.js";

export function runWasteDetector(
  turns: TurnAnalytics[],
  options: AnalysisOptions = {},
): AutopsyFinding[] {
  const bloatBytesThreshold = Math.max(4, options.toolBloatKb ?? 16) * 1024;
  const startupTaxThreshold = options.startupTaxTokens ?? 28_000;
  const findings: AutopsyFinding[] = [];
  if (turns.length === 0) return findings;

  // 1. Giant Tool Output Bloat (with compounding downstream cost across remaining turns!)
  for (let i = 0; i < turns.length; i++) {
    const turn = turns[i]!;
    const remainingSameLane = turns
      .slice(i + 1)
      .filter((t) => t.agentName === turn.agentName).length;

    for (const tool of turn.tools) {
      if (tool.outputBytes >= bloatBytesThreshold) {
        const excessTokens = Math.max(0, tool.outputTokensEst - 1_500);
        const rate = getModelRate(turn.model);
        // Compounding cost: written once into cache/input + re-read on every remaining turn in lane
        const writeCost = (excessTokens / 1_000_000) * rate.cacheWritePerM;
        const replayCost =
          (excessTokens / 1_000_000) * rate.cacheReadPerM * Math.min(remainingSameLane, 12);
        const wastedUsd = writeCost + replayCost;

        const id = `bloat-${turn.id}-${tool.id}`;
        const kb = (tool.outputBytes / 1024).toFixed(1);
        findings.push({
          id,
          severity: tool.outputBytes >= 45_000 ? "critical" : "warning",
          category: "tool-bloat",
          title: `Oversized ${tool.name} output (${kb} KB ≈ ${(tool.outputTokensEst / 1000).toFixed(1)}K tokens) at Turn #${turn.index}`,
          detail: `${tool.name}${tool.target ? ` (${tool.target})` : ""} dumped ${kb} KB into context, compounding across ${remainingSameLane} downstream turn(s).`,
          suggestion:
            "Pipe verbose test/build commands through tail/grep or use concise reporters (e.g. `--reporter=dot`, `| tail -n 80`) to avoid paying for raw logs on every follow-up turn.",
          affectedTurnIds: [turn.id],
          wastedUsd,
          wastedTokens: excessTokens * (1 + Math.min(remainingSameLane, 12)),
          evidence: `${kb} KB output · echoed ${remainingSameLane}x downstream`,
          params: {
            toolName: tool.name,
            target: tool.target ?? "",
            kb,
            tokensK: (tool.outputTokensEst / 1000).toFixed(1),
            turnIndex: turn.index,
            downstream: remainingSameLane,
          },
        });

        turn.wastedUsd += wastedUsd;
        turn.findingIds.push(id);
      }
    }
  }

  // 2. Consecutive Failing Retry Loop Detector (per agent lane)
  const lanes = new Map<string, TurnAnalytics[]>();
  for (const t of turns) {
    const arr = lanes.get(t.agentName) ?? [];
    arr.push(t);
    lanes.set(t.agentName, arr);
  }

  for (const [lane, laneTurns] of lanes) {
    let streak: TurnAnalytics[] = [];
    const flushStreak = () => {
      if (streak.length >= 3) {
        // Consider turns after the first failure as avoidable retry burn
        const wastedTurns = streak.slice(1);
        const wastedUsd = wastedTurns.reduce((acc, t) => acc + t.cost.totalUsd * 0.75, 0);
        const wastedTokens = wastedTurns.reduce((acc, t) => acc + t.totalTokens, 0);
        const first = streak[0]!;
        const last = streak[streak.length - 1]!;
        const sampleErr =
          streak
            .flatMap((t) => t.tools)
            .find((tool) => tool.isError && tool.errorSnippet)?.errorSnippet ??
          "Repeated failing tool executions";

        const id = `loop-${lane}-${first.id}`;
        findings.push({
          id,
          severity: streak.length >= 4 ? "critical" : "warning",
          category: "retry-loop",
          title: `${streak.length}-turn failing retry loop on ${lane} (Turns #${first.index}–#${last.index})`,
          detail: `${streak.length} consecutive turns hit tool errors without converging. Last error: "${sampleErr}".`,
          suggestion:
            "Pause after 2 failed retries, inspect the failing assertion manually, or isolate a minimal reproduction test before letting the agent keep editing.",
          affectedTurnIds: streak.map((t) => t.id),
          wastedUsd,
          wastedTokens,
          evidence: `${streak.length} consecutive failing turns`,
          params: {
            count: streak.length,
            lane,
            firstIndex: first.index,
            lastIndex: last.index,
            sampleErr,
          },
        });

        for (const t of wastedTurns) {
          t.wastedUsd += t.cost.totalUsd * 0.75;
          t.findingIds.push(id);
        }
      }
      streak = [];
    };

    for (const turn of laneTurns) {
      const hasError = turn.tools.some((tool) => tool.isError);
      if (hasError) {
        streak.push(turn);
      } else {
        flushStreak();
      }
    }
    flushStreak();
  }

  // 3. Redundant Full-File Reads (>= 3 reads of the exact same file target)
  const readHits = new Map<string, { turns: TurnAnalytics[]; totalTokens: number }>();
  for (const turn of turns) {
    for (const tool of turn.tools) {
      if (
        tool.target &&
        /^(read|view_file|read_file|cat)$/i.test(tool.name) &&
        tool.outputBytes >= 4_000
      ) {
        const key = tool.target;
        const entry = readHits.get(key) ?? { turns: [], totalTokens: 0 };
        entry.turns.push(turn);
        entry.totalTokens += tool.outputTokensEst;
        readHits.set(key, entry);
      }
    }
  }

  for (const [fileTarget, data] of readHits) {
    if (data.turns.length >= 3) {
      const uniqueTurns = Array.from(new Set(data.turns));
      const redundantTokens = Math.round((data.totalTokens / data.turns.length) * (data.turns.length - 1));
      const rate = getModelRate(uniqueTurns[0]!.model);
      const wastedUsd = (redundantTokens / 1_000_000) * rate.cacheWritePerM;
      const id = `reread-${fileTarget.replace(/[^a-zA-Z0-9]/g, "_").slice(-24)}`;

      findings.push({
        id,
        severity: "warning",
        category: "redundant-read",
        title: `File "${fileTarget}" read ${data.turns.length}x in one session`,
        detail: `Repeated full-file reads injected ~${(redundantTokens / 1000).toFixed(1)}K duplicate tokens into context across Turns ${uniqueTurns.map((t) => `#${t.index}`).join(", ")}.`,
        suggestion:
          "Use targeted line-range reads or grep snippets once the file is already in context instead of re-reading the entire file.",
        affectedTurnIds: uniqueTurns.map((t) => t.id),
        wastedUsd,
        wastedTokens: redundantTokens,
        evidence: `${data.turns.length} full reads · ~${(redundantTokens / 1000).toFixed(1)}K duplicate tokens`,
        params: {
          fileTarget,
          count: data.turns.length,
          dupK: (redundantTokens / 1000).toFixed(1),
          turns: uniqueTurns.map((t) => `#${t.index}`).join(", "),
        },
      });

      for (const t of uniqueTurns.slice(1)) {
        t.wastedUsd += wastedUsd / Math.max(1, uniqueTurns.length - 1);
        t.findingIds.push(id);
      }
    }
  }

  // 4. Heavy Startup / MCP Baseline Tax on Turn 1
  const firstMain = turns.find((t) => !t.isSubagent) ?? turns[0]!;
  const startupTokens = firstMain.usage.cacheCreationTokens + firstMain.usage.inputTokens;
  if (startupTokens >= startupTaxThreshold) {
    const mcpServers = Array.from(
      new Set(
        turns
          .flatMap((t) => t.tools)
          .map((tool) => tool.mcpServer)
          .filter((s): s is string => Boolean(s)),
      ),
    );
    const excessBaseline = startupTokens - 15_000;
    const rate = getModelRate(firstMain.model);
    const wastedUsd = (excessBaseline / 1_000_000) * rate.cacheWritePerM;
    const id = `baseline-${firstMain.id}`;

    findings.push({
      id,
      severity: startupTokens >= 45_000 ? "warning" : "info",
      category: "mcp-baseline-tax",
      title: `Heavy startup context tax: ${(startupTokens / 1000).toFixed(1)}K tokens on Turn #1`,
      detail: `Every fresh session starts by paying for ${(startupTokens / 1000).toFixed(1)}K baseline tokens (system prompt + rules + MCP tool schemas${mcpServers.length ? `: ${mcpServers.join(", ")}` : ""}).`,
      suggestion:
        "Disable unused MCP servers per project, trim stale CLAUDE.md/AGENTS.md sections, or switch verbose skills to lazy/on-demand loading.",
      affectedTurnIds: [firstMain.id],
      wastedUsd,
      wastedTokens: excessBaseline,
      evidence: `${(startupTokens / 1000).toFixed(1)}K Turn #1 prefix${mcpServers.length ? ` · MCPs: ${mcpServers.join(", ")}` : ""}`,
      params: {
        startupK: (startupTokens / 1000).toFixed(1),
        mcps: mcpServers.join(", "),
      },
    });

    firstMain.findingIds.push(id);
  }

  return findings;
}
