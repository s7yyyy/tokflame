import type { Locale } from "./settings";
import type { AutopsyFinding, CacheStatus } from "./types";

const EN = {
  localBadge: "100% Local · Zero Uploads",
  demoBadge: "DEMO DATASET",
  loadLog: "Load Log",
  parsing: "Parsing...",
  loadLogTooltip:
    "Supports Claude Code, cc-haha traces, Codex CLI, Gemini CLI, OpenCode, Cursor (.csv/.jsonl) and Antigravity",
  exportCard: "Export Autopsy Card",
  settings: "Settings",
  loading: "Loading local token flamegraph...",
  loadErrorTitle: "Unable to load report",
  wasteLabel: "waste",
  turnsUnit: "turns",
  subagentsUnit: "subagents",
  sessionBurn: "Session Burn",
  recoverableWaste: "Recoverable Waste",
  promptCacheHit: "Prompt Cache Hit Rate",
  sessionMeta: "Session Metadata",
  ofSpend: "of spend",
  rootCause: "root cause",
  rootCauses: "root causes",
  savedVsUncached: "Saved {amount} vs uncached",
  flameTitle: "Token Flamegraph",
  flameHint: "click any frame to zoom, hover to inspect",
  modeCostHeat: "Cost Heat",
  modeCacheHealth: "Cache Health",
  modeWasteRadar: "Waste Radar",
  resetZoom: "Reset Zoom",
  viewing: "Viewing",
  wasteLegend: "Bright red/orange frames indicate turns with avoidable token burn.",
  legendWarmHit: "Warm Hit",
  legendTtlMiss: "TTL Miss",
  legendPrefixDrift: "Prefix Drift",
  legendModelSwitch: "Model Switch",
  timelineTitle: "Per-Turn Context & Cache Breakdown",
  cacheRead: "Cache Read",
  cacheWrite: "Cache Write",
  uncachedInput: "Uncached Input",
  output: "Output",
  missTag: "MISS",
  turnLabel: "Turn",
  clearSelection: "Clear selection",
  toolInvocations: "Tool Invocations",
  topToolsTitle: "Top Tool Payload Footprint",
  topToolsSubtitle: "Sorted by total output injected into context",
  colTool: "Tool",
  colMcp: "MCP Server",
  colCalls: "Calls",
  colErrors: "Errors",
  colFootprint: "Output Footprint",
  autopsyTitle: "Causal Autopsy",
  issueUnit: "issue",
  issuesUnit: "issues",
  cleanSessionTitle: "Clean Session!",
  cleanSessionDesc: "No cache collapses, oversized tool dumps, or retry loops detected.",
  fixLabel: "Fix:",
  shareModalTitle: "Export Autopsy Share Card (1200×630 PNG)",
  privacyToggle:
    "Privacy Redaction (hide project name & file paths before posting to X/Reddit)",
  downloadPng: "Download PNG Card",
  cardHeader: "TOKEN AUTOPSY",
  cardKpiBurned: "TOTAL BURNED",
  cardKpiWaste: "RECOVERABLE WASTE",
  cardKpiCache: "CACHE HIT RATE",
  cardKpiTokens: "TOKENS PROCESSED",
  cardStripTitle: "SESSION FLAMEGRAPH STRIP (WIDTH = TOKENS · RED = WASTE / CACHE MISS)",
  cardCulpritsTitle: "TOP DIAGNOSTIC CULPRITS",
  cardCleanText: "✓ No major token leaks or cache invalidations detected.",
  cardFooter: "Analyzed 100% locally (zero uploads) · npx tokflame",
  cardGrade: "Grade",
  settingsTitle: "Preferences & Diagnostic Settings",
  settingsSubtitle: "Stored locally in your browser · changes apply immediately",
  settingLanguage: "Interface Language",
  settingLanguageDesc: "Switch dashboard, diagnostics, and exported share card language",
  settingCurrency: "Display Currency",
  settingCurrencyDesc: "Convert API cost estimates using built-in reference rates",
  settingCacheTtl: "Prompt Cache TTL Window",
  settingCacheTtlDesc:
    "Use 5 min for standard caching or 60 min if you use 1-hour extended caching",
  ttl5m: "5 minutes (Standard)",
  ttl60m: "60 minutes (1h Extended)",
  settingBloatKb: "Tool Output Bloat Threshold",
  settingBloatKbDesc: "Flag single tool outputs exceeding this payload size",
  settingDefaultColor: "Default Flamegraph Coloring",
  settingDefaultRedact: "Privacy Redaction by Default",
  settingDefaultRedactDesc: "Mask project name & file paths when opening Export Autopsy Card",
  resetDefaults: "Reset Defaults",
  done: "Done",
  tokensShort: "tokens",
  tokShort: "tok",
  wasteShort: "waste",
  cacheShort: "cache",
};

