import { describe, expect, it } from "vitest";
import {
  AntigravityAdapter,
  buildDemoSessions,
  CcHahaAdapter,
  ClaudeCodeAdapter,
  CodexAdapter,
  CursorAdapter,
  GeminiCliAdapter,
  OpenCodeAdapter,
  parseRawLog,
} from "../src/adapters/index.js";
import { analyzeSession, analyzeSessions, redactText } from "../src/analyzer/index.js";

describe("ClaudeCodeAdapter", () => {
  it("deduplicates streaming records by message.id, pairs tool results, and detects MCP/subagents", () => {
    const t0 = Date.parse("2026-12-26T10:00:00Z");
    const lines = [
      // Partial streaming chunk for msg_1
      JSON.stringify({
        type: "assistant",
        sessionId: "sess-cc-1",
        cwd: "/Users/dev/acme-app",
        timestamp: new Date(t0).toISOString(),
        message: {
          id: "msg_1",
          role: "assistant",
          model: "claude-sonnet-4-6",
          content: [
            {
              type: "tool_use",
              id: "tu_1",
              name: "mcp__github__list_issues",
              input: { repo: "acme/app" },
            },
          ],
          usage: {
            input_tokens: 500,
            cache_creation_input_tokens: 18000,
            cache_read_input_tokens: 0,
            output_tokens: 120,
          },
        },
      }),
      // Final chunk for same msg_1 (should replace partial, not double-count!)
      JSON.stringify({
        type: "assistant",
        sessionId: "sess-cc-1",
        cwd: "/Users/dev/acme-app",
        timestamp: new Date(t0 + 1000).toISOString(),
        message: {
          id: "msg_1",
          role: "assistant",
          model: "claude-sonnet-4-6",
          content: [
            {
              type: "tool_use",
              id: "tu_1",
              name: "mcp__github__list_issues",
              input: { repo: "acme/app" },
            },
          ],
          usage: {
            input_tokens: 500,
            cache_creation_input_tokens: 18000,
            cache_read_input_tokens: 0,
            output_tokens: 450,
          },
        },
      }),
      // Tool result in user message
      JSON.stringify({
        type: "user",
        sessionId: "sess-cc-1",
        timestamp: new Date(t0 + 2000).toISOString(),
        message: {
          role: "user",
          content: [
            {
              type: "tool_result",
              tool_use_id: "tu_1",
              content: "x".repeat(20_000),
              is_error: false,
            },
          ],
        },
      }),
      // Subagent sidechain turn
      JSON.stringify({
        type: "assistant",
        sessionId: "sess-cc-1",
        isSidechain: true,
        agentId: "researcher",
        timestamp: new Date(t0 + 4000).toISOString(),
        message: {
          id: "msg_2",
          role: "assistant",
          model: "claude-sonnet-4-6",
          content: [{ type: "text", text: "Subagent finished." }],
          usage: {
            input_tokens: 400,
            cache_creation_input_tokens: 12000,
            cache_read_input_tokens: 0,
            output_tokens: 300,
          },
        },
      }),
    ].join("\n");

    const adapter = new ClaudeCodeAdapter();
    const session = adapter.parseContent(lines, "/Users/dev/.claude/projects/-acme-app/s1.jsonl");
    expect(session).not.toBeNull();
    expect(session!.turns).toHaveLength(2);
    expect(session!.turns[0]!.usage.outputTokens).toBe(450);
    expect(session!.turns[0]!.tools[0]!.mcpServer).toBe("github");
    expect(session!.turns[0]!.tools[0]!.outputBytes).toBe(20_000);
    expect(session!.turns[1]!.isSubagent).toBe(true);
    expect(session!.turns[1]!.agentName).toBe("subagent:researcher");
  });
});

