import React, { useEffect, useRef, useState } from "react";
import { Download, EyeOff, Share2, X } from "lucide-react";
import { getDict, localizeFinding } from "../i18n";
import type { CurrencyCode, Locale } from "../settings";
import type { SessionReport } from "../types";
import { fmtPct, fmtTokens, fmtUsd } from "../utils/format";

interface ShareCardModalProps {
  session: SessionReport;
  locale: Locale;
  currency: CurrencyCode;
  defaultRedact: boolean;
  onClose: () => void;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export const ShareCardModal: React.FC<ShareCardModalProps> = ({
  session,
  locale,
  currency,
  defaultRedact,
  onClose,
}) => {
  const t = getDict(locale);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [redact, setRedact] = useState(defaultRedact);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = 1200;
    const H = 630;
    canvas.width = W;
    canvas.height = H;

    // Dark rich gradient background
    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, "#070b14");
    bgGrad.addColorStop(0.6, "#0d1424");
    bgGrad.addColorStop(1, "#160d14");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Subtle orange glow top-right
    const glow = ctx.createRadialGradient(W - 140, 80, 10, W - 140, 80, 420);
    glow.addColorStop(0, "rgba(249, 115, 22, 0.22)");
    glow.addColorStop(1, "rgba(249, 115, 22, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    // Outer border
    drawRoundedRect(ctx, 20, 20, W - 40, H - 40, 20);
    ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Header brand
    ctx.fillStyle = "#f97316";
    ctx.font = "700 28px ui-sans-serif, system-ui, sans-serif";
    ctx.fillText("🔥 tokflame", 56, 78);

    ctx.fillStyle = "#94a3b8";
    ctx.font = "500 20px ui-monospace, SFMono-Regular, monospace";
    const projectLabel = redact ? "private-repo" : session.project;
    ctx.fillText(
      `${t.cardHeader} · ${session.agent.toUpperCase()} · ${projectLabel}`,
      235,
      78,
    );

    // Health Grade Badge top right (dynamically centered with generous padding)
    const gradeLabel = `${t.cardGrade} ${session.healthGrade}`;
    ctx.font = "800 24px ui-monospace, monospace";
    const pillW = Math.max(136, Math.ceil(ctx.measureText(gradeLabel).width) + 38);
    const pillX = W - 56 - pillW;
    const pillY = 44;
    const pillH = 52;
    drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 12);
    ctx.fillStyle =
      session.healthGrade === "A" || session.healthGrade === "B"
        ? "rgba(16, 185, 129, 0.18)"
        : "rgba(244, 63, 94, 0.18)";
    ctx.fill();
    ctx.strokeStyle =
      session.healthGrade === "A" || session.healthGrade === "B"
        ? "rgba(16, 185, 129, 0.6)"
        : "rgba(244, 63, 94, 0.6)";
    ctx.stroke();
    ctx.fillStyle = "#f8fafc";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(gradeLabel, pillX + pillW / 2, pillY + pillH / 2 + 1);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";

    // KPI Row (4 cards)
    const kpis = [
      { label: t.cardKpiBurned, value: fmtUsd(session.totalCostUsd, currency), color: "#f8fafc" },
      {
        label: t.cardKpiWaste,
        value: `${fmtUsd(session.recoverableWasteUsd, currency)} (${Math.round(session.wastePercent)}%)`,
        color: session.recoverableWasteUsd > 0.005 ? "#fb7185" : "#34d399",
      },
      { label: t.cardKpiCache, value: fmtPct(session.overallCacheHitRate), color: "#34d399" },
      { label: t.cardKpiTokens, value: fmtTokens(session.totalTokens), color: "#fbbf24" },
    ];

    kpis.forEach((k, i) => {
      const kx = 56 + i * 276;
      const ky = 118;
      drawRoundedRect(ctx, kx, ky, 258, 104, 14);
      ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
      ctx.fill();
      ctx.strokeStyle = "rgba(51, 65, 85, 0.8)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = "#94a3b8";
      ctx.font = "600 13px ui-monospace, monospace";
      ctx.fillText(k.label, kx + 18, ky + 34);

      ctx.fillStyle = k.color;
      ctx.font = "700 26px ui-monospace, monospace";
      ctx.fillText(k.value, kx + 18, ky + 78);
    });