const ZH: typeof EN = {
  localBadge: "100% 本地运行 · 零上传",
  demoBadge: "演示数据集",
  loadLog: "加载日志",
  parsing: "解析中...",
  loadLogTooltip:
    "支持 Claude Code、cc-haha、Codex CLI、Gemini CLI、OpenCode、Cursor (.csv/.jsonl) 与 Antigravity",
  exportCard: "导出尸检卡片",
  settings: "设置",
  loading: "正在加载本地 Token 火焰图...",
  loadErrorTitle: "无法加载分析报告",
  wasteLabel: "可挽回浪费",
  turnsUnit: "轮",
  subagentsUnit: "个子代理",
  sessionBurn: "本会话总消耗",
  recoverableWaste: "可挽回浪费",
  promptCacheHit: "提示词缓存命中率",
  sessionMeta: "会话信息",
  ofSpend: "占总开销",
  rootCause: "项根因",
  rootCauses: "项根因",
  savedVsUncached: "相比无缓存已省 {amount}",
  flameTitle: "Token 火焰图",
  flameHint: "点击任意块下钻缩放，悬停查看详情",
  modeCostHeat: "费用热力",
  modeCacheHealth: "缓存健康",
  modeWasteRadar: "浪费雷达",
  resetZoom: "重置缩放",
  viewing: "当前视图",
  wasteLegend: "高亮红/橙色块表示存在可避免的 Token 浪费或缓存失效。",
  legendWarmHit: "缓存命中",
  legendTtlMiss: "TTL 过期",
  legendPrefixDrift: "前缀漂移",
  legendModelSwitch: "切换模型",
  timelineTitle: "逐轮上下文与缓存分布",
  cacheRead: "缓存读取",
  cacheWrite: "缓存写入",
  uncachedInput: "未缓存输入",
  output: "模型输出",
  missTag: "失效",
  turnLabel: "第 {n} 轮",
  clearSelection: "清除选中",
  toolInvocations: "工具调用明细",
  topToolsTitle: "工具输出体积排行",
  topToolsSubtitle: "按注入上下文的总字节数降序排列",
  colTool: "工具名",
  colMcp: "MCP 服务",
  colCalls: "调用次数",
  colErrors: "报错数",
  colFootprint: "输出体积",
  autopsyTitle: "因果尸检诊断",
  issueUnit: "项问题",
  issuesUnit: "项问题",
  cleanSessionTitle: "非常健康的会话！",
  cleanSessionDesc: "未检测到缓存崩塌、巨型日志灌入或连续报错死循环。",
  fixLabel: "优化建议：",
  shareModalTitle: "导出尸检分享卡片 (1200×630 PNG)",
  privacyToggle: "开启隐私脱敏（发 X / 社区前自动打码仓库名与文件路径）",
  downloadPng: "下载 PNG 卡片",
  cardHeader: "TOKEN 尸检报告",
  cardKpiBurned: "总开销",
  cardKpiWaste: "可挽回浪费",
  cardKpiCache: "缓存命中率",
  cardKpiTokens: "处理 TOKEN 总量",
  cardStripTitle: "会话火焰图缩略条（宽度 = Token 量 · 红色 = 浪费 / 缓存失效）",
  cardCulpritsTitle: "TOP 3 烧钱元凶",
  cardCleanText: "✓ 未检测到明显的 Token 浪费或缓存失效问题。",
  cardFooter: "100% 本地离线分析（零上传）· npx tokflame",
  cardGrade: "评级",
  settingsTitle: "偏好与诊断设置",
  settingsSubtitle: "仅保存在本地浏览器 · 修改立即生效",
  settingLanguage: "界面语言",
  settingLanguageDesc: "同时切换面板文案、诊断结论与导出的 PNG 分享卡片语言",
  settingCurrency: "显示币种",
  settingCurrencyDesc: "按内置参考汇率实时换算 API 估算费用",
  settingCacheTtl: "Prompt 缓存 TTL 窗口",
  settingCacheTtlDesc: "标准缓存选 5 分钟；如已启用 1 小时扩展缓存请切为 60 分钟",
  ttl5m: "5 分钟（标准缓存）",
  ttl60m: "60 分钟（1 小时扩展缓存）",
  settingBloatKb: "工具输出膨胀告警阈值",
  settingBloatKbDesc: "单次工具输出超过该体积时计入复利浪费",
  settingDefaultColor: "默认火焰图着色模式",
  settingDefaultRedact: "分享卡片默认开启隐私脱敏",
  settingDefaultRedactDesc: "打开导出卡片弹窗时自动打码项目名与文件路径",
  resetDefaults: "恢复默认",
  done: "完成",
  tokensShort: "tokens",
  tokShort: "tok",
  wasteShort: "浪费",
  cacheShort: "缓存",
};