describe("CodexAdapter", () => {
  it("parses Codex rollout JSONL and treats cached_input_tokens as a subset of input_tokens", () => {
    const lines = [
      JSON.stringify({
        timestamp: "2026-12-26T11:00:00Z",
        type: "session_meta",
        payload: { id: "codex-01", cwd: "/code/sync-engine" },
      }),
      JSON.stringify({
        timestamp: "2026-12-26T11:00:01Z",
        type: "turn_context",
        payload: { model: "gpt-5-codex" },
      }),
      JSON.stringify({
        timestamp: "2026-12-26T11:00:02Z",
        type: "response_item",
        payload: {
          type: "function_call",
          call_id: "c1",
          name: "shell",
          arguments: JSON.stringify({ cmd: "cargo test" }),
        },
      }),
      JSON.stringify({
        timestamp: "2026-12-26T11:00:04Z",
        type: "response_item",
        payload: {
          type: "function_call_output",
          call_id: "c1",
          output: "error: failed to compile",
        },
      }),
      JSON.stringify({
        timestamp: "2026-12-26T11:00:05Z",
        type: "event_msg",
        payload: {
          type: "token_count",
          info: {
            last_token_usage: {
              input_tokens: 30_000,
              cached_input_tokens: 24_000,
              output_tokens: 1_500,
              reasoning_output_tokens: 900,
            },
          },
        },
      }),
    ].join("\n");

    const parsed = parseRawLog(lines, "rollout-1.jsonl");
    expect(parsed).not.toBeNull();
    expect(parsed!.agent).toBe("codex");
    expect(parsed!.project).toBe("sync-engine");
    expect(parsed!.turns).toHaveLength(1);
    expect(parsed!.turns[0]!.usage.inputTokens).toBe(6_000);
    expect(parsed!.turns[0]!.usage.cacheReadTokens).toBe(24_000);
    expect(parsed!.turns[0]!.tools[0]!.isError).toBe(true);
  });
});

describe("GeminiCliAdapter", () => {
  it("parses append-only session-*.jsonl with message_update, thoughts, cached tokens, and toolCalls", () => {
    const lines = [
      JSON.stringify({
        type: "session_metadata",
        sessionId: "gem-sess-1",
        projectHash: "abcdef1234567890",
        startTime: "2026-12-26T12:00:00Z",
        kind: "main",
      }),
      JSON.stringify({
        type: "user",
        id: "u1",
        timestamp: "2026-12-26T12:00:01Z",
        content: "Fix failing unit test",
      }),
      JSON.stringify({
        type: "gemini",
        id: "g1",
        timestamp: "2026-12-26T12:00:03Z",
        model: "gemini-2.5-pro",
        content: "Running pytest...",
        toolCalls: [
          {
            id: "tc1",
            name: "mcp__github__get_pr",
            args: { pr: 42 },
            result: "ok".repeat(400),
          },
        ],
        tokens: { input: 20_000, cached: 15_000, output: 400, thoughts: 300 },
      }),
      JSON.stringify({
        type: "message_update",
        id: "g1",
        tokens: { input: 20_000, cached: 15_000, output: 600, thoughts: 500 },
      }),
    ].join("\n");

    const parsed = parseRawLog(lines, "/home/dev/.gemini/tmp/abcdef1234567890/chats/session-1.jsonl");
    expect(parsed).not.toBeNull();
    expect(parsed!.agent).toBe("gemini-cli");
    expect(parsed!.turns).toHaveLength(1);
    expect(parsed!.turns[0]!.usage.inputTokens).toBe(5_000);
    expect(parsed!.turns[0]!.usage.cacheReadTokens).toBe(15_000);
    expect(parsed!.turns[0]!.usage.outputTokens).toBe(1_100);
    expect(parsed!.turns[0]!.usage.reasoningTokens).toBe(500);
    expect(parsed!.turns[0]!.tools[0]!.mcpServer).toBe("github");
  });

  it("parses legacy monolithic session-*.json format", () => {
    const legacy = JSON.stringify({
      sessionId: "gem-legacy",
      projectHash: "112233445566",
      messages: [
        { type: "user", content: "Inspect package.json" },
        {
          type: "gemini",
          id: "m1",
          model: "gemini-2.5-flash",
          tokens: { input: 8_000, cached: 6_000, output: 200 },
          toolCalls: [{ name: "read_file", args: { path: "package.json" }, result: "{}" }],
        },
      ],
    });
    const adapter = new GeminiCliAdapter();
    const session = adapter.parseContent(legacy, "session-legacy.json");
    expect(session).not.toBeNull();
    expect(session!.turns[0]!.usage.inputTokens).toBe(2_000);
    expect(session!.turns[0]!.usage.cacheReadTokens).toBe(6_000);
  });
});

