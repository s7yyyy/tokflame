export type Locale = "en" | "zh";
export type CurrencyCode = "USD" | "CNY" | "EUR";
export type DefaultColorMode = "flame" | "cache" | "waste";

export interface AppSettings {
  locale: Locale;
  currency: CurrencyCode;
  defaultColorMode: DefaultColorMode;
  defaultRedact: boolean;
  cacheTtlMinutes: 5 | 60;
  toolBloatKb: 8 | 16 | 32 | 64;
}

const STORAGE_KEY = "tokflame:settings:v1";

export const CURRENCY_RATES: Record<CurrencyCode, { symbol: string; rate: number; label: string }> =
  {
    USD: { symbol: "$", rate: 1, label: "USD ($)" },
    CNY: { symbol: "¥", rate: 7.25, label: "CNY (¥)" },
    EUR: { symbol: "€", rate: 0.92, label: "EUR (€)" },
  };

export function getDefaultSettings(): AppSettings {
  const navLang = typeof navigator !== "undefined" ? navigator.language.toLowerCase() : "en";
  return {
    locale: navLang.startsWith("zh") ? "zh" : "en",
    currency: "USD",
    defaultColorMode: "flame",
    defaultRedact: true,
    cacheTtlMinutes: 5,
    toolBloatKb: 16,
  };
}

export function loadSettings(): AppSettings {
  const defaults = getDefaultSettings();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      locale: parsed.locale === "zh" || parsed.locale === "en" ? parsed.locale : defaults.locale,
      currency:
        parsed.currency === "USD" || parsed.currency === "CNY" || parsed.currency === "EUR"
          ? parsed.currency
          : defaults.currency,
      defaultColorMode:
        parsed.defaultColorMode === "flame" ||
        parsed.defaultColorMode === "cache" ||
        parsed.defaultColorMode === "waste"
          ? parsed.defaultColorMode
          : defaults.defaultColorMode,
      defaultRedact:
        typeof parsed.defaultRedact === "boolean" ? parsed.defaultRedact : defaults.defaultRedact,
      cacheTtlMinutes: parsed.cacheTtlMinutes === 60 ? 60 : 5,
      toolBloatKb:
        parsed.toolBloatKb === 8 ||
        parsed.toolBloatKb === 16 ||
        parsed.toolBloatKb === 32 ||
        parsed.toolBloatKb === 64
          ? parsed.toolBloatKb
          : 16,
    };
  } catch {
    return defaults;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota / private-mode errors
  }
}
