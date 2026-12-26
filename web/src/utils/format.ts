import { CURRENCY_RATES, type CurrencyCode, type Locale } from "../settings";
import { localizeCacheStatus } from "../i18n";
import type { CacheStatus } from "../types";

export function fmtUsd(v: number, currency: CurrencyCode = "USD"): string {
  const cfg = CURRENCY_RATES[currency] ?? CURRENCY_RATES.USD;
  const converted = v * cfg.rate;
  if (converted === 0) return `${cfg.symbol}0.00`;
  if (converted < 0.01) return `${cfg.symbol}${converted.toFixed(4)}`;
  return `${cfg.symbol}${converted.toFixed(2)}`;
}

export function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.round(n));
}

export function fmtPct(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

export function fmtDuration(ms: number): string {
  if (ms < 1_000) return `${Math.round(ms)}ms`;
  const sec = Math.round(ms / 1000);
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export function cacheStatusMeta(
  status?: CacheStatus,
  locale: Locale = "en",
): {
  label: string;
  badgeClass: string;
  barColor: string;
} {
  const label = localizeCacheStatus(status, locale);
  switch (status) {
    case "ttl-miss":
      return {
        label,
        badgeClass: "bg-amber-500/20 text-amber-300 border-amber-500/40",
        barColor: "#d97706",
      };
    case "prefix-mutation":
      return {
        label,
        badgeClass: "bg-rose-500/20 text-rose-300 border-rose-500/40",
        barColor: "#e11d48",
      };
    case "model-switch":
      return {
        label,
        badgeClass: "bg-violet-500/20 text-violet-300 border-violet-500/40",
        barColor: "#7c3aed",
      };
    case "compaction":
      return {
        label,
        badgeClass: "bg-sky-500/20 text-sky-300 border-sky-500/40",
        barColor: "#0284c7",
      };
    case "cold-start":
      return {
        label,
        badgeClass: "bg-slate-600/30 text-slate-300 border-slate-500/40",
        barColor: "#475569",
      };
    case "healthy":
    default:
      return {
        label,
        badgeClass: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
        barColor: "#059669",
      };
  }
}

export function gradeColor(grade: "A" | "B" | "C" | "D" | "F"): string {
  switch (grade) {
    case "A":
      return "bg-emerald-500/15 text-emerald-300 border-emerald-500/40";
    case "B":
      return "bg-teal-500/15 text-teal-300 border-teal-500/40";
    case "C":
      return "bg-amber-500/15 text-amber-300 border-amber-500/40";
    case "D":
      return "bg-orange-500/15 text-orange-300 border-orange-500/40";
    case "F":
      return "bg-rose-500/15 text-rose-300 border-rose-500/40";
  }
}

export function agentBadgeClass(agent: string): string {
  switch (agent) {
    case "claude-code":
      return "bg-orange-500/15 text-orange-300 border-orange-500/30";
    case "codex":
      return "bg-emerald-500/15 text-emerald-300 border-emerald-500/30";
    case "gemini-cli":
      return "bg-sky-500/15 text-sky-300 border-sky-500/30";
    case "opencode":
      return "bg-violet-500/15 text-violet-300 border-violet-500/30";
    case "cursor":
      return "bg-cyan-500/15 text-cyan-300 border-cyan-500/30";
    case "antigravity":
      return "bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30";
    case "cc-haha":
      return "bg-pink-500/15 text-pink-300 border-pink-500/30";
    default:
      return "bg-slate-800 text-slate-300 border-slate-700";
  }
}
