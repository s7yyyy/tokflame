# Contributing to `tokflame`

Thanks for your interest in contributing to **tokflame**! The easiest and highest-impact way to contribute is adding a new **Agent Adapter** or improving causal diagnostic rules.

## Local Development

```bash
git clone https://github.com/s7yyyy/tokflame.git
cd tokflame
npm install
npm run typecheck
npm test
npm run build
node dist/cli.js --demo
```

For live frontend HMR during UI work:
```bash
# Terminal 1: local API server
node dist/cli.js --demo --no-open --port 4318
# Terminal 2: Vite dev server (proxies /api to 127.0.0.1:4318)
npm run dev:web
```

## Adding a New Agent Adapter (~80 lines)

1. Create `src/adapters/<agent>.ts` implementing `LogAdapter` from [`src/adapters/types.ts`](src/adapters/types.ts):
   - `discoverFiles()` (or `discoverSessions()` for SQLite/multi-file stores)
   - `canParse(sampleContent, filePath)`
   - `parseContent(content, filePath)` returning a normalized `AgentSession`
2. Add your agent ID to `AgentType` in `src/adapters/types.ts` and register it in `DEFAULT_ADAPTERS` inside `src/adapters/index.ts`.
3. Add a distinct badge color in `web/src/utils/format.ts` (`agentBadgeClass`).
4. Add a unit test in `tests/tokflame.test.ts` with a **sanitized synthetic fixture** (never commit personal logs or API keys).

## Core Principles

- **Zero runtime dependencies** in `package.json` (`dependencies: {}`). Keep `npx tokflame` instant.
- **100% local & privacy-first** — never phone home, never bind outside `127.0.0.1`.
- **Deterministic diagnostics** — causal autopsy rules must run locally in milliseconds without calling external LLMs.
