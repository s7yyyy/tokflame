import { spawn } from "node:child_process";
import { parseArgs } from "node:util";
import { buildDemoSessions, discoverLocalSessions } from "./adapters/index.js";
import { analyzeSessions, type TokflameReport } from "./analyzer/index.js";
import { startLocalServer } from "./server.js";

const VERSION = "0.1.0";

const c = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  orange: "\x1b[38;5;208m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  cyan: "\x1b[36m",
};

function fmtUsd(v: number): string {
  return v < 0.01 && v > 0 ? `$${v.toFixed(4)}` : `$${v.toFixed(2)}`;
}

function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.round(n));
}

function printHelp(): void {
  console.log(`
${c.bold}${c.orange}tokflame${c.reset} v${VERSION} — Local Token Flamegraph & Prompt-Cache Autopsy Profiler

${c.bold}USAGE${c.reset}
  npx tokflame [options]

${c.bold}OPTIONS${c.reset}
  --demo             Launch with the built-in high-fidelity demo dataset
  --file <path>      Analyze a specific .jsonl / .json / .csv file or directory
  --summary          Print a fast ANSI autopsy report in the terminal (no browser)
  --json             Output structured JSON report to stdout
  --port <port>      Local server port (default: 4318, loopback 127.0.0.1 only)
  --limit <n>        Max recent local sessions to parse (default: 40)
  --no-open          Start local server without automatically opening a browser
  -h, --help         Show this help message
  -v, --version      Show version

${c.bold}PRIVACY${c.reset}
  100% local & offline. Zero telemetry. Server binds strictly to 127.0.0.1.
`);
}

function printTerminalSummary(report: TokflameReport): void {
  console.log("");
  console.log(
    `${c.bold}${c.orange}🔥 tokflame${c.reset} ${c.dim}v${report.version} · mode=${report.mode} · 100% local${c.reset}`,
  );
  console.log(
    `${c.bold}Total Burn:${c.reset} ${fmtUsd(report.totalCostUsd)}   ` +
      `${c.bold}${c.red}Recoverable Waste:${c.reset} ${c.red}${fmtUsd(report.totalRecoverableWasteUsd)}${c.reset}   ` +
      `${c.bold}${c.green}Cache Hit:${c.reset} ${c.green}${Math.round(report.averageCacheHitRate * 100)}%${c.reset}   ` +
      `${c.bold}Tokens:${c.reset} ${fmtTokens(report.totalTokens)}`,
  );
  console.log(`${c.dim}${"─".repeat(78)}${c.reset}`);

  for (const s of report.sessions.slice(0, 8)) {
    const gradeColor = s.healthGrade === "A" || s.healthGrade === "B" ? c.green : c.red;
    console.log(
      `\n${gradeColor}${c.bold}[${s.healthGrade}]${c.reset} ${c.bold}${s.project}${c.reset} ` +
        `${c.cyan}(${s.agent})${c.reset} · ${fmtUsd(s.totalCostUsd)} burned · ` +
        `${c.red}${fmtUsd(s.recoverableWasteUsd)} (${Math.round(s.wastePercent)}%) waste${c.reset} · ` +
        `${Math.round(s.overallCacheHitRate * 100)}% cache hit · ${s.turnCount} turns`,
    );

    if (s.findings.length === 0) {
      console.log(`    ${c.green}✓ Clean session — no cache misses or waste spikes detected.${c.reset}`);
      continue;
    }

    for (const f of s.findings.slice(0, 4)) {
      const icon = f.severity === "critical" ? `${c.red}✖` : f.severity === "warning" ? `${c.yellow}▲` : `${c.cyan}ℹ`;
      console.log(
        `    ${icon}${c.reset} ${f.title} ${c.red}(-${fmtUsd(f.wastedUsd)})${c.reset}`,
      );
      console.log(`      ${c.dim}Fix: ${f.suggestion}${c.reset}`);
    }
  }
  console.log("");
}

function openBrowser(url: string): void {
  try {
    if (process.platform === "win32") {
      spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore" }).unref();
    } else if (process.platform === "darwin") {
      spawn("open", [url], { detached: true, stdio: "ignore" }).unref();
    } else {
      spawn("xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
    }
  } catch {
    // Non-fatal: URL is always printed in terminal
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      demo: { type: "boolean", default: false },
      file: { type: "string" },
      summary: { type: "boolean", default: false },
      json: { type: "boolean", default: false },
      port: { type: "string", default: "4318" },
      limit: { type: "string", default: "40" },
      "no-open": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
      version: { type: "boolean", short: "v", default: false },
    },
    allowPositionals: true,
  });

  if (values.help) {
    printHelp();
    return;
  }
  if (values.version) {
    console.log(VERSION);
    return;
  }

  const limit = Math.max(1, Number.parseInt(values.limit ?? "40", 10) || 40);
  const port = Math.max(0, Number.parseInt(values.port ?? "4318", 10) || 4318);

  let mode: "local" | "demo" | "file" = values.demo ? "demo" : values.file ? "file" : "local";
  let sessions =
    mode === "demo"
      ? buildDemoSessions()
      : await discoverLocalSessions(values.file, limit);

  if (sessions.length === 0) {
    if (values.file) {
      console.error(
        `${c.red}No valid Claude Code, cc-haha, Codex, Gemini CLI, OpenCode, Cursor, or Antigravity logs found at:${c.reset} ${values.file}`,
      );
      process.exitCode = 1;
      return;
    }
    if (!values.json) {
      console.log(
        `${c.yellow}No local logs found (checked Claude Code, cc-haha, Codex, Gemini CLI, OpenCode, Cursor, Antigravity).${c.reset}`,
      );
      console.log(
        `${c.dim}Launching built-in demo dataset (you can also load any .jsonl / .json / .csv log in the UI).${c.reset}`,
      );
    }
    mode = "demo";
    sessions = buildDemoSessions();
  }

  const report = analyzeSessions(sessions, mode);

  if (values.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return;
  }

  if (values.summary) {
    printTerminalSummary(report);
    return;
  }

  const handle = await startLocalServer(report, port, sessions);
  console.log("");
  console.log(`${c.bold}${c.orange}🔥 tokflame${c.reset} running locally at ${c.cyan}${handle.url}${c.reset}`);
  console.log(
    `${c.dim}Loaded ${report.sessionCount} session(s) (${report.mode}) · bound strictly to 127.0.0.1 · press Ctrl+C to stop${c.reset}`,
  );
  console.log("");

  if (!values["no-open"]) {
    openBrowser(handle.url);
  }

  const shutdown = async () => {
    await handle.close().catch(() => undefined);
    process.exit(0);
  };
  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
