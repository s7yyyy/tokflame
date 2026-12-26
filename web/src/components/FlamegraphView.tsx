import React, { useEffect, useMemo, useState } from "react";
import { Flame, RotateCcw, ShieldAlert, Zap } from "lucide-react";
import { getDict } from "../i18n";
import type { CurrencyCode, Locale } from "../settings";
import type { FlameNode } from "../types";
import { cacheStatusMeta, fmtDuration, fmtPct, fmtTokens, fmtUsd } from "../utils/format";

export type ColorMode = "flame" | "cache" | "waste";

interface LayoutRect {
  node: FlameNode;
  depth: number;
  x: number; // 0..100 percent
  width: number; // 0..100 percent
}

function buildLayout(root: FlameNode): { rects: LayoutRect[]; maxDepth: number } {
  const rects: LayoutRect[] = [];
  let maxDepth = 0;

  function visit(node: FlameNode, depth: number, startPct: number, spanPct: number) {
    if (depth > maxDepth) maxDepth = depth;
    rects.push({ node, depth, x: startPct, width: spanPct });

    if (!node.children || node.children.length === 0) return;

    const childrenTotal = node.children.reduce((s, c) => s + Math.max(1, c.valueTokens), 0);
    // For turns -> tool children, scale tools proportionally inside turn width without exceeding parent
    const denom = node.kind === "turn" ? Math.max(node.valueTokens, childrenTotal) : childrenTotal;
    let cursor = startPct;
    for (const child of node.children) {
      const ratio = denom > 0 ? Math.max(1, child.valueTokens) / denom : 0;
      const childW = Math.min(startPct + spanPct - cursor, spanPct * ratio);
      if (childW > 0.15) {
        visit(child, depth + 1, cursor, childW);
      }
      cursor += childW;
    }
  }

  visit(root, 0, 0, 100);
  return { rects, maxDepth };
}

function findNodeAndPath(
  root: FlameNode,
  targetId: string,
  trail: FlameNode[] = [],
): FlameNode[] | null {
  const nextTrail = [...trail, root];
  if (root.id === targetId) return nextTrail;
  for (const child of root.children) {
    const found = findNodeAndPath(child, targetId, nextTrail);
    if (found) return found;
  }
  return null;
}

function getBarColor(
  node: FlameNode,
  mode: ColorMode,
  rootCost: number,
  isHighlighted: boolean,
): string {
  if (mode === "cache") {
    if (node.kind === "session") return "#1e293b";
    if (node.kind === "agent") {
      return node.meta?.isSubagent ? "#312e81" : "#1e3a5f";
    }
    return cacheStatusMeta(node.cacheStatus).barColor;
  }

  if (mode === "waste") {
    if (node.kind === "session") return "#1e293b";
    const ratio = node.costUsd > 0 ? node.wastedUsd / node.costUsd : 0;
    if (ratio >= 0.45) return "#e11d48";
    if (ratio >= 0.2) return "#ea580c";
    if (ratio >= 0.05) return "#d97706";
    return "#1e293b";
  }

  // Classic Flame / Cost gradient
  if (node.kind === "session") return "#27272a";
  if (node.kind === "agent") {
    return node.meta?.isSubagent ? "#7c2d12" : "#9a3412";
  }
  if (node.kind === "tool") {
    if (node.meta?.isError) return "#be123c";
    return "#b45309";
  }
  const intensity = rootCost > 0 ? Math.min(1, (node.costUsd / rootCost) * 5.5) : 0.3;
  if (isHighlighted) return "#f97316";
  if (intensity > 0.72) return "#dc2626";
  if (intensity > 0.45) return "#ea580c";
  if (intensity > 0.22) return "#d97706";
  return "#b45309";
}

interface FlamegraphViewProps {
  root: FlameNode;
  highlightedTurnIds: Set<string>;
  selectedTurnId: string | null;
  onSelectTurn: (turnId: string | null) => void;
  locale: Locale;
  currency: CurrencyCode;
  defaultColorMode: ColorMode;
}