    // Mini Flamegraph Strip
    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 14px ui-sans-serif, system-ui, sans-serif";
    ctx.fillText(t.cardStripTitle, 56, 260);

    const barX = 56;
    const barY = 276;
    const barW = W - 112;
    const barH = 44;
    const totalTok = Math.max(1, session.totalTokens);
    let curX = barX;

    for (const turn of session.turns) {
      const w = Math.max(4, (turn.totalTokens / totalTok) * barW);
      const isBad =
        turn.cacheStatus === "ttl-miss" ||
        turn.cacheStatus === "prefix-mutation" ||
        turn.cacheStatus === "model-switch" ||
        turn.wastedUsd > turn.cost.totalUsd * 0.25;
      ctx.fillStyle = isBad ? "#e11d48" : turn.isSubagent ? "#7c3aed" : "#ea580c";
      drawRoundedRect(ctx, curX, barY, Math.max(2, w - 3), barH, 5);
      ctx.fill();
      curX += w;
    }

    // Top 3 Culprits
    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 14px ui-sans-serif, system-ui, sans-serif";
    ctx.fillText(t.cardCulpritsTitle, 56, 362);

    const topFindings = session.findings.slice(0, 3);
    if (topFindings.length === 0) {
      ctx.fillStyle = "#34d399";
      ctx.font = "600 20px ui-sans-serif, system-ui, sans-serif";
      ctx.fillText(t.cardCleanText, 56, 412);
    } else {
      topFindings.forEach((f, idx) => {
        const loc = localizeFinding(f, locale);
        const fy = 382 + idx * 58;
        drawRoundedRect(ctx, 56, fy, W - 112, 46, 10);
        ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
        ctx.fill();
        ctx.strokeStyle =
          f.severity === "critical" ? "rgba(244, 63, 94, 0.45)" : "rgba(245, 158, 11, 0.4)";
        ctx.stroke();

        ctx.fillStyle = f.severity === "critical" ? "#fb7185" : "#fbbf24";
        ctx.font = "700 16px ui-monospace, monospace";
        ctx.fillText(`#${idx + 1}`, 74, fy + 29);

        ctx.fillStyle = "#e2e8f0";
        ctx.font = "600 17px ui-sans-serif, system-ui, sans-serif";
        const rawTitle = loc.title;
        const safeTitle = redact
          ? rawTitle.replace(/"[^"]+"/g, '"<redacted-file>"').slice(0, 62)
          : rawTitle.slice(0, 62);
        ctx.fillText(safeTitle, 116, fy + 29);

        ctx.fillStyle = "#fda4af";
        ctx.font = "700 17px ui-monospace, monospace";
        const usdStr = `-${fmtUsd(f.wastedUsd, currency)}`;
        ctx.fillText(usdStr, W - 170, fy + 29);
      });
    }

    // Footer watermark
    ctx.fillStyle = "#64748b";
    ctx.font = "500 16px ui-monospace, monospace";
    ctx.fillText(t.cardFooter, 56, H - 46);
    ctx.fillStyle = "#94a3b8";
    ctx.fillText(
      `${session.turnCount} ${t.turnsUnit} · ${session.models.join(", ")}`,
      W - 440,
      H - 46,
    );
  }, [session, redact, locale, currency, t]);

  const handleDownload = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement("a");
    link.download = `tokflame-autopsy-${redact ? "redacted" : session.project}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl rounded-2xl border border-slate-700 bg-[#0d1320] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Share2 className="h-4 w-4 text-orange-400" />
            <h3 className="text-sm font-semibold text-slate-100">{t.shareModalTitle}</h3>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="rounded-xl overflow-hidden border border-slate-800 bg-black">
            <canvas ref={canvasRef} className="w-full h-auto block" />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={redact}
                onChange={(e) => setRedact(e.target.checked)}
                className="rounded border-slate-600 bg-slate-900 text-orange-500 focus:ring-orange-500"
              />
              <EyeOff className="h-3.5 w-3.5 text-emerald-400" />
              {t.privacyToggle}
            </label>

            <button
              onClick={handleDownload}
              className="flex items-center gap-2 rounded-lg bg-orange-500 hover:bg-orange-400 text-slate-950 font-semibold text-xs px-4 py-2 transition shadow-lg shadow-orange-500/20"
            >
              <Download className="h-4 w-4" />
              {t.downloadPng}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