export type Dict = typeof EN;

export function getDict(locale: Locale): Dict {
  return locale === "zh" ? ZH : EN;
}

export function localizeCacheStatus(status: CacheStatus | undefined, locale: Locale): string {
  if (locale === "en") {
    switch (status) {
      case "ttl-miss":
        return "TTL Cache Miss (>5m)";
      case "prefix-mutation":
        return "Prefix Mutation Miss";
      case "model-switch":
        return "Model Switch Reset";
      case "compaction":
        return "Compaction Reset";
      case "cold-start":
        return "Cold Start";
      case "healthy":
      default:
        return "Warm Cache Hit";
    }
  }
  switch (status) {
    case "ttl-miss":
      return "缓存 TTL 过期";
    case "prefix-mutation":
      return "前缀变更失效";
    case "model-switch":
      return "切模型重置缓存";
    case "compaction":
      return "上下文压缩重置";
    case "cold-start":
      return "首轮冷启动";
    case "healthy":
    default:
      return "缓存命中";
  }
}

export function localizeFinding(
  f: AutopsyFinding,
  locale: Locale,
): { title: string; detail: string; suggestion: string; evidence?: string } {
  if (locale === "en" || !f.params) {
    return {
      title: f.title,
      detail: f.detail,
      suggestion: f.suggestion,
      evidence: f.evidence,
    };
  }

  const p = f.params;
  switch (f.category) {
    case "cache-model-switch":
      return {
        title: `会话中途切换模型导致 ${p.rebuiltK}K 缓存失效`,
        detail: `第 #${p.turnIndex} 轮从 ${p.prevModel} 切换至 ${p.nextModel}，迫使整个提示词前缀从零重新冷写缓存。`,
        suggestion:
          "上下文超过 100K 时，建议将精简摘要交给新会话（或开启独立子代理），避免在同一线程中途切换模型。",
        evidence: f.evidence,
      };
    case "cache-ttl":
      return {
        title: `停顿 ${p.gap} 超过 ${p.ttlMinutes} 分钟 TTL，缓存失效（第 #${p.turnIndex} 轮）`,
        detail: `第 #${p.prevIndex} 轮与第 #${p.turnIndex} 轮之间间隔 ${p.gap}，缓存命中率从 ${p.prevHit}% 骤降至 ${p.currHit}%，重建了 ${p.rebuiltK}K tokens。`,
        suggestion:
          "尽量在缓存保活窗口内连续追问，或在支持的客户端开启 1 小时扩展缓存；长时间离开后建议开新会话。",
        evidence: `停顿 ${p.gap} · 重建 ${p.rebuiltK}K tokens`,
      };
    case "cache-prefix-mutation":
      return {
        title: `仅间隔 ${p.gap} 却发生异常前缀缓存失效（第 #${p.turnIndex} 轮）`,
        detail: `模型未变（${p.model}）且远未超过 ${p.ttlMinutes} 分钟 TTL，但缓存命中率从 ${p.prevHit}% 跌至 ${p.currHit}%。`,
        suggestion:
          "排查破坏前缀稳定性的动态内容：例如系统提示词中的实时时间戳、会话中途动态增删 MCP 工具列表，或 Hook 修改了规则文件。",
        evidence: `间隔 ${p.gap} · 同模型异常重建`,
      };
    case "cache-compaction":
      return {
        title: `第 #${p.turnIndex} 轮触发上下文压缩并重置缓存`,
        detail: `上下文从 ${p.prevK}K 压缩至 ${p.currK}K tokens，压缩后重建了 ${p.rebuiltK}K 缓存前缀。`,
        suggestion:
          "适度压缩可防爆窗，但过于频繁会破坏缓存复用；建议尽早截断过大的终端/测试输出以推迟压缩时机。",
        evidence: `${p.prevK}K → ${p.currK}K 上下文`,
      };
    case "tool-bloat":
      return {
        title: `第 #${p.turnIndex} 轮 ${p.toolName} 输出过大（${p.kb} KB ≈ ${p.tokensK}K tokens）`,
        detail: `${p.toolName}${p.target ? `（${p.target}）` : ""}一次性向上下文灌入 ${p.kb} KB 内容，并在后续 ${p.downstream} 轮对话中被反复复读计费。`,
        suggestion:
          "给测试/构建命令加上精简参数或截断管道（如 `--reporter=dot`、`pytest -q`、`| tail -n 80`），避免冗长日志持续拉高账单。",
        evidence: `${p.kb} KB 输出 · 后续复读 ${p.downstream} 轮`,
      };
    case "retry-loop":
      return {
        title: `${p.lane} 轨道连续 ${p.count} 轮报错重试死循环（第 #${p.firstIndex}–#${p.lastIndex} 轮）`,
        detail: `连续 ${p.count} 轮工具执行报错且未收敛。最近报错：“${p.sampleErr}”。`,
        suggestion:
          "连续失败 2 次后应暂停自动重试，人工确认报错断言或缩小为最小复现用例，再交给 Agent 修改。",
        evidence: `连续 ${p.count} 轮工具报错`,
      };
    case "redundant-read":
      return {
        title: `文件 "${p.fileTarget}" 在同一会话被全量读取 ${p.count} 次`,
        detail: `重复读取同一文件在 ${p.turns} 轮累计注入约 ${p.dupK}K 重复 tokens。`,
        suggestion: "文件已在上下文中时，改用指定行号切片读取或 grep 定位，避免反复全量 Read。",
        evidence: `全量读取 ${p.count} 次 · 重复约 ${p.dupK}K tokens`,
      };
    case "mcp-baseline-tax":
      return {
        title: `首轮常驻上下文税偏高：第 #1 轮即达 ${p.startupK}K tokens`,
        detail: `每次新建会话开局就需支付 ${p.startupK}K 基础前缀（系统提示词 + 规则文件 + MCP Schema${p.mcps ? `：${p.mcps}` : ""}）。`,
        suggestion:
          "按项目关闭未使用的 MCP Server，精简陈旧的 CLAUDE.md/AGENTS.md，或将长技能改为按需加载。",
        evidence: `首轮前缀 ${p.startupK}K${p.mcps ? ` · MCP: ${p.mcps}` : ""}`,
      };
    default:
      return {
        title: f.title,
        detail: f.detail,
        suggestion: f.suggestion,
        evidence: f.evidence,
      };
  }
}
