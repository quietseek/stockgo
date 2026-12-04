import type {
  InvestorProfile,
  KlinePoint,
  LiveQuote,
  PortfolioSummary,
  PositionMetrics,
  StockSignalBadge,
  Transaction,
  WatchlistItem,
} from '../types/domain';
import type { TradeBehaviorReport, TradeImpactSimulation } from '../engine/tradeAnalytics';
import type { TriggeredAlertEvent } from '../engine/alertEngine';
import type { PortfolioLookthroughReport } from '../engine/lookthrough';
import type { AttachedReportDoc } from './docReader';
import { formatMoney, formatPercent, formatPrice, marketLabel, normalizeSymbolKey } from './format';

const STYLE_LABELS: Record<string, string> = {
  value: '价值红利 / 低估长持',
  growth: '成长趋势 / 景气赛道',
  swing: '波段交易 / 量价择时',
  dca: '指数 / ETF 定期定投',
  balanced: '核心-卫星均衡配置',
};

const RISK_LABELS: Record<string, string> = {
  conservative: '保守型（严控回撤优先）',
  moderate: '稳健型（收益与回撤平衡）',
  aggressive: '进取型（可承受较高波动）',
};

export function formatInvestorProfileContext(profile?: InvestorProfile | null): string {
  if (!profile) return '';
  const lines: string[] = [];
  if (profile.style && STYLE_LABELS[profile.style]) {
    lines.push(`- 投资风格: ${STYLE_LABELS[profile.style]}`);
  }
  if (profile.riskTolerance && RISK_LABELS[profile.riskTolerance]) {
    lines.push(`- 风险偏好: ${RISK_LABELS[profile.riskTolerance]}`);
  }
  if (profile.maxSingleWeightPct > 0) {
    lines.push(`- 单票仓位红线: ${profile.maxSingleWeightPct.toFixed(0)}%`);
  }
  if (profile.stopLossRule?.trim()) {
    lines.push(`- 止损与风控纪律: ${profile.stopLossRule.trim()}`);
  }
  if (profile.customPrompt?.trim()) {
    lines.push(`- 个性化补充偏好: ${profile.customPrompt.trim()}`);
  }
  if (lines.length === 0) return '';
  return `【个人投资风格画像】\n${lines.join('\n')}`;
}

