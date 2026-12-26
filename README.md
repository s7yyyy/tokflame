# 🔥 tokflame

[![Release](https://img.shields.io/github/v/release/s7yyyy/tokflame?color=f97316)](https://github.com/s7yyyy/tokflame/releases/latest)
[![CI](https://github.com/s7yyyy/tokflame/actions/workflows/ci.yml/badge.svg)](https://github.com/s7yyyy/tokflame/actions/workflows/ci.yml)
[![Zero Dependencies](https://img.shields.io/badge/runtime%20deps-0-10b981)](package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-3b82f6.svg)](LICENSE)

> **Chrome DevTools-style local token flamegraph & prompt-cache autopsy profiler for AI coding agents.**
>
> `ccusage` tells you *how much* you spent. **`tokflame`** shows you *where it burned, why your prompt cache broke, and how to cut 40%*.

- **Zero runtime dependencies** — instant `npx tokflame` startup
- **100% local & offline** — zero uploads, zero telemetry, server binds strictly to `127.0.0.1`
- **7 Major Agents & Workbenches Out of the Box** — auto-discovers **Claude Code**, **cc-haha** (`~/.claude/cc-haha/traces`), **Codex CLI**, **Gemini CLI**, **OpenCode** (SQLite + JSON storage), **Cursor** (local transcripts + Usage CSV exports), and **Antigravity** (`~/.gemini/antigravity/brain`)
- **Causal Cache Autopsy** — pinpoints *why* your prompt cache collapsed (`TTL >5m`, `Model Switch`, `Compaction`, or `Prefix Mutation`) instead of just showing an aggregate hit ratio
- **Waste & Loop Radar** — flags compounding oversized tool outputs (`npm test` / `cargo test` dumps), failing retry loops, redundant full-file reads, and heavy MCP startup baseline taxes
- **Shareable Autopsy Cards** — export a privacy-redacted `1200×630` PNG burn report for X / Reddit / team postmortems
- **Bilingual & Configurable** — built-in **English / 简体中文** UI, USD/CNY/EUR currency switcher, and live-recalculated Cache TTL (5m / 60m) & tool-bloat thresholds

![tokflame dashboard preview](docs/dashboard-preview.png)

---

## Supported Coding Agents

| Agent | Auto-Discovered Local Path / Store | Supported Formats |
| :--- | :--- | :--- |
| **Claude Code** | `~/.claude/projects/**/*.jsonl` | Streaming JSONL (deduped by `message.id`, subagents + MCP) |
| **cc-haha** | `~/.claude/cc-haha/traces/*.jsonl` (`$CC_HAHA_TRACE_DIR`) | Native API wire traces (`TraceCallRecord`, multi-provider, subagent `agentId`, compaction events) + exported TraceSession JSON |
| **Codex CLI** | `~/.codex/{sessions,archived_sessions}/**/*.jsonl` | Rollout JSONL (`token_count`, `response_item`, reasoning) |
| **Gemini CLI** | `~/.gemini/tmp/*/chats/session-*.{jsonl,json}` | Append-only JSONL (`message_update`, `thoughts`, `cached`) + legacy JSON |
| **OpenCode** | `~/.local/share/opencode/opencode.db` & `storage/` | Read-only SQLite via built-in `node:sqlite`, legacy JSON tree, or exported JSON/JSONL |
| **Cursor** | `~/.cursor/projects/*/agent-transcripts/**/*.jsonl` | Agent transcripts JSONL + Dashboard Usage Events `.csv` exports |
| **Antigravity** | `~/.gemini/antigravity/brain/*/.system_generated/logs/transcript.jsonl` | Native step-level JSONL (`PLANNER_RESPONSE`, `cache_read_tokens`, MCP calls) |

---

## Quick Start

Run directly with zero cloning and zero runtime dependencies (~255 KB prebuilt tarball):

```bash
# Auto-discover local logs across all 7 supported agents and open the interactive flamegraph
npx -y https://github.com/s7yyyy/tokflame/releases/latest/download/tokflame.tgz

# Try immediately with the built-in multi-agent demo dataset
npx -y https://github.com/s7yyyy/tokflame/releases/latest/download/tokflame.tgz --demo

# Fast ANSI autopsy summary right in your terminal (no browser)
npx -y https://github.com/s7yyyy/tokflame/releases/latest/download/tokflame.tgz --summary

# Or install globally once so you can just run `tokflame`
npm i -g https://github.com/s7yyyy/tokflame/releases/latest/download/tokflame.tgz
tokflame --demo
```

*(You can also run directly from GitHub source via `npx -y github:s7yyyy/tokflame --demo`.)*

---

## How `tokflame` Compares

| Capability | Billing meters (`ccusage`, `cctok`) | Cache graders (`claude-cache-analyzer`) | **`tokflame`** |
| :--- | :---: | :---: | :---: |
| Offline local JSONL parsing | ✅ | ✅ | ✅ |
| Subagent-aware interactive flamegraph | ❌ | ❌ | ✅ |
| Causal "Why did cache miss?" diagnosis | ❌ | Partial (hit % only) | ✅ (`TTL` / `Model` / `Prefix` / `Compaction`) |
| Compounding tool-output bloat cost | ❌ | ❌ | ✅ |
| Failing retry-loop & re-read radar | ❌ | ❌ | ✅ |
| Redacted PNG autopsy card export | ❌ | ❌ | ✅ |
| Zero runtime dependencies | ❌ | ❌ | ✅ |

---

## What It Catches

1. **5-min Cache TTL Collapse (`TTL_EXPIRED`)** — Detects idle pauses >5 minutes where your warm prompt cache expired and rebuilt 100K+ tokens from scratch.
2. **Unexpected Prefix Mutation (`PREFIX_MUTATION`)** — Same model, <5 min gap, no compaction, yet cache read dropped to near zero (usually caused by dynamic timestamps in instructions or shifting MCP tool definitions).
3. **Mid-Session Model Switch (`MODEL_SWITCH`)** — Quantifies the exact cold-write tax of switching models mid-thread on a large context.
4. **Compounding Tool Output Bloat (`tool-bloat`)** — Calculates not just the initial token size of an untruncated 100 KB `Bash` test dump, but the compounding replay cost across every downstream turn.
5. **Consecutive Failing Retry Loops (`retry-loop`)** — Highlights 3+ consecutive error turns on the same agent lane.
6. **Redundant Full-File Reads (`redundant-read`)** — Flags files read 3+ times in a single session.
7. **Startup / MCP Baseline Tax (`mcp-baseline-tax`)** — Exposes heavy Turn #1 prefix costs from bloated rules or unused MCP servers.

---

## Adding a New Agent Adapter

Want to add **Roo Code**, **Cline**, **Aider**, or **Windsurf**? Implement the `LogAdapter` interface in [`src/adapters/types.ts`](src/adapters/types.ts) (~100 lines) and register it in [`src/adapters/index.ts`](src/adapters/index.ts). PRs welcome!

---

## Local Development

```bash
npm install
npm test
npm run typecheck
npm run build
node dist/cli.js --demo
```

## License

MIT
