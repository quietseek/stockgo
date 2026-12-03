import type {
  KlinePoint,
  LiveQuote,
  PortfolioSummary,
  PositionMetrics,
  StockSignalBadge,
  Transaction,
  WatchlistItem,
} from '../types/domain';
import { formatMoney, formatPercent, formatPrice, marketLabel, normalizeSymbolKey } from './format';

export function buildStockDiagnosisPrompt(params: {
  item: WatchlistItem;
  quote?: LiveQuote;
  position?: PositionMetrics;
  transactions: Transaction[];
  kline: KlinePoint[];
  signals: StockSignalBadge[];
  fundFlow?: { mainNet: number; mainNetRatio: number; retailNet: number; date: string } | null;
  mcpAttached: boolean;
}): string {
  const { item, quote, position, transactions, kline, signals, fundFlow, mcpAttached } = params;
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

  lines.push(
    '',
    '### 请输出结构化诊断（使用中文 Markdown）',
    '1. **一句话结论与当前所处趋势阶段**（多头/震荡/弱势及量价配合情况）',
    '2. **技术面关键位**：支撑位、阻力位与均线/MACD/RSI 共振信号',
    '3. **结合我当前持仓成本的应对策略**：加仓/持有/分批止盈/风控止损区间建议',
    '4. **核心风险提示**（需警惕的催化或基本面/流动性风险）',
    mcpAttached
      ? '（提示：当前会话已挂载 `stock-sdk` MCP 工具，如需补充资金流、板块强弱或历史K线可按需调用。）'
      : '（注意：以上分析仅供参考，不构成具体投资承诺。）'
  );

  return lines.join('\n');
}

export function buildPortfolioReviewPrompt(params: {
  watchlist: WatchlistItem[];
  quotes: Record<string, LiveQuote>;
  summary: PortfolioSummary;
  mcpAttached: boolean;
}): string {
  const { watchlist, quotes, summary, mcpAttached } = params;

  const holdingRows = watchlist
    .map((w) => {
      const key = normalizeSymbolKey(w.symbol);
      const pos = summary.positions[key];
      const q = quotes[key];
      if (!pos || (!pos.hasPosition && !pos.isCleared)) return null;
      return `| ${w.name}(${w.symbol}) | ${marketLabel(w.market)} | ${pos.hasPosition ? pos.shares : '已清仓'} | ${formatPrice(pos.avgCost)} | ${q ? formatPrice(q.price) : '--'} | ${pos.weightPct.toFixed(1)}% | ${formatMoney(pos.unrealizedPnl, pos.currency, { signed: true })} (${formatPercent(pos.unrealizedPnlPct)}) | ${formatMoney(pos.realizedPnl, pos.currency, { signed: true })} |`;
    })
    .filter(Boolean);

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
    '',
    '### 请给出专业复盘报告',
    '1. **收益归因**：哪些标的是主要利润引擎，哪些在拖累净值？已实现收益与浮盈的平衡如何？',
    '2. **仓位与集中度体检**：单一标的或单一市场（A/港/美）是否过度集中？跨币种暴露是否合理？',
    '3. **再平衡与操作清单**：按优先级列出 3 条可执行调仓或观察建议（含触发条件）。',
    mcpAttached ? '（可调用已挂载的 `stock-sdk` MCP 补充大盘与板块背景。）' : '',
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
}): string {
  const { indices, watchlist, quotes, summary, mcpAttached } = params;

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
    '',
    '请用 3 分钟可读完的篇幅总结：',
    '1. **跨市场情绪温度计**（A 股 / 港股 / 美股风险偏好对比）',
    '2. **我的自选异动点评**（领涨/领跌标的的可能驱动与观察点）',
    '3. **今日盯盘重点提醒**（值得重点留意的临界点或防守位）',
    mcpAttached ? '（欢迎通过 `stock-sdk` MCP 查询行业/概念板块涨跌幅或资金流来增强盘面解读。）' : '',
  ]
    .filter(Boolean)
    .join('\n');
}