describe("OpenCodeAdapter", () => {
  it("parses exported OpenCode session JSON with nested cache tokens, tools, and compaction parts", () => {
    const payload = JSON.stringify({
      info: { id: "oc-sess-9", directory: "/workspace/api-gateway" },
      messages: [
        {
          id: "m1",
          role: "user",
          parts: [{ type: "text", text: "Add rate limiter middleware" }],
        },
        {
          id: "m2",
          role: "assistant",
          time: { created: 1766740000000, completed: 1766740008000 },
          model: { providerID: "anthropic", id: "claude-sonnet-4-6" },
          tokens: { input: 1_200, output: 850, cache: { read: 22_000, write: 3_400 } },
          parts: [
            {
              type: "tool",
              callID: "call-1",
              tool: "bash",
              state: { status: "error", input: { command: "npm test" }, error: "Exit code 1" },
            },
          ],
        },
        {
          id: "m3",
          role: "assistant",
          time: { created: 1766740020000, completed: 1766740025000 },
          model: { providerID: "anthropic", id: "claude-sonnet-4-6" },
          tokens: { input: 900, output: 420, cache: { read: 1_000, write: 12_000 } },
          parts: [{ type: "compaction" }],
        },
      ],
    });

    const parsed = parseRawLog(payload, "opencode-export.json");
    expect(parsed).not.toBeNull();
    expect(parsed!.agent).toBe("opencode");
    expect(parsed!.project).toBe("api-gateway");
    expect(parsed!.turns).toHaveLength(2);
    expect(parsed!.turns[0]!.usage.cacheReadTokens).toBe(22_000);
    expect(parsed!.turns[0]!.usage.cacheCreationTokens).toBe(3_400);
    expect(parsed!.turns[0]!.tools[0]!.isError).toBe(true);
    expect(parsed!.turns[1]!.isCompaction).toBe(true);

    const direct = new OpenCodeAdapter();
    expect(direct.id).toBe("opencode");
  });
});

describe("CursorAdapter", () => {
  it("parses Cursor dashboard Usage Events CSV chronologically and runs cache autopsy", () => {
    // Newest-first as exported from cursor.com/dashboard
    const csv = [
      "Date,Kind,Model,Max Mode,Input (w/ Cache Write),Input (w/o Cache Write),Cache Read,Output Tokens,Total Tokens,Cost",
      "2026-12-26T10:10:00Z,Included,claude-sonnet-4-6,No,65000,500,0,1200,66700,0.26",
      "2026-12-26T10:01:00Z,Included,claude-sonnet-4-6,No,3000,400,60000,900,64300,0.04",
      "2026-12-26T10:00:00Z,Included,claude-sonnet-4-6,No,60000,500,0,800,61300,0.24",
    ].join("\n");

    const parsed = parseRawLog(csv, "cursor-usage-events.csv");
    expect(parsed).not.toBeNull();
    expect(parsed!.agent).toBe("cursor");
    expect(parsed!.turns).toHaveLength(3);
    // Chronological order restored: 10:00 -> 10:01 -> 10:10 (9m idle -> TTL miss!)
    const report = analyzeSession(parsed!);
    expect(report.findings.some((f) => f.category === "cache-ttl")).toBe(true);
  });

  it("parses local Cursor agent-transcripts JSONL", () => {
    const jsonl = [
      JSON.stringify({ role: "user", content: "Refactor navbar spacing" }),
      JSON.stringify({
        role: "assistant",
        model: "claude-sonnet-4-6",
        content: "Updated navbar padding across layout components.",
        usage: { input_tokens: 1_200, cache_read_input_tokens: 18_000, output_tokens: 340 },
      }),
    ].join("\n");

    const adapter = new CursorAdapter();
    const session = adapter.parseContent(
      jsonl,
      "/Users/dev/.cursor/projects/my-web-app/agent-transcripts/session-1.jsonl",
    );
    expect(session).not.toBeNull();
    expect(session!.project).toBe("my-web-app");
    expect(session!.turns[0]!.usage.cacheReadTokens).toBe(18_000);
  });
});

