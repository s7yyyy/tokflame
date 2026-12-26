# 🚀 `tokflame` Launch Kit (GitHub + npm + Show HN + X + Reddit)

---

## 1. Publish Checklist (3 Minutes)

### Step A — Create GitHub Repo & Push
```powershell
cd "e:\agy项目\软件&游戏\tokflame"
git init -b main
git add .
git commit -m "feat: initial v0.1.0 release of tokflame"
# Create public repo & push (using GitHub CLI)
gh repo create tokflame --public --source=. --remote=origin --push
```
Recommended GitHub Repository Topics (Settings → Topics):
`claude-code`, `codex`, `gemini-cli`, `cursor`, `opencode`, `ai-agents`, `flamegraph`, `prompt-caching`, `devtools`, `typescript`

Recommended GitHub About Description:
> Chrome DevTools-style local token flamegraph & prompt-cache autopsy profiler for AI coding agents. Zero runtime deps, 100% offline.

### Step B — Configure npm Automated Release
1. Sign in to [npmjs.com](https://www.npmjs.com/) → **Access Tokens** → **Generate New Token (Granular Access Token)** with `Read and write` permission on packages (enable *Bypass 2FA for automation*).
2. Go to GitHub repo → **Settings → Secrets and variables → Actions → New repository secret**:
   - Name: `NPM_TOKEN`
   - Value: your npm token
3. Push the release tag to trigger `.github/workflows/release.yml` (auto-tests, builds, publishes `tokflame@0.1.0` to npm with provenance, and creates the GitHub Release):
```powershell
git tag v0.1.0
git push origin v0.1.0
```
4. Verify live install:
```powershell
npx tokflame@latest --demo --summary
```

### Step C — Best Posting Time Window
- **Show HN**: Tuesday–Thursday, **13:00–15:30 UTC** (US East morning / Europe afternoon).
- **X & Reddit**: Post **15–30 minutes after** Show HN goes live so early momentum overlaps.

---

## 2. Show HN (Hacker News)

### Title
```text
Show HN: Tokflame – Local token flamegraph and prompt-cache autopsy for coding agents
```

### URL
`https://github.com/s7yyyy/tokflame`

### First Comment (post immediately after submitting)
```text
Hi HN! I built tokflame because billing meters like `ccusage` told me *how much* my Claude Code / Codex sessions cost, but never answered *which turn* caused the spike or *why* my prompt cache suddenly collapsed.

You can run it zero-config on your local logs (or with built-in sample traces via `--demo`) straight from the 255 KB prebuilt release tarball—no clone needed:

    npx -y https://github.com/s7yyyy/tokflame/releases/latest/download/tokflame.tgz
    npx -y https://github.com/s7yyyy/tokflame/releases/latest/download/tokflame.tgz --demo
    npx -y https://github.com/s7yyyy/tokflame/releases/latest/download/tokflame.tgz --summary

A few engineering decisions I cared about:

1. **Causal prompt-cache diagnosis, not just hit %.** Rather than only reporting an aggregate hit ratio, tokflame tracks each agent lane (`main` vs parallel `subagent:*`) separately so subagent cold-starts don't cause false alarms. When a warm thread's cache read suddenly drops, it classifies the cause:
   - `TTL_EXPIRED` (>5m idle pause, configurable to 60m for 1h extended caching)
   - `MODEL_SWITCH` (switching models mid-thread on a 100K+ context)
   - `CONTEXT_COMPACTION`
   - `PREFIX_MUTATION` (same model, <5m gap, no compaction—usually dynamic timestamps or shifting MCP tool schemas)

2. **Compounding tool-output bloat.** A 100 KB verbose `npm test` or `cargo test` dump doesn't just cost tokens once—it gets re-read across every downstream turn in that lane. Tokflame estimates the compounding replay cost alongside consecutive failing retry loops, redundant full-file reads, and Turn #1 MCP baseline tax.

3. **Zero runtime dependencies & 100% local.** `dependencies: {}` in package.json (total npm tarball is ~255 KB, including the static React/Tailwind flamegraph UI). The local server binds strictly to `127.0.0.1`, never phones home, and reads OpenCode's SQLite DB via Node's built-in `node:sqlite` in read-only mode.

Out of the box it auto-discovers Claude Code, cc-haha (`~/.claude/cc-haha/traces`), Codex CLI, Gemini CLI, OpenCode, Cursor (local transcripts + Usage CSV exports), and Antigravity.

Would love feedback on pricing edge cases, adapter formats I missed, or other wasteful agent patterns worth detecting!
```

---

## 3. X (Twitter) Launch Thread (Non-Blue / Strictly ≤ 280 chars per tweet)

### Tweet 1 (Attach `docs/dashboard-preview.png` or a 15s GIF)
```text
ccusage shows how much your agent spent.

tokflame shows WHERE it burned & WHY your prompt cache broke.

Local token flamegraph for Claude Code, Codex, Gemini CLI, Cursor & OpenCode.
0 deps · 100% offline.

Try: npx -y github:s7yyyy/tokflame --demo
https://github.com/s7yyyy/tokflame
```

### Tweet 2 (Attach an exported 1200×630 PNG Autopsy Card)
```text
Flamegraph a real session and the waste jumps off the screen:

• Model switch on 139K ctx: -$2.41
• Pause past 5m cache TTL: -$0.40
• Giant npm test dump echoed 9x
• 4-turn error retry loop

Exports a privacy-redacted PNG card to roast your own burn 👆
```

### Tweet 3 (Causal Cache Autopsy)
```text
Most trackers only show a cache hit %.

tokflame tracks main vs subagent lanes separately and pinpoints WHY cache collapsed:
• TTL_EXPIRED (5m or 60m)
• MODEL_SWITCH
• CONTEXT_COMPACTION
• PREFIX_MUTATION (unstable prompt / MCP tools)
```

### Tweet 4 (Privacy, 7 Agents & CTA)
```text
Built for speed & privacy:
• 0 runtime deps (~255 KB pkg)
• Binds strictly to 127.0.0.1, zero uploads
• 7 agents out of the box (incl. cc-haha & Antigravity) + Cursor CSV
• EN / 中文 UI + terminal --summary

MIT · PRs welcome:
https://github.com/s7yyyy/tokflame
```

---

## 4. Reddit Posts

### For `r/ClaudeAI` & `r/codex`
**Title:** `I built tokflame: a local token flamegraph & prompt-cache autopsy tool for Claude Code / Codex / Cursor (zero deps, 100% offline)`

**Body:**
```markdown
Like a lot of people here, I love `ccusage` for seeing daily totals, but I kept wondering *why* certain sessions burned 3–5x more than others.

So I built **tokflame** — an open-source, 100% local flamegraph profiler that parses your existing session logs (`~/.claude/projects`, `~/.codex/sessions`, `~/.gemini/tmp`, OpenCode, Cursor transcripts/CSV, `cc-haha` traces) and opens an interactive DevTools-style view on `127.0.0.1`:

- **Interactive Token Flamegraph** with 3 color modes: *Cost Heat*, *Cache Health*, and *Waste Radar* (tracks subagent lanes separately).
- **Causal Cache-Miss Autopsy**: tells you whether a cache drop was a **5-min TTL timeout**, a **mid-session model switch**, **compaction**, or an unexpected **prefix mutation** (e.g., unstable MCP tool schemas).
- **Compounding Bloat & Loop Radar**: flags giant untruncated test logs (including their downstream replay cost), consecutive error retry loops, redundant full-file reads, and Turn #1 MCP baseline tax.
- **Privacy-redacted PNG Autopsy Cards** + **ANSI terminal mode** (`npx tokflame --summary`).

Zero runtime dependencies, zero uploads, MIT licensed.

Quick try (zero clone, 255 KB prebuilt tarball):
```bash
npx -y https://github.com/s7yyyy/tokflame/releases/latest/download/tokflame.tgz        # auto-scans local logs
npx -y https://github.com/s7yyyy/tokflame/releases/latest/download/tokflame.tgz --demo # built-in demo traces
```

Repo: https://github.com/s7yyyy/tokflame

Curious what the weirdest token leak you've found in your own sessions is!
```

---

## 5. 中文社区首发版（V2EX / Linux.do）

**标题：** `开源了一个本地 AI 编程 Token 火焰图 & 缓存失效尸检工具 tokflame（支持 Claude Code / cc-haha / Codex / Cursor / Gemini CLI / OpenCode / Antigravity）`

**正文：**
```markdown
平时用 `ccusage` 能看到每天花了多少钱，但总不知道“这一轮到底为什么突然烧了这么多、提示词缓存究竟在哪一步崩了”。

于是写了个纯本地的开源诊断工具 **tokflame**（TypeScript，**0 运行时依赖**，打包仅 255 KB，服务只绑定 `127.0.0.1`，绝不上传任何日志）：

一行命令即可零克隆秒开体验（直接拉取 GitHub Release 255 KB 预构建包，0 运行时依赖）：
```bash
npx -y https://github.com/s7yyyy/tokflame/releases/latest/download/tokflame.tgz           # 自动扫描本机 7 款主流 AI 编程工具日志
npx -y https://github.com/s7yyyy/tokflame/releases/latest/download/tokflame.tgz --demo    # 没日志也能用内置数据集体验
npx -y https://github.com/s7yyyy/tokflame/releases/latest/download/tokflame.tgz --summary # 纯终端彩色尸检报告
```

核心和传统账单工具的区别：
1. **交互式 Token 火焰图**：支持按「费用热力 / 缓存健康 / 浪费雷达」三色切换，点击任意块下钻缩放，独立区分主线程与 Subagent 轨道。
2. **因果级缓存失效归因**：不只给一个命中率百分比，而是直接指出具体哪一轮因为 `5m/60m TTL 过期`、`中途切模型`、`上下文压缩` 还是 `异常前缀漂移（动态时间戳/MCP 变动）` 导致缓存重建。
3. **复利浪费雷达**：自动抓出没截断的巨型 `npm test`/`pytest` 日志（并算出它在后续多轮里被反复复读的复利开销）、连续报错重试死循环、同一文件反复全量读取、以及首轮 MCP 常驻税。
4. **一键导出隐私脱敏 PNG 尸检卡片**（默认打码仓库名与文件路径）+ 原生中英文切换 & USD/CNY/EUR 换算。

GitHub（MIT 协议，欢迎 Star 和提 PR 扩展新适配器）：
https://github.com/s7yyyy/tokflame
```