export function buildStockDiagnosisPrompt(params: {
  item: WatchlistItem;
  quote?: LiveQuote;
  position?: PositionMetrics;
  transactions: Transaction[];
  kline: KlinePoint[];
  signals: StockSignalBadge[];
  fundFlow?: { mainNet: number; mainNetRatio: number; retailNet: number; date: string } | null;
  mcpAttached: boolean;
  investorProfile?: InvestorProfile | null;
}): string {
  const {
    item,
    quote,
    position,
    transactions,
    kline,
    signals,
    fundFlow,
    mcpAttached,
    investorProfile,
  } = params;
  const recentBars = kline.slice(-10);
  const latest = recentBars[recentBars.length - 1];

  const lines: string[] = [
    `请作为资深量化与基本面投研助手，对标的 **${item.name} (${item.symbol}, ${marketLabel(item.market)})** 进行深度诊断。`,
    '',
    '### 1. 实时行情快照',
    quote
      ? `- 最新价: ${formatPrice(quote.price, item.assetType)} ${quote.currency} | 涨跌: ${quote.change >= 0 ? '+' : ''}${formatPrice(quote.change)} (${formatPercent(quote.changePercent)})
- 今开: ${formatPrice(quote.open)} | 最高: ${formatPrice(quote.high)} | 最低: ${formatPrice(quote.low)} | 昨收: ${formatPrice(quote.prevClose)}
- 换手率: ${quote.turnoverRate != null ? `${quote.turnoverRate.toFixed(2)}%` : 'N/A'} | PE: ${quote.pe != null ? quote.pe.toFixed(2) : 'N/A'} | PB: ${quote.pb != null ? quote.pb.toFixed(2) : 'N/A'} | 总市值: ${quote.marketCap != null ? `${quote.marketCap.toFixed(2)}亿` : 'N/A'}
- 52周区间: ${quote.low52w != null ? formatPrice(quote.low52w) : 'N/A'} ~ ${quote.high52w != null ? formatPrice(quote.high52w) : 'N/A'}`
      : '- 暂未获取到最新实时行情。',
    '',
    '### 2. 我的持仓与交易流水（移动加权平均法）',
    position && (position.hasPosition || position.isCleared)
      ? `- 当前持仓: ${position.shares} 股 | 移动加权成本价: ${formatPrice(position.avgCost)} | 摊薄成本价: ${formatPrice(position.dilutedCost)}
- 当前市值: ${formatMoney(position.marketValue, position.currency)} (组合仓位占比 ${position.weightPct.toFixed(1)}%)
- 当日盈亏: ${formatMoney(position.todayPnl, position.currency, { signed: true })} | 持有浮盈亏: ${formatMoney(position.unrealizedPnl, position.currency, { signed: true })} (${formatPercent(position.unrealizedPnlPct)})
- 累计已实现盈亏(含分红减费): ${formatMoney(position.realizedPnl, position.currency, { signed: true })} | 总盈亏: ${formatMoney(position.totalPnl, position.currency, { signed: true })}`
      : '- 当前为纯自选观察标的，尚无持仓记录。',
  ];

  if (item.thesis && (item.thesis.summary || item.thesis.invalidation)) {
    lines.push('', '### 2.5 我预设的买入逻辑档案');
    if (item.thesis.summary) lines.push(`- 核心逻辑: ${item.thesis.summary}`);
    if (item.thesis.catalysts) lines.push(`- 关键催化: ${item.thesis.catalysts}`);
    if (item.thesis.invalidation) lines.push(`- 证伪/退出条件: ${item.thesis.invalidation}`);
  }

  if (transactions.length > 0) {
    lines.push('- 最近交易流水:');
    for (const tx of transactions.slice(-5)) {
      lines.push(
        `  - ${tx.executedAt} [${tx.type}] 数量:${tx.shares} 价格:${tx.price} 金额:${tx.amount} 费用:${tx.fee} ${tx.note ? `(${tx.note})` : ''}`
      );
    }
  }

  if (latest) {
    lines.push(
      '',
      '### 3. 技术指标与近期走势（前复权日线）',
      `- 最新均线: MA5=${latest.ma5?.toFixed(2) ?? 'N/A'}, MA10=${latest.ma10?.toFixed(2) ?? 'N/A'}, MA20=${latest.ma20?.toFixed(2) ?? 'N/A'}`,
      `- MACD: DIF=${latest.macdDif?.toFixed(3) ?? 'N/A'}, DEA=${latest.macdDea?.toFixed(3) ?? 'N/A'}, 柱=${latest.macdBar?.toFixed(3) ?? 'N/A'}`,
      `- RSI: RSI6=${latest.rsi6?.toFixed(1) ?? 'N/A'}, RSI12=${latest.rsi12?.toFixed(1) ?? 'N/A'}`,
      '- 近 10 个交易日收盘:',
      recentBars.map((b) => `  ${b.date}: 收${b.close.toFixed(2)} (${b.changePercent != null ? formatPercent(b.changePercent) : '--'})`).join('\n')
    );
  }

  if (signals.length > 0) {
    lines.push('- 近期技术信号: ' + signals.map((s) => `${s.date} ${s.description}(${s.direction})`).join('；'));
  }

  if (fundFlow) {
    lines.push(
      `- 资金流向 (${fundFlow.date}): 主力净流入 ${fundFlow.mainNet.toFixed(2)}（占比 ${fundFlow.mainNetRatio.toFixed(2)}%），散户净流入 ${fundFlow.retailNet.toFixed(2)}`
    );
  }

  const profileCtx = formatInvestorProfileContext(investorProfile);
  if (profileCtx) {
    lines.push('', profileCtx);
  }

  lines.push(
    '',
    '### 请输出结构化诊断（使用中文 Markdown）',
    '1. **一句话结论与当前所处趋势阶段**（多头/震荡/弱势及量价配合情况）',
    '2. **基本面与消息面核验**（如有工具请查近期财务指标与公告/快讯；公募基金可查前十大重仓）',
    '3. **技术面关键位**：支撑位、阻力位与均线/MACD/RSI 共振信号',
    '4. **结合我当前持仓成本与投资风格的应对策略**：加仓/持有/分批止盈/风控止损区间建议',
    '5. **核心风险提示**（需警惕的催化或基本面/流动性风险）',
    '6. **K线画线数据块**：请在回答最后附带一个 ```stockgo-levels 代码块，包含 2~4 个最关键的数值价位 JSON 数组，格式示例：`[{"kind":"support","price":100.5,"label":"MA20支撑"},{"kind":"resistance","price":112,"label":"前高压力"},{"kind":"stop_loss","price":96,"label":"防守止损"},{"kind":"target","price":120,"label":"阶段目标"}]`（`kind` 仅限 `support`/`resistance`/`stop_loss`/`target`，`price` 为纯数字）。',
    mcpAttached
      ? '（提示：当前会话已启用行情/基本面工具，如需补充财务摘要、公告快讯、板块排行、基金重仓或资金流请按需调用。）'
      : '（注意：以上分析仅供参考，不构成具体投资承诺。）'
  );

  return lines.join('\n');
}

