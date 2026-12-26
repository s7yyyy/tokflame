import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Cpu,
  Flame,
  FolderGit2,
  Globe,
  Layers,
  Settings,
  Share2,
  ShieldCheck,
  Terminal,
  Upload,
  Wrench,
  Zap,
} from "lucide-react";
import { AutopsyPanel } from "./components/AutopsyPanel";
import { ContextTimeline } from "./components/ContextTimeline";
import { FlamegraphView } from "./components/FlamegraphView";
import { SettingsModal } from "./components/SettingsModal";
import { ShareCardModal } from "./components/ShareCardModal";
import { getDict } from "./i18n";
import { loadSettings, saveSettings, type AppSettings } from "./settings";
import type { AutopsyFinding, SessionReport, TokflameReport } from "./types";
import {
  agentBadgeClass,
  cacheStatusMeta,
  fmtDuration,
  fmtPct,
  fmtTokens,
  fmtUsd,
  gradeColor,
} from "./utils/format";

export const App: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [report, setReport] = useState<TokflameReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [selectedTurnId, setSelectedTurnId] = useState<string | null>(null);
  const [activeFinding, setActiveFinding] = useState<AutopsyFinding | null>(null);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const t = getDict(settings.locale);

  const updateSettings = (next: AppSettings) => {
    setSettings(next);
    saveSettings(next);
  };

  const loadReport = useCallback(async (ttlMin: number, bloatKb: number) => {
    try {
      const res = await fetch(`/api/report?ttlMin=${ttlMin}&bloatKb=${bloatKb}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as TokflameReport;
      setReport(data);
      setSelectedSessionId((prev) =>
        prev && data.sessions.some((s) => s.id === prev) ? prev : (data.sessions[0]?.id ?? null),
      );
      setActiveFinding(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load tokflame report");
    }
  }, []);

  useEffect(() => {
    void loadReport(settings.cacheTtlMinutes, settings.toolBloatKb);
  }, [loadReport, settings.cacheTtlMinutes, settings.toolBloatKb]);

  const currentSession: SessionReport | null = useMemo(() => {
    if (!report || report.sessions.length === 0) return null;
    return report.sessions.find((s) => s.id === selectedSessionId) ?? report.sessions[0] ?? null;
  }, [report, selectedSessionId]);

  const highlightedTurnIds = useMemo(() => {
    if (!activeFinding) return new Set<string>();
    return new Set(activeFinding.affectedTurnIds);
  }, [activeFinding]);

  const selectedTurn = useMemo(() => {
    if (!currentSession || !selectedTurnId) return null;
    return currentSession.turns.find((turn) => turn.id === selectedTurnId) ?? null;
  }, [currentSession, selectedTurnId]);

  const handleUploadFile = async (file: File) => {
    setUploading(true);
    setError(null);
    try {
      const text = await file.text();
      const res = await fetch("/api/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: file.name,
          content: text,
          ttlMin: settings.cacheTtlMinutes,
          bloatKb: settings.toolBloatKb,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `Upload failed (${res.status})`);
      }
      const updated = (await res.json()) as TokflameReport;
      setReport(updated);
      if (updated.sessions[0]) {
        setSelectedSessionId(updated.sessions[0].id);
        setSelectedTurnId(null);
        setActiveFinding(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to parse uploaded log file");
    } finally {
      setUploading(false);
    }
  };

  if (error && !report) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="max-w-md rounded-xl border border-rose-500/40 bg-rose-950/20 p-6 text-center">
          <AlertTriangle className="h-8 w-8 text-rose-400 mx-auto mb-2" />
          <h1 className="text-base font-semibold text-rose-200">{t.loadErrorTitle}</h1>
          <p className="text-xs text-rose-300/80 mt-1">{error}</p>
        </div>
      </div>
    );
  }

  if (!report || !currentSession) {
    return (
      <div className="min-h-screen flex items-center justify-center text-slate-400 text-sm">
        {t.loading}
      </div>
    );
  }

  const hasWaste = currentSession.recoverableWasteUsd > 0.005;

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100 pb-12">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#090d16]/90 backdrop-blur-md">
        <div className="max-w-[1480px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-lg bg-gradient-to-br from-orange-500 to-rose-600 flex items-center justify-center shadow-lg shadow-orange-500/20">
                <Flame className="h-4 w-4 text-white" />
              </div>
              <span className="font-bold tracking-tight text-base text-white">tokflame</span>
            </div>

            <span className="hidden md:inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
              <ShieldCheck className="h-3 w-3" /> {t.localBadge}
            </span>

            {report.mode === "demo" && (
              <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-full border border-amber-500/40 bg-amber-500/15 text-amber-300">
                {t.demoBadge}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* Quick Language Toggle */}
            <button
              type="button"
              onClick={() =>
                updateSettings({ ...settings, locale: settings.locale === "en" ? "zh" : "en" })
              }
              title={settings.locale === "en" ? "切换到简体中文" : "Switch to English"}
              className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/90 hover:bg-slate-800 px-2.5 py-1.5 text-xs font-mono font-medium text-slate-300 hover:text-white transition"
            >
              <Globe className="h-3.5 w-3.5 text-slate-400" />
              {settings.locale === "en" ? "EN" : "中文"}
            </button>

            {/* Settings Modal Trigger */}
            <button
              type="button"
              onClick={() => setShowSettingsModal(true)}
              title={t.settings}
              aria-label={t.settings}
              className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/90 hover:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white transition"
            >
              <Settings className="h-3.5 w-3.5 text-slate-400" />
              <span className="hidden sm:inline">{t.settings}</span>
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".jsonl,.json,.csv,.log,.txt"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleUploadFile(file);
                e.target.value = "";
              }}
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              title={t.loadLogTooltip}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition"
            >
              <Upload className="h-3.5 w-3.5 text-sky-400" />
              {uploading ? t.parsing : t.loadLog}
            </button>

            <button
              onClick={() => setShowShareModal(true)}
              className="flex items-center gap-1.5 rounded-lg bg-orange-500 hover:bg-orange-400 text-slate-950 font-semibold px-3.5 py-1.5 text-xs transition shadow-lg shadow-orange-500/20"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t.exportCard}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-[1480px] mx-auto px-4 sm:px-6 pt-5 space-y-5">
        {error && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        {/* Session Switcher Strip */}
        <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
          {report.sessions.map((s) => {
            const active = s.id === currentSession.id;
            return (
              <button
                key={s.id}
                onClick={() => {
                  setSelectedSessionId(s.id);
                  setSelectedTurnId(null);
                  setActiveFinding(null);
                }}
                className={`shrink-0 flex items-center gap-3 rounded-xl border px-3.5 py-2 text-left transition ${
                  active
                    ? "border-orange-500/60 bg-orange-500/10 shadow-md shadow-orange-500/10"
                    : "border-slate-800 bg-[#0d1320] hover:border-slate-700"
                }`}
              >
                <span
                  className={`h-7 w-7 rounded-lg border flex items-center justify-center font-mono text-xs font-bold ${gradeColor(s.healthGrade)}`}
                >
                  {s.healthGrade}
                </span>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-100">{s.project}</span>
                    <span
                      className={`font-mono text-[10px] px-1.5 py-0.2 rounded border ${agentBadgeClass(s.agent)}`}
                    >
                      {s.agent}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-400 mt-0.5">
                    {fmtUsd(s.totalCostUsd, settings.currency)} ·{" "}
                    <span className={s.wastePercent >= 20 ? "text-rose-400" : "text-emerald-400"}>
                      {Math.round(s.wastePercent)}% {t.wasteLabel}
                    </span>{" "}
                    · {s.turnCount} {t.turnsUnit}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* KPI Cards */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="rounded-xl border border-slate-800/90 bg-[#0d1320] p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>{t.sessionBurn}</span>
              <Flame className="h-4 w-4 text-orange-400" />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold text-white">
              {fmtUsd(currentSession.totalCostUsd, settings.currency)}
            </div>
            <div className="mt-1 font-mono text-[11px] text-slate-400">
              {fmtTokens(currentSession.totalTokens)} {t.tokensShort} · {currentSession.turnCount}{" "}
              {t.turnsUnit}
              {currentSession.subagentCount > 0
                ? ` · ${currentSession.subagentCount} ${t.subagentsUnit}`
                : ""}
            </div>
          </div>

          <div
            className={`rounded-xl border p-4 ${
              hasWaste
                ? "border-rose-500/30 bg-gradient-to-br from-[#160f1a] to-[#0d1320]"
                : "border-emerald-500/30 bg-gradient-to-br from-[#0c1a16] to-[#0d1320]"
            }`}
          >
            <div
              className={`flex items-center justify-between text-xs ${
                hasWaste ? "text-rose-300" : "text-emerald-300"
              }`}
            >
              <span>{t.recoverableWaste}</span>
              {hasWaste ? (
                <AlertTriangle className="h-4 w-4 text-rose-400" />
              ) : (
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
              )}
            </div>
            <div
              className={`mt-2 font-mono text-2xl font-bold ${
                hasWaste ? "text-rose-300" : "text-emerald-300"
              }`}
            >
              {fmtUsd(currentSession.recoverableWasteUsd, settings.currency)}
            </div>
            <div
              className={`mt-1 font-mono text-[11px] ${
                hasWaste ? "text-rose-300/80" : "text-emerald-300/80"
              }`}
            >
              {Math.round(currentSession.wastePercent)}% {t.ofSpend} ·{" "}
              {currentSession.findings.length}{" "}
              {currentSession.findings.length === 1 ? t.rootCause : t.rootCauses}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800/90 bg-[#0d1320] p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>{t.promptCacheHit}</span>
              <Zap className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold text-emerald-300">
              {fmtPct(currentSession.overallCacheHitRate)}
            </div>
            <div className="mt-1 font-mono text-[11px] text-slate-400">
              {t.savedVsUncached.replace(
                "{amount}",
                fmtUsd(currentSession.cacheSavingsUsd, settings.currency),
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800/90 bg-[#0d1320] p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>{t.sessionMeta}</span>
              <Cpu className="h-4 w-4 text-sky-400" />
            </div>
            <div className="mt-2 font-mono text-sm font-semibold text-slate-100 truncate">
              {currentSession.models.join(", ")}
            </div>
            <div className="mt-1.5 flex items-center gap-2 font-mono text-[11px] text-slate-400">
              <FolderGit2 className="h-3.5 w-3.5 text-slate-500 shrink-0" />
              <span className="truncate">{currentSession.project}</span>
              <span>· {fmtDuration(currentSession.durationMs)}</span>
            </div>
          </div>
        </section>

        {/* Main Split Workspace */}
        <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left 8 cols: Flamegraph + Selected Turn Detail + Timeline + Tools */}
          <div className="xl:col-span-8 space-y-5">
            <FlamegraphView
              key={currentSession.id}
              root={currentSession.flamegraph}
              highlightedTurnIds={highlightedTurnIds}
              selectedTurnId={selectedTurnId}
              onSelectTurn={(id) => setSelectedTurnId(id)}
              locale={settings.locale}
              currency={settings.currency}
              defaultColorMode={settings.defaultColorMode}
            />

            {/* Selected Turn Inspector */}
            {selectedTurn && (
              <div className="rounded-xl border border-amber-500/35 bg-[#111726] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Terminal className="h-4 w-4 text-amber-400" />
                    <span className="text-sm font-semibold text-white">
                      {settings.locale === "zh"
                        ? t.turnLabel.replace("{n}", String(selectedTurn.index))
                        : `${t.turnLabel} #${selectedTurn.index}`}
                    </span>
                    <span className="font-mono text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                      {selectedTurn.agentName}
                    </span>
                    <span
                      className={`font-mono text-[11px] px-2 py-0.5 rounded border ${
                        cacheStatusMeta(selectedTurn.cacheStatus, settings.locale).badgeClass
                      }`}
                    >
                      {cacheStatusMeta(selectedTurn.cacheStatus, settings.locale).label}
                    </span>
                  </div>
                  <button
                    onClick={() => {
                      setSelectedTurnId(null);
                      setActiveFinding(null);
                    }}
                    className="text-xs text-slate-400 hover:text-slate-200"
                  >
                    {t.clearSelection}
                  </button>
                </div>

                {selectedTurn.promptPreview && (
                  <p className="text-xs text-slate-300 bg-slate-950/70 rounded-lg px-3 py-2 border border-slate-800">
                    {selectedTurn.promptPreview}
                  </p>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 font-mono text-xs">
                  <div className="rounded-lg bg-slate-900/90 p-2.5 border border-slate-800">
                    <div className="text-[10px] text-slate-400">{t.uncachedInput}</div>
                    <div className="text-orange-300 font-semibold mt-0.5">
                      {fmtTokens(selectedTurn.usage.inputTokens)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-900/90 p-2.5 border border-slate-800">
                    <div className="text-[10px] text-slate-400">{t.cacheWrite}</div>
                    <div className="text-amber-300 font-semibold mt-0.5">
                      {fmtTokens(selectedTurn.usage.cacheCreationTokens)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-900/90 p-2.5 border border-slate-800">
                    <div className="text-[10px] text-slate-400">{t.cacheRead}</div>
                    <div className="text-emerald-300 font-semibold mt-0.5">
                      {fmtTokens(selectedTurn.usage.cacheReadTokens)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-900/90 p-2.5 border border-slate-800">
                    <div className="text-[10px] text-slate-400">{t.output}</div>
                    <div className="text-indigo-300 font-semibold mt-0.5">
                      {fmtTokens(selectedTurn.usage.outputTokens)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-900/90 p-2.5 border border-slate-800">
                    <div className="text-[10px] text-slate-400">{t.sessionBurn}</div>
                    <div className="text-white font-bold mt-0.5">
                      {fmtUsd(selectedTurn.cost.totalUsd, settings.currency)}
                    </div>
                  </div>
                </div>

                {selectedTurn.tools.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                      {t.toolInvocations} ({selectedTurn.tools.length})
                    </div>
                    {selectedTurn.tools.map((tool) => (
                      <div
                        key={tool.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-1.5 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono font-semibold text-sky-300">{tool.name}</span>
                          {tool.target && (
                            <span className="font-mono text-slate-400 truncate max-w-[340px]">
                              {tool.target}
                            </span>
                          )}
                          {tool.isError && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40">
                              ERROR
                            </span>
                          )}
                        </div>
                        <span
                          className={`font-mono text-[11px] ${
                            tool.outputBytes >= settings.toolBloatKb * 1024
                              ? "text-rose-400 font-bold"
                              : "text-slate-400"
                          }`}
                        >
                          {(tool.outputBytes / 1024).toFixed(1)} KB (~
                          {fmtTokens(tool.outputTokensEst)} {t.tokShort})
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <ContextTimeline
              turns={currentSession.turns}
              selectedTurnId={selectedTurnId}
              highlightedTurnIds={highlightedTurnIds}
              onSelectTurn={(id) => setSelectedTurnId(id)}
              locale={settings.locale}
              currency={settings.currency}
            />

            {/* Top Tool Payload Table */}
            <div className="rounded-xl border border-slate-800/90 bg-[#0d1320] p-4 shadow-xl">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Wrench className="h-4 w-4 text-amber-400" />
                  <h3 className="text-sm font-semibold text-slate-100">{t.topToolsTitle}</h3>
                </div>
                <span className="text-xs text-slate-400">{t.topToolsSubtitle}</span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-xs whitespace-nowrap">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400 font-mono text-[11px]">
                      <th className="py-2 pr-3">{t.colTool}</th>
                      <th className="py-2 px-3">{t.colMcp}</th>
                      <th className="py-2 px-3 text-right">{t.colCalls}</th>
                      <th className="py-2 px-3 text-right">{t.colErrors}</th>
                      <th className="py-2 pl-3 text-right">{t.colFootprint}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 font-mono">
                    {currentSession.topTools.slice(0, 8).map((tool) => (
                      <tr key={tool.name} className="hover:bg-slate-900/60">
                        <td className="py-2 pr-3 font-medium text-slate-200">{tool.name}</td>
                        <td className="py-2 px-3 text-slate-400">
                          {tool.mcpServer ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30">
                              <Layers className="h-3 w-3" /> {tool.mcpServer}
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-300">{tool.calls}</td>
                        <td className="py-2 px-3 text-right">
                          <span className={tool.errors > 0 ? "text-rose-400 font-bold" : "text-slate-500"}>
                            {tool.errors}
                          </span>
                        </td>
                        <td className="py-2 pl-3 text-right">
                          <span
                            className={
                              tool.totalOutputBytes >= 30_000
                                ? "text-rose-300 font-bold"
                                : "text-slate-200"
                            }
                          >
                            {(tool.totalOutputBytes / 1024).toFixed(1)} KB
                          </span>
                          <span className="text-slate-500 ml-1.5">
                            (~{fmtTokens(tool.estimatedOutputTokens)} {t.tokShort})
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Right 4 cols: Causal Autopsy Findings */}
          <div className="xl:col-span-4 xl:sticky xl:top-20">
            <AutopsyPanel
              findings={currentSession.findings}
              activeFindingId={activeFinding?.id ?? null}
              onSelectFinding={(f) => {
                setActiveFinding(f);
                if (f && f.affectedTurnIds[0]) {
                  setSelectedTurnId(f.affectedTurnIds[0]);
                }
              }}
              locale={settings.locale}
              currency={settings.currency}
            />
          </div>
        </section>
      </main>

      {showShareModal && (
        <ShareCardModal
          session={currentSession}
          locale={settings.locale}
          currency={settings.currency}
          defaultRedact={settings.defaultRedact}
          onClose={() => setShowShareModal(false)}
        />
      )}

      {showSettingsModal && (
        <SettingsModal
          settings={settings}
          onChange={updateSettings}
          onClose={() => setShowSettingsModal(false)}
        />
      )}
    </div>
  );
};
