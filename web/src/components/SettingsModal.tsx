import React from "react";
import { RotateCcw, Settings, X } from "lucide-react";
import { getDict } from "../i18n";
import {
  CURRENCY_RATES,
  getDefaultSettings,
  type AppSettings,
  type CurrencyCode,
  type DefaultColorMode,
  type Locale,
} from "../settings";

interface SettingsModalProps {
  settings: AppSettings;
  onChange: (next: AppSettings) => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ settings, onChange, onClose }) => {
  const t = getDict(settings.locale);

  const patch = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    onChange({ ...settings, [key]: value });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl rounded-2xl border border-slate-700 bg-[#0d1320] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4 bg-[#101726]">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center">
              <Settings className="h-4 w-4 text-orange-400" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-100">{t.settingsTitle}</h3>
              <p className="text-[11px] text-slate-400">{t.settingsSubtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5 max-h-[75vh] overflow-y-auto">
          {/* Language */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-slate-100">{t.settingLanguage}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">{t.settingLanguageDesc}</div>
            </div>
            <div className="inline-flex rounded-lg bg-slate-900 p-0.5 border border-slate-800">
              {(
                [
                  { id: "en", label: "English" },
                  { id: "zh", label: "简体中文" },
                ] as Array<{ id: Locale; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => patch("locale", opt.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                    settings.locale === opt.id
                      ? "bg-orange-500/20 text-orange-200 border border-orange-500/40"
                      : "text-slate-400 hover:text-slate-200 border border-transparent"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Currency */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-800/70">
            <div>
              <div className="text-xs font-semibold text-slate-100">{t.settingCurrency}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">{t.settingCurrencyDesc}</div>
            </div>
            <div className="inline-flex rounded-lg bg-slate-900 p-0.5 border border-slate-800">
              {(["USD", "CNY", "EUR"] as CurrencyCode[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => patch("currency", code)}
                  className={`rounded-md px-2.5 py-1.5 font-mono text-xs font-medium transition ${
                    settings.currency === code
                      ? "bg-orange-500/20 text-orange-200 border border-orange-500/40"
                      : "text-slate-400 hover:text-slate-200 border border-transparent"
                  }`}
                >
                  {CURRENCY_RATES[code].label}
                </button>
              ))}
            </div>
          </div>

          {/* Prompt Cache TTL */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-800/70">
            <div className="max-w-[300px]">
              <div className="text-xs font-semibold text-slate-100">{t.settingCacheTtl}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">{t.settingCacheTtlDesc}</div>
            </div>
            <div className="inline-flex rounded-lg bg-slate-900 p-0.5 border border-slate-800">
              {(
                [
                  { id: 5, label: t.ttl5m },
                  { id: 60, label: t.ttl60m },
                ] as Array<{ id: 5 | 60; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => patch("cacheTtlMinutes", opt.id)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                    settings.cacheTtlMinutes === opt.id
                      ? "bg-sky-500/20 text-sky-200 border border-sky-500/40"
                      : "text-slate-400 hover:text-slate-200 border border-transparent"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Tool Bloat Threshold */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-800/70">
            <div>
              <div className="text-xs font-semibold text-slate-100">{t.settingBloatKb}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">{t.settingBloatKbDesc}</div>
            </div>
            <div className="inline-flex rounded-lg bg-slate-900 p-0.5 border border-slate-800">
              {([8, 16, 32, 64] as const).map((kb) => (
                <button
                  key={kb}
                  type="button"
                  onClick={() => patch("toolBloatKb", kb)}
                  className={`rounded-md px-2.5 py-1.5 font-mono text-xs font-medium transition ${
                    settings.toolBloatKb === kb
                      ? "bg-sky-500/20 text-sky-200 border border-sky-500/40"
                      : "text-slate-400 hover:text-slate-200 border border-transparent"
                  }`}
                >
                  {kb} KB
                </button>
              ))}
            </div>
          </div>

          {/* Default Color Mode */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-800/70">
            <div className="text-xs font-semibold text-slate-100">{t.settingDefaultColor}</div>
            <div className="inline-flex rounded-lg bg-slate-900 p-0.5 border border-slate-800">
              {(
                [
                  { id: "flame", label: t.modeCostHeat },
                  { id: "cache", label: t.modeCacheHealth },
                  { id: "waste", label: t.modeWasteRadar },
                ] as Array<{ id: DefaultColorMode; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => patch("defaultColorMode", opt.id)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                    settings.defaultColorMode === opt.id
                      ? "bg-orange-500/20 text-orange-200 border border-orange-500/40"
                      : "text-slate-400 hover:text-slate-200 border border-transparent"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Default Redaction */}
          <div className="flex items-center justify-between gap-3 pt-4 border-t border-slate-800/70">
            <div>
              <div className="text-xs font-semibold text-slate-100">{t.settingDefaultRedact}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">{t.settingDefaultRedactDesc}</div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.defaultRedact}
              onClick={() => patch("defaultRedact", !settings.defaultRedact)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                settings.defaultRedact ? "bg-emerald-500" : "bg-slate-700"
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                  settings.defaultRedact ? "translate-x-5" : "translate-x-0"
                }`}
              />
            </button>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-800 px-5 py-3.5 bg-[#0b101b]">
          <button
            type="button"
            onClick={() => onChange(getDefaultSettings())}
            className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 transition"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {t.resetDefaults}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-orange-500 hover:bg-orange-400 text-slate-950 font-semibold text-xs px-4 py-1.5 transition"
          >
            {t.done}
          </button>
        </div>
      </div>
    </div>
  );
};