export function buildPortfolioReviewPrompt(params: {
  watchlist: WatchlistItem[];
  quotes: Record<string, LiveQuote>;
  summary: PortfolioSummary;
  mcpAttached: boolean;
  investorProfile?: InvestorProfile | null;
}): string {
  const { watchlist, quotes, summary, mcpAttached, investorProfile } = params;

  const holdingRows = watchlist
    .map((w) => {
      const key = normalizeSymbolKey(w.symbol);
      const pos = summary.positions[key];
      const q = quotes[key];
      if (!pos || (!pos.hasPosition && !pos.isCleared)) return null;
      return `| ${w.name}(${w.symbol}) | ${marketLabel(w.market)} | ${pos.hasPosition ? pos.shares : '已清仓'} | ${formatPrice(pos.avgCost)} | ${q ? formatPrice(q.price) : '--'} | ${pos.weightPct.toFixed(1)}% | ${formatMoney(pos.unrealizedPnl, pos.currency, { signed: true })} (${formatPercent(pos.unrealizedPnlPct)}) | ${formatMoney(pos.realizedPnl, pos.currency, { signed: true })} |`;
    })
    .filter(Boolean);

  const profileCtx = formatInvestorProfileContext(investorProfile);

  return [
    '请对我的跨市场自选股持仓组合进行一次全面复盘与风控体检：',
    '',
    '### 组合总览（按最新汇率折算 CNY）',
    `- 持仓总市值: ${formatMoney(summary.totalMarketValueCNY, 'CNY')} | 总持仓成本: ${formatMoney(summary.totalCostBasisCNY, 'CNY')}`,
    `- 当日盈亏: ${formatMoney(summary.todayPnlCNY, 'CNY', { signed: true })} (${formatPercent(summary.todayPnlPct)})`,
    `- 持有浮盈亏: ${formatMoney(summary.unrealizedPnlCNY, 'CNY', { signed: true })} (${formatPercent(summary.unrealizedPnlPct)})`,
    `- 累计已实现盈亏(含分红扣费): ${formatMoney(summary.realizedPnlCNY, 'CNY', { signed: true })} | 累计总盈亏: ${formatMoney(summary.totalPnlCNY, 'CNY', { signed: true })}`,
    `- 持仓标的数: ${summary.holdingCount} 只 | 历史清仓: ${summary.clearedCount} 只`,
    '',
    '### 持仓明细',
    '| 标的 | 市场 | 持仓量 | 成本价 | 现价 | 仓位 | 持有浮盈亏 | 已实现盈亏 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...(holdingRows.length > 0 ? holdingRows : ['| 暂无持仓记录 | - | - | - | - | - | - | - |']),
    ...(profileCtx ? ['', profileCtx] : []),
    '',
    '### 请给出专业复盘报告',
    '1. **收益归因**：哪些标的是主要利润引擎，哪些在拖累净值？已实现收益与浮盈的平衡如何？',
    '2. **仓位与集中度体检**：单一标的或单一市场（A/港/美）是否突破我的仓位红线？跨币种暴露是否合理？',
    '3. **再平衡与操作清单**：按优先级列出 3 条可执行调仓或观察建议（含触发条件）。',
    mcpAttached ? '（可调用内置工具补充行业板块强弱、基金重仓或大盘背景。）' : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildMarketBriefingPrompt(params: {
  indices: LiveQuote[];
  watchlist: WatchlistItem[];
  quotes: Record<string, LiveQuote>;
  summary: PortfolioSummary;
  mcpAttached: boolean;
  investorProfile?: InvestorProfile | null;
}): string {
  const { indices, watchlist, quotes, summary, mcpAttached, investorProfile } = params;

  const idxLines = indices.map(
    (idx) => `- ${idx.name}: ${formatPrice(idx.price)} (${formatPercent(idx.changePercent)})`
  );

  const movers = watchlist
    .map((w) => ({ w, q: quotes[normalizeSymbolKey(w.symbol)] }))
    .filter((x) => Boolean(x.q))
    .sort((a, b) => Math.abs(b.q!.changePercent) - Math.abs(a.q!.changePercent))
    .slice(0, 8)
    .map(
      ({ w, q }) =>
        `- ${w.name}(${w.symbol}): ${formatPrice(q!.price)} (${formatPercent(q!.changePercent)})`
    );

  const profileCtx = formatInvestorProfileContext(investorProfile);

  return [
    '请结合以下主要指数和我的自选股实时表现，生成一份简洁高效的「今日盘面速报」：',
    '',
    '### 全球核心指数',
    ...idxLines,
    '',
    '### 自选股波动居前标的',
    ...(movers.length > 0 ? movers : ['- 暂无行情数据']),
    '',
    `### 我的组合今日表现: ${formatMoney(summary.todayPnlCNY, 'CNY', { signed: true })} (${formatPercent(summary.todayPnlPct)})`,
    ...(profileCtx ? ['', profileCtx] : []),
    '',
    '请用 3 分钟可读完的篇幅总结：',
    '1. **跨市场情绪与主线板块**（A 股 / 港股 / 美股风险偏好对比，以及领涨/领跌主线板块）',
    '2. **我的自选异动点评**（领涨/领跌标的的可能驱动与观察点）',
    '3. **今日盯盘重点提醒**（值得重点留意的临界点或防守位）',
    mcpAttached ? '（欢迎先调用 `get_sector_rank` 与 `get_stock_news` 获取今日领涨板块和 7×24 市场快讯，再给出盘面解读。）' : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildTradeBehaviorPrompt(params: {
  report: TradeBehaviorReport;
  investorProfile?: InvestorProfile | null;
}): string {
  const { report, investorProfile } = params;
  const profileCtx = formatInvestorProfileContext(investorProfile);

  const mktLines = report.marketAttributions.map(
    (m) =>
      `| ${marketLabel(m.market)} | ${m.holdingCount} 只 | ${formatMoney(m.marketValueCNY, 'CNY')} (${m.weightPct.toFixed(1)}%) | ${formatMoney(m.realizedPnlCNY, 'CNY', { signed: true })} | ${formatMoney(m.unrealizedPnlCNY, 'CNY', { signed: true })} | ${formatMoney(m.totalPnlCNY, 'CNY', { signed: true })} |`
  );

  const monthLines = report.monthlyStats.map(
    (m) =>
      `- ${m.month}: 买入 ${m.buyCount} 笔 / 卖出 ${m.sellCount} 笔 | 已实现盈亏 ${formatMoney(m.realizedPnlCNY, 'CNY', { signed: true })} | 费用 ${formatMoney(m.feeCNY, 'CNY')}`
  );

  return [
    '请作为我的「个人交易行为与投研教练」，基于我本地账本的真实历史交易统计做一次深度行为体检：',
    '',
    '### 1. 交易绩效与行为核心统计（折算 CNY）',
    `- 交易笔数: 共 ${report.totalTxCount} 笔（买入 ${report.buyCount} / 卖出 ${report.sellCount} / 分红 ${report.dividendCount}）`,
    `- 已平仓/减仓胜率: ${report.winRatePct != null ? `${report.winRatePct.toFixed(1)}% (${report.winCount}盈 / ${report.lossCount}亏)` : '暂无已平仓记录'}`,
    `- 盈亏比: ${report.profitLossRatio != null ? `${report.profitLossRatio.toFixed(2)}（单笔均盈 ${formatMoney(report.avgWinCNY, 'CNY')} / 均亏 ${formatMoney(report.avgLossCNY, 'CNY')}）` : '暂无足够样本'}`,
    `- 平均持仓周期: ${report.avgHoldingDays != null ? `约 ${report.avgHoldingDays.toFixed(1)} 天` : 'N/A'}`,
    `- 累计总盈亏: ${formatMoney(report.totalPnlCNY, 'CNY', { signed: true })}（已实现 ${formatMoney(report.totalRealizedPnlCNY, 'CNY', { signed: true })} + 浮盈亏 ${formatMoney(report.totalUnrealizedPnlCNY, 'CNY', { signed: true })}）`,
    `- 累计分红: ${formatMoney(report.totalDividendCNY, 'CNY')} | 累计手续费/税费: ${formatMoney(report.totalFeeCNY, 'CNY')}${report.feeToTurnoverPct != null ? `（占成交额 ${report.feeToTurnoverPct.toFixed(3)}%）` : ''}`,
    report.maxPositionName
      ? `- 最大单一持仓: ${report.maxPositionName} (${report.maxPositionSymbol})，仓位占比 ${report.maxPositionWeightPct.toFixed(1)}%`
      : '- 当前无持仓标的',
    '',
    '### 2. 分市场收益归因',
    '| 市场 | 持仓数 | 市值占比 | 已实现盈亏 | 持有浮盈亏 | 总盈亏 |',
    '| --- | --- | --- | --- | --- | --- |',
    ...(mktLines.length > 0 ? mktLines : ['| 暂无数据 | - | - | - | - | - |']),
    '',
    '### 3. 近 6 个月交易节奏',
    ...(monthLines.length > 0 ? monthLines : ['- 暂无月度流水']),
    '',
    '### 4. 盈亏榜首与系统初筛行为信号',
    `- 盈利前 3: ${report.topWinners.length > 0 ? report.topWinners.map((w) => `${w.name}(${formatMoney(w.totalPnlCNY, 'CNY', { signed: true })})`).join('、') : '无'}`,
    `- 亏损前 3: ${report.topLosers.length > 0 ? report.topLosers.map((l) => `${l.name}(${formatMoney(l.totalPnlCNY, 'CNY', { signed: true })})`).join('、') : '无'}`,
    ...(report.behaviorFlags.length > 0
      ? report.behaviorFlags.map((f) => `- ⚠️ ${f}`)
      : ['- 暂未触发明显风险信号']),
    ...(profileCtx ? ['', profileCtx] : []),
    '',
    '### 请输出「交易行为体检报告」（中文 Markdown）',
    '1. **交易习惯画像**：我的真实交易行为是否与设定的投资风格匹配？偏左侧抄底、右侧追涨还是高频折腾？',
    '2. **心理偏差诊断**：重点剖析是否存在处置效应（拿亏不拿盈）、仓位失衡、过早止盈或交易摩擦损耗。',
    '3. **下阶段 3 条可量化的交易纪律改进清单**（直接可执行的仓位、止损或操作频率守则）。',
  ].join('\n');
}

export function buildPreTradeEvaluationPrompt(params: {
  item: WatchlistItem;
  proposedTx: Transaction;
  sim: TradeImpactSimulation;
  quote?: LiveQuote;
  investorProfile?: InvestorProfile | null;
  mcpAttached: boolean;
}): string {
  const { item, proposedTx, sim, quote, investorProfile, mcpAttached } = params;
  const actionLabel = proposedTx.type === 'buy' ? '买入 / 加仓' : '卖出 / 减仓';
  const profileCtx = formatInvestorProfileContext(investorProfile);

  return [
    `我正准备执行一笔 **${actionLabel}** 操作，请你作为「交易前冷静风控官」帮我做一次决策前评估：`,
    '',
    '### 1. 拟执行交易计划',
    `- 标的: **${item.name} (${item.symbol}, ${marketLabel(item.market)})**`,
    `- 方向与数量: ${actionLabel} ${proposedTx.shares} 股 @ ${formatPrice(proposedTx.price, item.assetType)} ${proposedTx.currency}（手续费 ${proposedTx.fee}，涉及资金约 ${formatMoney(sim.tradeValue, sim.currency)}）`,
    quote
      ? `- 当前市价: ${formatPrice(quote.price, item.assetType)} ${quote.currency}（当日 ${formatPercent(quote.changePercent)}，PE ${quote.pe != null ? quote.pe.toFixed(2) : 'N/A'}）`
      : '',
    proposedTx.note ? `- 本笔操作备注/理由: ${proposedTx.note}` : '',
    '',
    '### 2. 账本精确试算结果（成交前后对比）',
    `- 持仓股数: ${sim.beforeShares} → **${sim.afterShares}**`,
    `- 移动加权成本价: ${formatPrice(sim.beforeAvgCost, item.assetType)} → **${formatPrice(sim.afterAvgCost, item.assetType)}**${sim.avgCostDeltaPct != null ? `（变化 ${formatPercent(sim.avgCostDeltaPct)}）` : ''}`,
    `- 组合仓位占比: ${sim.beforeWeightPct.toFixed(1)}% → **${sim.afterWeightPct.toFixed(1)}%**（变化 ${sim.weightDeltaPct >= 0 ? '+' : ''}${sim.weightDeltaPct.toFixed(1)}%）`,
    sim.estimatedRealizedPnl != null
      ? `- 本笔预计锁定已实现盈亏: ${formatMoney(sim.estimatedRealizedPnl, sim.currency, { signed: true })}`
      : '',
    sim.exceedsMaxWeight
      ? `- ⚠️ **仓位红线预警**：成交后单票占比将达到 ${sim.afterWeightPct.toFixed(1)}%，超过个人设定的 ${sim.maxSingleWeightPct.toFixed(0)}% 上限！`
      : '',
    item.thesis?.summary ? `- 该标的既定买入逻辑: ${item.thesis.summary}` : '',
    item.thesis?.invalidation ? `- 该标的证伪条件: ${item.thesis.invalidation}` : '',
    ...(profileCtx ? ['', profileCtx] : []),
    '',
    '### 请给出冷静评估（简明扼要，1 分钟读完）',
    '1. **结论评级**：推荐执行 / 建议分批缩小仓位 / 建议暂缓观望（并说明核心原因）',
    '2. **仓位与成本合理性**：此次加减仓对风险敞口和盈亏比的影响是否划算？',
    '3. **反向质疑（Devil’s Advocate）**：列出 2 个可能让我后悔的风险点，以及执行后的止损/防守价位建议。',
    mcpAttached ? '（可按需调用行情工具核验该标的近期 K 线、资金流或最新公告。）' : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildThesisReviewPrompt(params: {
  item: WatchlistItem;
  quote?: LiveQuote;
  position?: PositionMetrics;
  transactions: Transaction[];
  investorProfile?: InvestorProfile | null;
  mcpAttached: boolean;
}): string {
  const { item, quote, position, transactions, investorProfile, mcpAttached } = params;
  const profileCtx = formatInvestorProfileContext(investorProfile);

  return [
    `请帮我梳理并回溯标的 **${item.name} (${item.symbol}, ${marketLabel(item.market)})** 的投资逻辑（Thesis Tracking）：`,
    '',
    '### 当前持仓与行情',
    quote
      ? `- 最新价: ${formatPrice(quote.price, item.assetType)} ${quote.currency} (${formatPercent(quote.changePercent)}) | PE: ${quote.pe != null ? quote.pe.toFixed(2) : 'N/A'} | PB: ${quote.pb != null ? quote.pb.toFixed(2) : 'N/A'}`
      : '- 暂未获取到实时报价',
    position && position.hasPosition
      ? `- 当前持仓: ${position.shares} 股 | 成本价: ${formatPrice(position.avgCost)} | 浮盈亏: ${formatPercent(position.unrealizedPnlPct)} | 仓位占比: ${position.weightPct.toFixed(1)}%`
      : '- 当前为自选观察标的（无持仓）',
    item.thesis?.summary ? `- 历史记录的核心逻辑: ${item.thesis.summary}` : '- 尚未记录正式投资逻辑',
    item.thesis?.catalysts ? `- 历史记录的催化剂: ${item.thesis.catalysts}` : '',
    item.thesis?.invalidation ? `- 历史记录的证伪条件: ${item.thesis.invalidation}` : '',
    transactions.length > 0
      ? `- 历史交易备注摘录: ${transactions
          .filter((t) => t.note)
          .slice(-5)
          .map((t) => `[${t.executedAt.slice(0, 10)} ${t.type}] ${t.note}`)
          .join('；') || '无备注'}`
      : '',
    ...(profileCtx ? ['', profileCtx] : []),
    '',
    '### 请输出投资逻辑追踪卡',
    '1. **3 条核心看多逻辑（Core Thesis）**：结合最新财务与行业景气度提炼（如有工具请核验 `get_financial_summary` 和 `get_stock_news`）',
    '2. **关键证伪条件（Invalidation Triggers）**：出现哪 2~3 种基本面或价格信号时，说明买入逻辑已被破坏，应果断退出？',
    '3. **现状对照检查**：当前价格与基本面是否依然支持持有/介入？给出「逻辑完整 / 逻辑削弱 / 逻辑证伪」三选一判定。',
    mcpAttached ? '（建议优先调用财务摘要与近期公告工具进行核验。）' : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export interface CompareStockEntry {
  item: WatchlistItem;
  quote?: LiveQuote;
  position?: PositionMetrics;
  change20dPct?: number | null;
  volatility20dPct?: number | null;
}

export function buildCompareStocksPrompt(params: {
  entries: CompareStockEntry[];
  investorProfile?: InvestorProfile | null;
  mcpAttached: boolean;
}): string {
  const { entries, investorProfile, mcpAttached } = params;
  const profileCtx = formatInvestorProfileContext(investorProfile);

  const rows = entries.map(({ item, quote, position, change20dPct, volatility20dPct }) => {
    const priceStr = quote ? `${formatPrice(quote.price, item.assetType)} ${quote.currency}` : '--';
    const dayStr = quote ? formatPercent(quote.changePercent) : '--';
    const ch20 = change20dPct != null ? formatPercent(change20dPct) : '--';
    const vol20 = volatility20dPct != null ? `${volatility20dPct.toFixed(1)}%` : '--';
    const peStr = quote?.pe != null ? quote.pe.toFixed(2) : '--';
    const pbStr = quote?.pb != null ? quote.pb.toFixed(2) : '--';
    const capStr = quote?.marketCap != null && quote.marketCap > 0 ? `${quote.marketCap.toFixed(0)}亿` : '--';
    const posStr = position?.hasPosition
      ? `持仓 ${position.weightPct.toFixed(1)}% (${formatPercent(position.unrealizedPnlPct)})`
      : '未持仓';
    return `| ${item.name}(${item.symbol}) | ${marketLabel(item.market)} | ${priceStr} | ${dayStr} | ${ch20} | ${vol20} | ${peStr} / ${pbStr} | ${capStr} | ${posStr} |`;
  });

  return [
    `请对以下 **${entries.length} 只标的** 进行横向 PK 深度对比（${entries.map((e) => e.item.name).join(' vs ')}）：`,
    '',
    '### 对比数据矩阵',
    '| 标的 | 市场 | 现价 | 当日涨跌 | 近20日涨跌 | 20日波动率 | PE / PB | 总市值 | 我的持仓 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
    ...(profileCtx ? ['', profileCtx] : []),
    '',
    '### 请输出结构化横向对比报告（中文 Markdown）',
    '1. **多维度 PK 评分表**：从「趋势动能 / 估值性价比 / 基本面质地 / 波动风险」四维打分（1~10 分）并简述理由',
    '2. **核心差异与相关性**：它们是同赛道替代关系还是互补关系？各自最核心的催化与短板是什么？',
    '3. **配置与择优建议**：如果只能重仓一只，或者按比例组合配置，结合我的投资风格给出具体排序与配比建议。',
    mcpAttached
      ? '（可调用 `get_financial_summary`、`get_fund_flow` 或 `get_fund_holdings` 补充财务与重仓对比。）'
      : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildInlineCardExplainPrompt(params: {
  item: WatchlistItem;
  cardTitle: string;
  snapshotText: string;
  quote?: LiveQuote;
  position?: PositionMetrics;
  investorProfile?: InvestorProfile | null;
}): string {
  const { item, cardTitle, snapshotText, quote, position, investorProfile } = params;
  const profileCtx = formatInvestorProfileContext(investorProfile);

  return [
    `请对 **${item.name} (${item.symbol})** 的「${cardTitle}」数据进行精炼解读（控制在 4~6 行要点内，直给结论，不写长篇大论）：`,
    '',
    quote
      ? `- 当前价: ${formatPrice(quote.price, item.assetType)} ${quote.currency} (${formatPercent(quote.changePercent)})`
      : '',
    position?.hasPosition
      ? `- 我的持仓成本: ${formatPrice(position.avgCost, item.assetType)}（浮盈亏 ${formatPercent(position.unrealizedPnlPct)}）`
      : '',
    '',
    `### ${cardTitle}快照`,
    snapshotText,
    ...(profileCtx ? ['', profileCtx] : []),
    '',
    '请直接回答：1) 当前数据反映多空/资金/筹码的什么信号？ 2) 对短线/波段操作有什么直接参考意义？',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildAnomalyAttributionPrompt(params: {
  event: TriggeredAlertEvent;
  quote?: LiveQuote;
  position?: PositionMetrics;
  investorProfile?: InvestorProfile | null;
  mcpAttached: boolean;
}): string {
  const { event, quote, position, investorProfile, mcpAttached } = params;
  const profileCtx = formatInvestorProfileContext(investorProfile);

  return [
    `我的盯盘预警/异动监控刚刚触发，请帮我做一次快速的 **「盘中异动 AI 归因」**：`,
    '',
    `- 触发事件: **${event.headline}**`,
    `- 事件详情: ${event.detail}`,
    event.symbol ? `- 标的: ${event.name} (${event.symbol})` : '- 范围: 持仓组合整体',
    quote
      ? `- 最新行情: ${formatPrice(quote.price)} ${quote.currency} (${formatPercent(quote.changePercent)}) | 成交额 ${quote.amount > 0 ? quote.amount.toFixed(0) : '--'}`
      : '',
    position?.hasPosition
      ? `- 我的持仓: ${position.shares} 股 | 成本 ${formatPrice(position.avgCost)} | 浮盈亏 ${formatPercent(position.unrealizedPnlPct)} | 仓位 ${position.weightPct.toFixed(1)}%`
      : '',
    ...(profileCtx ? ['', profileCtx] : []),
    '',
    '请用精炼的篇幅直接给出：',
    '1. **异动主因（Why is it moving?）**：结合最新公告/快讯与所属板块走势，用 2~3 句话说明可能诱因',
    '2. **性质定性**：属于基本面/事件催化、板块联动、还是纯情绪/流动性波动？',
    '3. **当下应对建议**：结合我的持仓成本给出“观察不动 / 逢高减仓 / 逢低关注 / 严格止损”的清晰建议与关键参考价位。',
    mcpAttached
      ? '（请优先调用 `get_stock_news` 和 `get_sector_rank` 核验最新公告、7×24 快讯与板块强弱。）'
      : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildLookthroughReviewPrompt(params: {
  report: PortfolioLookthroughReport;
  investorProfile?: InvestorProfile | null;
}): string {
  const { report, investorProfile } = params;
  const profileCtx = formatInvestorProfileContext(investorProfile);

  const rows = report.topExposures.map(
    (e) =>
      `| ${e.name}(${e.code}) | ${formatMoney(e.directValueCNY, 'CNY')} | ${formatMoney(e.indirectValueCNY, 'CNY')} | ${formatMoney(e.totalValueCNY, 'CNY')} | **${e.effectiveWeightPct.toFixed(1)}%** | ${e.sources.map((s) => s.label).join('、')} |`
  );

  const overlapLines =
    report.overlappingExposures.length > 0
      ? report.overlappingExposures.map(
          (o) =>
            `- ⚠️ **${o.name} (${o.code})**：穿透后合计占总仓位 **${o.effectiveWeightPct.toFixed(1)}%**（来自 ${o.sources.length} 个持仓：${o.sources.map((s) => s.label).join(' + ')}）`
        )
      : ['- 暂未发现明显的跨基金/个股重复重仓重叠。'];

  return [
    '请基于以下「股票 + ETF + 公募基金底层持仓穿透」统计结果，帮我做一次真实的隐性风险体检：',
    '',
    '### 1. 资产穿透概况',
    `- 持仓总市值: ${formatMoney(report.totalPortfolioCNY, 'CNY')}`,
    `- 直接个股持仓: ${formatMoney(report.directStockValueCNY, 'CNY')} | 基金/ETF 持仓: ${formatMoney(report.fundAndEtfValueCNY, 'CNY')}（已穿透 ${report.parsedFundCount} 只基金前十大重仓）`,
    '',
    '### 2. 穿透后真实前十大底层标的暴露',
    '| 底层标的 | 直接持有 | 基金间接穿透 | 穿透合计 | 真实占组合比 | 持仓来源 |',
    '| --- | --- | --- | --- | --- | --- |',
    ...(rows.length > 0 ? rows : ['| 暂无可穿透持仓 | - | - | - | - | - |']),
    '',
    '### 3. 隐性重叠提示',
    ...overlapLines,
    ...(profileCtx ? ['', profileCtx] : []),
    '',
    '### 请给出穿透风控建议',
    '1. **隐性集中度评估**：合并基金重仓后，哪些单一标的或行业实际上已经“明分散、暗重仓”？是否突破我的单票仓位红线？',
    '2. **组合去冗余建议**：哪些基金与个股高度重叠，可以通过替换或减仓提升真正的风险分散度？',
  ].join('\n');
}

export function buildReportDocSummaryPrompt(params: {
  doc: AttachedReportDoc;
  userQuestion: string;
  item?: WatchlistItem | null;
  quote?: LiveQuote;
  position?: PositionMetrics;
  investorProfile?: InvestorProfile | null;
}): string {
  const { doc, userQuestion, item, quote, position, investorProfile } = params;
  const profileCtx = formatInvestorProfileContext(investorProfile);

  return [
    userQuestion.trim()
      ? `用户针对上传文档《${doc.name}》的提问：${userQuestion.trim()}`
      : `请作为资深行业研究员，速读并深度解读我上传的财报/公告/研报文档《**${doc.name}**》：`,
    '',
    item
      ? `### 关联标的与我的持仓\n- 标的: ${item.name} (${item.symbol})${quote ? ` | 现价 ${formatPrice(quote.price, item.assetType)} (${formatPercent(quote.changePercent)})` : ''}${position?.hasPosition ? `\n- 我的持仓: ${position.shares} 股 | 成本 ${formatPrice(position.avgCost, item.assetType)} | 浮盈亏 ${formatPercent(position.unrealizedPnlPct)}` : '\n- 当前为观察标的（未持仓）'}`
      : '',
    ...(profileCtx ? ['', profileCtx] : []),
    '',
    '### 文档正文内容',
    '```text',
    doc.text,
    '```',
    '',
    '### 请结构化输出速读结论',
    '1. **3 句话核心要点**（业绩/观点/事件定性）',
    '2. **超预期点与低于预期/隐忧点**（尽量提炼具体数字或同比环比变化）',
    '3. **对当前持仓/操作的具体影响与跟踪指标**',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildScheduledBriefingPrompt(params: {
  kind: 'morning' | 'close';
  indices: LiveQuote[];
  watchlist: WatchlistItem[];
  quotes: Record<string, LiveQuote>;
  summary: PortfolioSummary;
  mcpAttached: boolean;
  investorProfile?: InvestorProfile | null;
}): string {
  const { kind, indices, watchlist, quotes, summary, mcpAttached, investorProfile } = params;
  const base = buildMarketBriefingPrompt({
    indices,
    watchlist,
    quotes,
    summary,
    mcpAttached,
    investorProfile,
  });
  const prefix =
    kind === 'morning'
      ? '【定时任务 · 每日盘前早报】请重点汇总隔夜美股/港股情绪、汇率与外盘映射，指出今日开盘最值得盯紧的持仓与观察位。\n\n'
      : '【定时任务 · 每日收盘复盘】请重点复盘今日组合盈亏归因、领涨领跌主线板块及明日应对预案。\n\n';
  return prefix + base;
}