export const FlamegraphView: React.FC<FlamegraphViewProps> = ({
  root,
  highlightedTurnIds,
  selectedTurnId,
  onSelectTurn,
  locale,
  currency,
  defaultColorMode,
}) => {
  const t = getDict(locale);
  const [colorMode, setColorMode] = useState<ColorMode>(defaultColorMode);
  const [zoomNodeId, setZoomNodeId] = useState<string>(root.id);
  const [hovered, setHovered] = useState<FlameNode | null>(null);

  useEffect(() => {
    setColorMode(defaultColorMode);
  }, [defaultColorMode]);

  const zoomPath = useMemo(() => {
    return findNodeAndPath(root, zoomNodeId) ?? [root];
  }, [root, zoomNodeId]);

  const activeRoot = zoomPath[zoomPath.length - 1] ?? root;

  const { rects, maxDepth } = useMemo(() => buildLayout(activeRoot), [activeRoot]);
  const rowHeight = 32;
  const rowGap = 4;
  const totalHeight = (maxDepth + 1) * (rowHeight + rowGap) + 12;

  return (
    <div className="rounded-xl border border-slate-800/90 bg-[#0d1320] shadow-xl overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 px-4 py-3 bg-[#101726]">
        <div className="flex items-center gap-2 min-w-0">
          <Flame className="h-4 w-4 text-orange-400 shrink-0" />
          <span className="text-sm font-semibold text-slate-100">{t.flameTitle}</span>
          <span className="hidden sm:inline text-xs text-slate-400">· {t.flameHint}</span>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-900/90 p-0.5 border border-slate-800">
            {(
              [
                { id: "flame", label: t.modeCostHeat, icon: Flame },
                { id: "cache", label: t.modeCacheHealth, icon: Zap },
                { id: "waste", label: t.modeWasteRadar, icon: ShieldAlert },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = colorMode === opt.id;
              return (
                <button
                  key={opt.id}
                  onClick={() => setColorMode(opt.id)}
                  className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    active
                      ? "bg-orange-500/20 text-orange-200 border border-orange-500/40"
                      : "text-slate-400 hover:text-slate-200 border border-transparent"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {opt.label}
                </button>
              );
            })}
          </div>

          {zoomPath.length > 1 && (
            <button
              onClick={() => setZoomNodeId(root.id)}
              className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700 transition"
            >
              <RotateCcw className="h-3 w-3" />
              {t.resetZoom}
            </button>
          )}
        </div>
      </div>

      {/* Breadcrumbs when zoomed */}
      {zoomPath.length > 1 && (
        <div className="flex items-center gap-1.5 border-b border-slate-800/60 bg-slate-950/50 px-4 py-1.5 text-xs text-slate-400 overflow-x-auto">
          {zoomPath.map((node, idx) => (
            <React.Fragment key={node.id}>
              {idx > 0 && <span className="text-slate-600">/</span>}
              <button
                onClick={() => setZoomNodeId(node.id)}
                className={`truncate max-w-[200px] hover:text-orange-300 transition ${
                  idx === zoomPath.length - 1 ? "text-orange-300 font-medium" : ""
                }`}
              >
                {node.name}
              </button>
            </React.Fragment>
          ))}
        </div>
      )}

      {/* Flamegraph Canvas */}
      <div className="relative p-4 overflow-x-auto">
        <div
          className="relative w-full min-w-[600px] select-none"
          style={{ height: `${totalHeight}px` }}
          onMouseLeave={() => setHovered(null)}
        >
          {rects.map(({ node, depth, x, width }) => {
            const isHighlighted =
              Boolean(node.turnId && highlightedTurnIds.has(node.turnId)) ||
              Boolean(node.turnId && selectedTurnId === node.turnId);
            const hasDimming =
              (highlightedTurnIds.size > 0 || selectedTurnId !== null) &&
              node.kind !== "session" &&
              node.kind !== "agent" &&
              !isHighlighted;

            const bg = getBarColor(node, colorMode, activeRoot.costUsd, isHighlighted);
            const top = depth * (rowHeight + rowGap);

            const turnIndex =
              typeof node.meta?.turnIndex === "number" ? node.meta.turnIndex : undefined;
            const displayLabel =
              width >= 10
                ? node.name
                : width >= 5.2
                  ? turnIndex !== undefined
                    ? `Turn #${turnIndex}`
                    : node.name
                  : width >= 2.6
                    ? turnIndex !== undefined
                      ? `#${turnIndex}`
                      : node.kind === "agent"
                        ? "sub"
                        : ""
                    : "";
            const showMetricBadge = width >= 20;

            return (
              <button
                key={node.id}
                type="button"
                onMouseEnter={() => setHovered(node)}
                onClick={() => {
                  if (node.turnId) onSelectTurn(node.turnId);
                  if (node.children.length > 0) {
                    setZoomNodeId(node.id);
                  }
                }}
                style={{
                  position: "absolute",
                  left: `${x}%`,
                  width: `calc(${width}% - 2px)`,
                  top: `${top}px`,
                  height: `${rowHeight}px`,
                  backgroundColor: bg,
                }}
                className={`group flex items-center justify-between gap-2 overflow-hidden rounded-[5px] border px-2 text-left text-xs transition-all duration-150 ${
                  isHighlighted
                    ? "border-amber-300 ring-2 ring-amber-400/50 z-10 brightness-110"
                    : "border-black/40 hover:border-white/60 hover:brightness-115"
                } ${hasDimming ? "opacity-35" : "opacity-100"}`}
              >
                <span className="truncate font-medium text-white/95 drop-shadow-sm min-w-0">
                  {displayLabel}
                </span>
                {showMetricBadge && (
                  <span className="shrink-0 font-mono text-[10px] text-white/90 bg-black/30 rounded px-1.5 py-0.5">
                    {fmtTokens(node.valueTokens)} · {fmtUsd(node.costUsd, currency)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Hover Inspector Strip */}
      <div className="border-t border-slate-800/80 bg-[#0b101b] px-4 py-2.5 min-h-[46px] flex flex-wrap items-center justify-between gap-2 text-xs">
        {hovered ? (
          <>
            <div className="flex items-center gap-2 min-w-0">
              <span className="uppercase tracking-wider text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                {hovered.kind}
              </span>
              <span className="font-medium text-slate-100 truncate max-w-[340px]">
                {hovered.name}
              </span>
              {hovered.model && (
                <span className="font-mono text-[11px] text-slate-400">{hovered.model}</span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
              <span className="text-slate-200">
                {fmtTokens(hovered.valueTokens)} {t.tokShort}
              </span>
              <span className="text-orange-300 font-semibold">
                {fmtUsd(hovered.costUsd, currency)}
              </span>
              {hovered.wastedUsd > 0.005 && (
                <span className="text-rose-400 font-semibold">
                  {t.wasteShort} {fmtUsd(hovered.wastedUsd, currency)}
                </span>
              )}
              {typeof hovered.cacheHitRate === "number" && (
                <span className="text-emerald-400">
                  {t.cacheShort} {fmtPct(hovered.cacheHitRate)}
                </span>
              )}
              {typeof hovered.durationMs === "number" && hovered.durationMs > 0 && (
                <span className="text-slate-400">{fmtDuration(hovered.durationMs)}</span>
              )}
            </div>
          </>
        ) : (
          <div className="flex flex-wrap items-center gap-4 text-slate-400">
            <span>
              {t.viewing} <strong className="text-slate-200">{activeRoot.name}</strong>
            </span>
            {colorMode === "cache" && (
              <div className="flex flex-wrap items-center gap-2.5 text-[11px]">
                <span className="flex items-center gap-1">
                  <i className="h-2.5 w-2.5 rounded-sm bg-[#059669] inline-block" /> {t.legendWarmHit}
                </span>
                <span className="flex items-center gap-1">
                  <i className="h-2.5 w-2.5 rounded-sm bg-[#d97706] inline-block" /> {t.legendTtlMiss}
                </span>
                <span className="flex items-center gap-1">
                  <i className="h-2.5 w-2.5 rounded-sm bg-[#e11d48] inline-block" /> {t.legendPrefixDrift}
                </span>
                <span className="flex items-center gap-1">
                  <i className="h-2.5 w-2.5 rounded-sm bg-[#7c3aed] inline-block" /> {t.legendModelSwitch}
                </span>
              </div>
            )}
            {colorMode === "waste" && (
              <span className="text-[11px] text-rose-300/80">{t.wasteLegend}</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
