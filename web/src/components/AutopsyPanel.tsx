import React from "react";
import { AlertOctagon, AlertTriangle, CheckCircle2, Info, Sparkles } from "lucide-react";
import { getDict, localizeFinding } from "../i18n";
import type { CurrencyCode, Locale } from "../settings";
import type { AutopsyFinding } from "../types";
import { fmtUsd } from "../utils/format";

interface AutopsyPanelProps {
  findings: AutopsyFinding[];
  activeFindingId: string | null;
  onSelectFinding: (finding: AutopsyFinding | null) => void;
  locale: Locale;
  currency: CurrencyCode;
}

export const AutopsyPanel: React.FC<AutopsyPanelProps> = ({
  findings,
  activeFindingId,
  onSelectFinding,
  locale,
  currency,
}) => {
  const t = getDict(locale);

  return (
    <div className="rounded-xl border border-slate-800/90 bg-[#0d1320] shadow-xl flex flex-col h-full">
      <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-3 bg-[#101726] rounded-t-xl">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-rose-400" />
          <h3 className="text-sm font-semibold text-slate-100">{t.autopsyTitle}</h3>
        </div>
        <span className="font-mono text-xs px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
          {findings.length} {findings.length === 1 ? t.issueUnit : t.issuesUnit}
        </span>
      </div>

      <div className="p-3 space-y-2.5 overflow-y-auto max-h-[680px]">
        {findings.length === 0 ? (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-center">
            <CheckCircle2 className="h-7 w-7 text-emerald-400 mx-auto mb-2" />
            <p className="text-sm font-semibold text-emerald-200">{t.cleanSessionTitle}</p>
            <p className="text-xs text-emerald-300/80 mt-1">{t.cleanSessionDesc}</p>
          </div>
        ) : (
          findings.map((finding) => {
            const loc = localizeFinding(finding, locale);
            const active = activeFindingId === finding.id;
            const Icon =
              finding.severity === "critical"
                ? AlertOctagon
                : finding.severity === "warning"
                  ? AlertTriangle
                  : Info;
            const sevColor =
              finding.severity === "critical"
                ? "text-rose-400 border-rose-500/35 bg-rose-500/10"
                : finding.severity === "warning"
                  ? "text-amber-300 border-amber-500/35 bg-amber-500/10"
                  : "text-sky-300 border-sky-500/35 bg-sky-500/10";

            return (
              <button
                key={finding.id}
                type="button"
                onClick={() => onSelectFinding(active ? null : finding)}
                className={`w-full text-left rounded-lg border p-3 transition-all ${
                  active
                    ? "border-amber-400 bg-amber-500/10 ring-1 ring-amber-400/40"
                    : "border-slate-800 bg-slate-900/60 hover:border-slate-700 hover:bg-slate-900"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    <span className={`mt-0.5 rounded p-1 border shrink-0 ${sevColor}`}>
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <span className="text-xs font-semibold text-slate-100 leading-snug">
                      {loc.title}
                    </span>
                  </div>
                  {finding.wastedUsd > 0.005 && (
                    <span className="shrink-0 font-mono text-[11px] font-bold text-rose-300 bg-rose-500/15 border border-rose-500/30 rounded px-1.5 py-0.5">
                      -{fmtUsd(finding.wastedUsd, currency)}
                    </span>
                  )}
                </div>

                {loc.evidence && (
                  <div className="mt-2 inline-block font-mono text-[10px] text-slate-300 bg-slate-950/70 border border-slate-800 rounded px-2 py-0.5">
                    {loc.evidence}
                  </div>
                )}

                <p className="mt-2 text-xs text-slate-400 leading-relaxed">{loc.detail}</p>

                <div className="mt-2.5 rounded-md bg-slate-950/80 border border-slate-800/80 px-2.5 py-1.5 text-[11px] text-emerald-300/90">
                  <span className="font-semibold text-emerald-400">{t.fixLabel} </span>
                  {loc.suggestion}
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