describe("AntigravityAdapter", () => {
  it("parses Antigravity PLANNER_RESPONSE and GENERIC tool-result records accurately", () => {
    const lines = [
      JSON.stringify({
        step_index: 0,
        source: "USER_EXPLICIT",
        type: "USER_INPUT",
        created_at: "2026-12-26T10:00:00Z",
        content: "<USER_REQUEST>Build token profiler</USER_REQUEST>",
      }),
      JSON.stringify({
        step_index: 1,
        source: "MODEL",
        type: "PLANNER_RESPONSE",
        created_at: "2026-12-26T10:00:05Z",
        model: "gemini-4-neon-high",
        input_tokens: 2460,
        cache_read_tokens: 17463,
        output_tokens: 664,
        thinking: "Checking project files first...",
        tool_calls: [
          {
            name: "call_mcp_tool",
            args: { ServerName: '"agy-gemini-app_mcp"', ToolName: '"gemini_search"' },
          },
        ],
      }),
      JSON.stringify({
        step_index: 2,
        source: "SYSTEM",
        type: "GENERIC",
        status: "DONE",
        created_at: "2026-12-26T10:00:08Z",
        content: "search result payload",
        truncated_fields: ["content"],
      }),
    ].join("\n");

    const parsed = parseRawLog(
      lines,
      "C:/Users/dev/.gemini/antigravity/brain/conv-12345/.system_generated/logs/transcript.jsonl",
    );
    expect(parsed).not.toBeNull();
    expect(parsed!.agent).toBe("antigravity");
    expect(parsed!.id).toBe("conv-12345");
    expect(parsed!.project).toBe("Build token profiler");
    expect(parsed!.turns).toHaveLength(1);
    expect(parsed!.turns[0]!.usage.inputTokens).toBe(2460);
    expect(parsed!.turns[0]!.usage.cacheReadTokens).toBe(17463);
    expect(parsed!.turns[0]!.tools[0]!.name).toBe("gemini_search");
    expect(parsed!.turns[0]!.tools[0]!.mcpServer).toBe("agy-gemini-app_mcp");
    expect(parsed!.turns[0]!.tools[0]!.outputBytes).toBe(21);

    const direct = new AntigravityAdapter();
    expect(direct.id).toBe("antigravity");
  });
});

describe("CcHahaAdapter", () => {
  it("parses cc-haha traces JSONL, merges pending->ok updates by id, and extracts agentId/compaction", () => {
    const lines = [
      // Pending call entry (should be merged with completed record below)
      JSON.stringify({
        type: "call",
        record: {
          id: "call-1",
          sessionId: "cchaha-sess-7",
          source: "proxy",
          provider: { id: "p1", name: "Anthropic Direct", format: "anthropic" },
          model: "claude-sonnet-4-6",
          status: "pending",
          startedAt: "2026-12-26T12:00:00Z",
          request: { method: "POST", url: "https://api.anthropic.com/v1/messages", body: { bytes: 8200 } },
        },
      }),
      // Completed update for same call-1
      JSON.stringify({
        type: "call",
        record: {
          id: "call-1",
          sessionId: "cchaha-sess-7",
          source: "proxy",
          querySource: "desktop-chat",
          provider: { id: "p1", name: "Anthropic Direct", format: "anthropic" },
          model: "claude-sonnet-4-6",
          status: "ok",
          startedAt: "2026-12-26T12:00:00Z",
          durationMs: 2400,
          usage: {
            inputTokens: 1200,
            outputTokens: 640,
            cacheCreationInputTokens: 24000,
            cacheReadInputTokens: 0,
          },
          request: { method: "POST", url: "https://api.anthropic.com/v1/messages", body: { bytes: 8200 } },
          response: {
            status: 200,
            body: {
              bytes: 1800,
              preview: JSON.stringify({
                content: [{ type: "tool_use", id: "tu1", name: "mcp__github__get_issue", input: { id: 1 } }],
              }),
            },
          },
        },
      }),
      JSON.stringify({
        type: "event",
        event: { phase: "compaction", title: "Context compacted" },
      }),
      JSON.stringify({
        type: "call",
        record: {
          id: "call-2",
          sessionId: "cchaha-sess-7",
          source: "anthropic",
          agentId: "reviewer-1",
          model: "claude-sonnet-4-6",
          status: "ok",
          startedAt: "2026-12-26T12:00:20Z",
          durationMs: 1800,
          usage: {
            inputTokens: 800,
            outputTokens: 320,
            cacheCreationInputTokens: 1000,
            cacheReadInputTokens: 15000,
          },
          request: { method: "POST", url: "https://api.anthropic.com/v1/messages", body: { bytes: 5000 } },
        },
      }),
    ].join("\n");

    const parsed = parseRawLog(lines, "C:/Users/dev/.claude/cc-haha/traces/cchaha-sess-7.jsonl");
    expect(parsed).not.toBeNull();
    expect(parsed!.agent).toBe("cc-haha");
    expect(parsed!.turns).toHaveLength(2);
    expect(parsed!.turns[0]!.usage.cacheCreationTokens).toBe(24_000);
    expect(parsed!.turns[0]!.tools[0]!.mcpServer).toBe("github");
    expect(parsed!.turns[1]!.isSubagent).toBe(true);
    expect(parsed!.turns[1]!.agentName).toBe("subagent:reviewer-1");
    expect(parsed!.turns[1]!.isCompaction).toBe(true);

    const direct = new CcHahaAdapter();
    expect(direct.id).toBe("cc-haha");
  });

  it("parses exported cc-haha TraceSession JSON snapshot", () => {
    const exported = JSON.stringify({
      sessionId: "trace-exp-1",
      session: { id: "trace-exp-1", title: "Fix auth", projectPath: "/repo/auth-service" },
      calls: [
        {
          id: "c1",
          sessionId: "trace-exp-1",
          source: "proxy",
          model: "gpt-5",
          status: "ok",
          startedAt: "2026-12-26T13:00:00Z",
          durationMs: 1500,
          usage: { inputTokens: 3000, outputTokens: 500, cacheReadInputTokens: 12000 },
        },
      ],
    });
    const parsed = parseRawLog(exported, "trace-exp-1.json");
    expect(parsed).not.toBeNull();
    expect(parsed!.agent).toBe("cc-haha");
    expect(parsed!.project).toBe("auth-service");
    expect(parsed!.turns[0]!.usage.cacheReadTokens).toBe(12_000);
  });
});

