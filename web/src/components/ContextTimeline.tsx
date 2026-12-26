import React from "react";
import { Activity } from "lucide-react";
import { getDict } from "../i18n";
import type { CurrencyCode, Locale } from "../settings";
import type { TurnAnalytics } from "../types";
import { cacheStatusMeta, fmtPct, fmtTokens, fmtUsd } from "../utils/format";

interface ContextTimelineProps {
  turns: TurnAnalytics[];
  selectedTurnId: string | null;
  highlightedTurnIds: Set<string>;
  onSelectTurn: (turnId: string) => void;
  locale: Locale;
  currency: CurrencyCode;
}

export const ContextTimeline: React.FC<ContextTimelineProps> = ({
  turns,
  selectedTurnId,
  highlightedTurnIds,
  onSelectTurn,
  locale,
  currency,
}) => {
  const t = getDict(locale);
  const maxTokens = Math.max(1, ...turns.map((turn) => turn.totalTokens));

  return (
    <div className="rounded-xl border border-slate-800/90 bg-[#0d1320] p-4 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-sky-400" />
          <h3 className="text-sm font-semibold text-slate-100">{t.timelineTitle}</h3>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500/85" /> {t.cacheRead}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-amber-500/90" /> {t.cacheWrite}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-orange-500" /> {t.uncachedInput}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-indigo-400" /> {t.output}
          </span>
        </div>
      </div>

      <div className="flex items-end gap-1.5 h-40 pt-5 pb-1 px-1 overflow-x-auto">
        {turns.map((turn) => {
          const totalH = Math.max(6, (turn.totalTokens / maxTokens) * 100);
          const readPct = turn.totalTokens > 0 ? (turn.usage.cacheReadTokens / turn.totalTokens) * 100 : 0;
          const writePct =
            turn.totalTokens > 0 ? (turn.usage.cacheCreationTokens / turn.totalTokens) * 100 : 0;
          const inputPct = turn.totalTokens > 0 ? (turn.usage.inputTokens / turn.totalTokens) * 100 : 0;
          const outputPct = turn.totalTokens > 0 ? (turn.usage.outputTokens / turn.totalTokens) * 100 : 0;

          const isSelected = selectedTurnId === turn.id;
          const isHighlighted = highlightedTurnIds.has(turn.id);
          const isCacheMiss =
            turn.cacheStatus === "ttl-miss" ||
            turn.cacheStatus === "prefix-mutation" ||
            turn.cacheStatus === "model-switch";

          return (
            <button
              key={turn.id}
              type="button"
              onClick={() => onSelectTurn(turn.id)}
              title={`#${turn.index} (${turn.agentName}) — ${fmtTokens(turn.totalTokens)} tok · ${fmtUsd(turn.cost.totalUsd, currency)} · ${fmtPct(turn.cacheHitRate)} · ${cacheStatusMeta(turn.cacheStatus, locale).label}`}
              className="group relative flex-1 min-w-[26px] h-full flex flex-col justify-end items-center focus:outline-none"
            >
              {isCacheMiss && (
                <span className="absolute -top-4 text-[9px] font-bold px-1 rounded bg-rose-500/25 text-rose-300 border border-rose-500/40 whitespace-nowrap">
                  {t.missTag}
                </span>
              )}
              <div
                style={{ height: `${totalH}%` }}
                className={`w-full max-w-[38px] rounded-t-md overflow-hidden flex flex-col-reverse transition-all ${
                  isSelected || isHighlighted
                    ? "ring-2 ring-amber-400 brightness-115 scale-x-105"
                    : "opacity-85 group-hover:opacity-100"
                }`}
              >
                <div style={{ height: `${readPct}%` }} className="bg-emerald-500/85 w-full" />
                <div style={{ height: `${writePct}%` }} className="bg-amber-500/90 w-full" />
                <div style={{ height: `${inputPct}%` }} className="bg-orange-500 w-full" />
                <div style={{ height: `${outputPct}%` }} className="bg-indigo-400 w-full" />
              </div>
              <span
                className={`mt-1.5 font-mono text-[10px] ${
                  isSelected ? "text-amber-300 font-bold" : "text-slate-500 group-hover:text-slate-300"
                }`}
              >
                #{turn.index}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
