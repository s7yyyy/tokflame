import type { TokenUsage } from "../adapters/types.js";
import type { CostBreakdown } from "./types.js";

/** USD per 1,000,000 tokens (offline reference rates) */
export interface ModelRate {
  inputPerM: number;
  cacheWritePerM: number;
  cacheReadPerM: number;
  outputPerM: number;
}

const RATE_TABLE: Array<{ match: RegExp; rate: ModelRate }> = [
  // Anthropic Claude 4.x / 3.x family
  {
    match: /claude[-_.]?opus[-_.]?4/i,
    rate: { inputPerM: 15.0, cacheWritePerM: 18.75, cacheReadPerM: 1.5, outputPerM: 75.0 },
  },
  {
    match: /claude[-_.]?sonnet[-_.]?(4|3[-_.]?7|3[-_.]?5)/i,
    rate: { inputPerM: 3.0, cacheWritePerM: 3.75, cacheReadPerM: 0.3, outputPerM: 15.0 },
  },
  {
    match: /claude[-_.]?haiku/i,
    rate: { inputPerM: 0.8, cacheWritePerM: 1.0, cacheReadPerM: 0.08, outputPerM: 4.0 },
  },
  // OpenAI Codex / GPT-5 / o-series
  {
    match: /gpt[-_.]?5[-_.]?codex/i,
    rate: { inputPerM: 2.5, cacheWritePerM: 2.5, cacheReadPerM: 0.25, outputPerM: 10.0 },
  },
  {
    match: /gpt[-_.]?5[-_.]?mini/i,
    rate: { inputPerM: 0.25, cacheWritePerM: 0.25, cacheReadPerM: 0.025, outputPerM: 2.0 },
  },
  {
    match: /gpt[-_.]?5/i,
    rate: { inputPerM: 2.0, cacheWritePerM: 2.0, cacheReadPerM: 0.2, outputPerM: 10.0 },
  },
  {
    match: /o3[-_.]?pro/i,
    rate: { inputPerM: 20.0, cacheWritePerM: 20.0, cacheReadPerM: 5.0, outputPerM: 80.0 },
  },
  {
    match: /\bo3\b/i,
    rate: { inputPerM: 2.0, cacheWritePerM: 2.0, cacheReadPerM: 0.5, outputPerM: 8.0 },
  },
  {
    match: /o4[-_.]?mini/i,
    rate: { inputPerM: 1.1, cacheWritePerM: 1.1, cacheReadPerM: 0.275, outputPerM: 4.4 },
  },
  {
    match: /gpt[-_.]?4\.1/i,
    rate: { inputPerM: 2.0, cacheWritePerM: 2.0, cacheReadPerM: 0.5, outputPerM: 8.0 },
  },
  // Google Gemini / Antigravity
  {
    match: /gemini[-_.]?(2\.5[-_.]?pro|3|4)|neon|carbon/i,
    rate: { inputPerM: 1.25, cacheWritePerM: 1.25, cacheReadPerM: 0.31, outputPerM: 10.0 },
  },
  {
    match: /gemini[-_.]?2\.5[-_.]?flash|flash|hydrogen/i,
    rate: { inputPerM: 0.15, cacheWritePerM: 0.15, cacheReadPerM: 0.0375, outputPerM: 0.6 },
  },
];

const DEFAULT_RATE: ModelRate = {
  inputPerM: 3.0,
  cacheWritePerM: 3.75,
  cacheReadPerM: 0.3,
  outputPerM: 15.0,
};

export function getModelRate(model: string): ModelRate {
  for (const entry of RATE_TABLE) {
    if (entry.match.test(model)) return entry.rate;
  }
  return DEFAULT_RATE;
}

export function computeTurnCost(model: string, usage: TokenUsage): CostBreakdown {
  const r = getModelRate(model);
  const inputUsd = (usage.inputTokens / 1_000_000) * r.inputPerM;
  const cacheWriteUsd = (usage.cacheCreationTokens / 1_000_000) * r.cacheWritePerM;
  const cacheReadUsd = (usage.cacheReadTokens / 1_000_000) * r.cacheReadPerM;
  const outputUsd = (usage.outputTokens / 1_000_000) * r.outputPerM;
  const totalUsd = inputUsd + cacheWriteUsd + cacheReadUsd + outputUsd;

  // Savings = difference between paying full input rate vs discounted cache read rate
  const cacheSavingsUsd = Math.max(
    0,
    (usage.cacheReadTokens / 1_000_000) * (r.inputPerM - r.cacheReadPerM),
  );

  return {
    inputUsd,
    cacheWriteUsd,
    cacheReadUsd,
    outputUsd,
    totalUsd,
    cacheSavingsUsd,
  };
}