describe("Causal Cache Autopsy & Waste Detector", () => {
  it("detects TTL miss, model switch, tool bloat, retry loop, redundant reads, and startup tax on demo sessions", () => {
    const sessions = buildDemoSessions();
    const report = analyzeSessions(sessions, "demo");

    expect(report.sessionCount).toBe(4);
    expect(report.totalCostUsd).toBeGreaterThan(0);
    expect(report.totalRecoverableWasteUsd).toBeGreaterThan(0);

    const checkout = report.sessions[0]!;
    const categories = new Set(checkout.findings.map((f) => f.category));
    expect(categories.has("cache-ttl")).toBe(true);
    expect(categories.has("cache-model-switch")).toBe(true);
    expect(categories.has("tool-bloat")).toBe(true);
    expect(categories.has("retry-loop")).toBe(true);
    expect(categories.has("redundant-read")).toBe(true);
    expect(categories.has("mcp-baseline-tax")).toBe(true);
    expect(checkout.subagentCount).toBe(2);
    expect(checkout.flamegraph.children.length).toBe(3); // main + 2 subagents

    const codex = report.sessions[1]!;
    const codexCats = new Set(codex.findings.map((f) => f.category));
    expect(codexCats.has("cache-prefix-mutation")).toBe(true);
    expect(codexCats.has("cache-compaction")).toBe(true);

    const gemini = report.sessions[2]!;
    expect(gemini.agent).toBe("gemini-cli");
    const geminiCats = new Set(gemini.findings.map((f) => f.category));
    expect(geminiCats.has("cache-ttl")).toBe(true);
    expect(geminiCats.has("tool-bloat")).toBe(true);

    const healthy = report.sessions[3]!;
    expect(healthy.healthGrade).toBe("A");
    expect(healthy.findings).toHaveLength(0);
  });

  it("isolates subagent lanes so subagent cold-starts do not falsely flag main-thread cache misses", () => {
    const adapter = new CodexAdapter();
    expect(adapter.id).toBe("codex");

    const demo = buildDemoSessions()[0]!;
    const report = analyzeSession(demo);
    // Turn #3 on main comes right after Turn #2 (subagent:code-search) and should stay healthy
    const turn3 = report.turns.find((t) => t.index === 3);
    expect(turn3?.cacheStatus).toBe("healthy");
  });

  it("respects custom cacheTtlMinutes and toolBloatKb analysis options", () => {
    const checkout = buildDemoSessions()[0]!;
    const stdReport = analyzeSession(checkout, { cacheTtlMinutes: 5, toolBloatKb: 16 });
    const extReport = analyzeSession(checkout, { cacheTtlMinutes: 60, toolBloatKb: 64 });

    // Under 60m TTL, the 7m 20s idle pause at Turn #9 is classified as prefix-mutation instead of TTL expiration
    expect(stdReport.findings.some((f) => f.category === "cache-ttl")).toBe(true);
    expect(extReport.findings.some((f) => f.category === "cache-ttl")).toBe(false);

    // Raising toolBloatKb from 16 to 64 reduces tool-bloat findings
    const stdBloats = stdReport.findings.filter((f) => f.category === "tool-bloat").length;
    const extBloats = extReport.findings.filter((f) => f.category === "tool-bloat").length;
    expect(extBloats).toBeLessThan(stdBloats);
  });

  it("redacts personal paths, emails, and API keys", () => {
    const raw = "Read /Users/alice/secret/app.ts by alice@example.com with sk-1234567890abcdef";
    const clean = redactText(raw);
    expect(clean).not.toContain("alice");
    expect(clean).not.toContain("sk-1234567890abcdef");
  });
});
