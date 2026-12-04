import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Check,
  Filter,
  GitCompare,
  Layers,
  Loader2,
  Play,
  Plus,
  Sparkles,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import type {
  AlertRule,
  AlertRuleKind,
  LiveQuote,
  PortfolioSummary,
  WatchlistItem,
} from '../types/domain';
import {
  ALERT_KIND_LABELS,
  type TriggeredAlertEvent,
} from '../engine/alertEngine';
import {
  computePortfolioLookthrough,
  type FundHoldingsPayload,
  type PortfolioLookthroughReport,
} from '../engine/lookthrough';
import { backend } from '../services/wailsBridge';
import { fetchKlineData } from '../services/marketService';
import {
  BACKTEST_STRATEGY_LABELS,
  parseNaturalLanguageScreener,
  runKlineBacktest,
  runMarketScreener,
  type BacktestStrategyId,
  type BacktestSummary,
  type ScreenerResultRow,
  type ScreenerScope,
} from '../services/screenerBacktestService';
import {
  formatCompactNumber,
  formatMoney,
  formatPercent,
  formatPrice,
  normalizeSymbolKey,
  trendClass,
} from '../utils/format';
import { DialogSheet } from './ui/DialogSheet';
import { SegmentedControl } from './ui/SegmentedControl';
import { Select } from './ui/Select';

export type QuantToolTab = 'compare' | 'screener' | 'backtest' | 'alerts' | 'lookthrough';

interface AIQuantToolsModalProps {
  open: boolean;
  initialTab: QuantToolTab;
  watchlist: WatchlistItem[];
  quotes: Record<string, LiveQuote>;
  summary: PortfolioSummary;
  alerts: AlertRule[];
  triggeredEvents: TriggeredAlertEvent[];
  selectedItem: WatchlistItem | null;
  onClose: () => void;
  onRunCompareAI: (items: WatchlistItem[]) => void;
  onAddWatchlistFromScreener: (row: ScreenerResultRow) => Promise<void> | void;
  onReviewScreenerAI: (queryText: string, rows: ScreenerResultRow[]) => void;
  onReviewBacktestAI: (item: WatchlistItem, summary: BacktestSummary) => void;
  onSaveAlertRule: (rule: AlertRule) => Promise<void> | void;
  onDeleteAlertRule: (id: string) => Promise<void> | void;
  onExplainAnomalyAI: (event: TriggeredAlertEvent) => void;
  onReviewLookthroughAI: (report: PortfolioLookthroughReport) => void;
}

const SCREENER_PRESETS: Array<{ label: string; query: string; scope: ScreenerScope }> = [
  { label: '低估大盘蓝筹', query: 'PE<20 市值>500 涨幅>0', scope: 'cn_market' },
  { label: '放量活跃强势股', query: '涨幅>2 换手率>5 成交额活跃', scope: 'cn_market' },
  { label: '超跌低估值反弹', query: 'PE<25 涨幅<0 超跌', scope: 'cn_market' },
  { label: '自选股低 PE 排行', query: '自选 低估值 PE<30', scope: 'watchlist' },
];

export const AIQuantToolsModal: React.FC<AIQuantToolsModalProps> = ({
  open,
  initialTab,
  watchlist,
  quotes,
  summary,
  alerts,
  triggeredEvents,
  selectedItem,
  onClose,
  onRunCompareAI,
  onAddWatchlistFromScreener,
  onReviewScreenerAI,
  onReviewBacktestAI,
  onSaveAlertRule,
  onDeleteAlertRule,
  onExplainAnomalyAI,
  onReviewLookthroughAI,
}) => {
  const [tab, setTab] = useState<QuantToolTab>(initialTab);

  // Compare state
  const [compareSymbols, setCompareSymbols] = useState<string[]>([]);

  // Screener state
  const [screenerScope, setScreenerScope] = useState<ScreenerScope>('cn_market');
  const [screenerQuery, setScreenerQuery] = useState('PE<25 市值>300 涨幅>1');
  const [screenerLoading, setScreenerLoading] = useState(false);
  const [screenerError, setScreenerError] = useState('');
  const [screenerScanned, setScreenerScanned] = useState(0);
  const [screenerRows, setScreenerRows] = useState<ScreenerResultRow[]>([]);
  const [addedKeys, setAddedKeys] = useState<Set<string>>(new Set());

  // Backtest state
  const [btSymbol, setBtSymbol] = useState('');
  const [btStrategy, setBtStrategy] = useState<BacktestStrategyId>('ma_cross');
  const [btRsiBuy, setBtRsiBuy] = useState('30');
  const [btRsiSell, setBtRsiSell] = useState('70');
  const [btDcaInterval, setBtDcaInterval] = useState('5');
  const [btLoading, setBtLoading] = useState(false);
  const [btError, setBtError] = useState('');
  const [btResult, setBtResult] = useState<BacktestSummary | null>(null);

  // Alert creation state
  const [alertSymbol, setAlertSymbol] = useState('');
  const [alertKind, setAlertKind] = useState<AlertRuleKind>('price_below');
  const [alertThreshold, setAlertThreshold] = useState('');
  const [alertNote, setAlertNote] = useState('');

  // Look-through state
  const [ltLoading, setLtLoading] = useState(false);
  const [ltError, setLtError] = useState('');
  const [ltReport, setLtReport] = useState<PortfolioLookthroughReport | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    const seed = selectedItem?.symbol || watchlist[0]?.symbol || '';
    if (seed) {
      setBtSymbol((prev) => prev || seed);
      setAlertSymbol((prev) => prev || seed);
      setCompareSymbols((prev) => {
        if (prev.length >= 2) return prev;
        const defaults = [seed];
        for (const w of watchlist) {
          if (defaults.length >= 2) break;
          if (normalizeSymbolKey(w.symbol) !== normalizeSymbolKey(seed)) {
            defaults.push(w.symbol);
          }
        }
        return defaults;
      });
    }
  }, [open, initialTab, selectedItem?.symbol, watchlist]);

  const existingWatchKeys = useMemo(
    () => new Set(watchlist.map((w) => normalizeSymbolKey(w.symbol))),
    [watchlist]
  );

  const toggleCompareSymbol = (sym: string) => {
    setCompareSymbols((prev) => {
      if (prev.includes(sym)) return prev.filter((s) => s !== sym);
      if (prev.length >= 4) return prev;
      return [...prev, sym];
    });
  };

  const handleRunScreener = async (overrideQuery?: string, overrideScope?: ScreenerScope) => {
    const qText = (overrideQuery ?? screenerQuery).trim();
    const scope = overrideScope ?? screenerScope;
    setScreenerLoading(true);
    setScreenerError('');
    try {
      const criteria = parseNaturalLanguageScreener(qText, scope);
      criteria.scope = scope;
      const res = await runMarketScreener(criteria, watchlist, quotes);
      setScreenerScanned(res.totalScanned);
      setScreenerRows(res.results);
    } catch (err) {
      setScreenerError(err instanceof Error ? err.message : '选股扫描失败，请稍后重试');
    } finally {
      setScreenerLoading(false);
    }
  };

  const handleRunBacktest = async () => {
    const target = watchlist.find((w) => w.symbol === btSymbol) || selectedItem || watchlist[0];
    if (!target) {
      setBtError('请先添加至少一只自选标的');
      return;
    }
    setBtLoading(true);
    setBtError('');
    setBtResult(null);
    try {
      const klines = await fetchKlineData(target.symbol, target.market, 'daily', 'qfq');
      if (klines.length < 10) {
        throw new Error('历史日 K 数据不足，无法执行回测');
      }
      const res = runKlineBacktest(target.symbol, target.name, target.market, klines, {
        id: btStrategy,
        initialCapital: 100_000,
        rsiBuy: Number(btRsiBuy) || 30,
        rsiSell: Number(btRsiSell) || 70,
        dcaIntervalBars: Number(btDcaInterval) || 5,
      });
      setBtResult(res);
    } catch (err) {
      setBtError(err instanceof Error ? err.message : '回测执行失败');
    } finally {
      setBtLoading(false);
    }
  };

  const btTargetItem =
    watchlist.find((w) => w.symbol === btSymbol) || selectedItem || watchlist[0] || null;

  const handleCreateAlert = async () => {
    const isPortfolio = alertKind === 'portfolio_drawdown_pct';
    const target = watchlist.find((w) => w.symbol === alertSymbol) || selectedItem || watchlist[0];
    if (!isPortfolio && !target) return;
    const thr = alertKind === 'below_cost' ? 0 : Number(alertThreshold) || 0;
    if (alertKind !== 'below_cost' && thr <= 0) return;

    await onSaveAlertRule({
      id: '',
      symbol: isPortfolio ? '' : target!.symbol,
      name: isPortfolio ? '组合整体' : target!.name,
      kind: alertKind,
      threshold: thr,
      enabled: true,
      note: alertNote.trim(),
      createdAt: new Date().toISOString(),
    });
    setAlertThreshold('');
    setAlertNote('');
  };

  const handleRunLookthrough = async () => {
    setLtLoading(true);
    setLtError('');
    try {
      const heldFunds = watchlist.filter((w) => {
        const pos = summary.positions[normalizeSymbolKey(w.symbol)];
        if (!pos?.hasPosition) return false;
        return w.market === 'FUND' || w.assetType === 'fund' || w.assetType === 'etf';
      });

      const fundHoldingsBySymbol: Record<string, FundHoldingsPayload> = {};
      await Promise.all(
        heldFunds.map(async (f) => {
          try {
            const raw = await backend.getFundHoldingsJSON(f.symbol);
            const parsed = JSON.parse(raw) as FundHoldingsPayload;
            if (parsed && Array.isArray(parsed.holdings)) {
              fundHoldingsBySymbol[normalizeSymbolKey(f.symbol)] = parsed;
            }
          } catch {
            // Skip individual fund fetch error cleanly
          }
        })
      );

      const report = computePortfolioLookthrough({
        watchlist,
        summary,
        fundHoldingsBySymbol,
      });
      setLtReport(report);
    } catch (err) {
      setLtError(err instanceof Error ? err.message : '底层穿透分析失败');
    } finally {
      setLtLoading(false);
    }
  };

  return (
    <DialogSheet open={open} title="AI 投研工具箱" maxWidth={660} onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ overflowX: 'auto' }}>
          <SegmentedControl
            value={tab}
            options={[
              { value: 'compare', label: '标的 PK', icon: <GitCompare size={12} /> },
              { value: 'screener', label: '选股', icon: <Filter size={12} /> },
              { value: 'backtest', label: '回测', icon: <TrendingUp size={12} /> },
              {
                value: 'alerts',
                label: triggeredEvents.length > 0 ? `预警(${triggeredEvents.length})` : '预警',
                icon: <Bell size={12} />,
              },
              { value: 'lookthrough', label: '穿透', icon: <Layers size={12} /> },
            ]}
            onChange={setTab}
          />
        </div>

        {/* Tab 1: Multi-Stock Compare */}
        {tab === 'compare' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              从自选股中选择 <strong>2 ~ 4 只标的</strong> 进行横向 PK（当前已选 {compareSymbols.length}/4）
            </div>

            {watchlist.length < 2 ? (
              <div className="mg-empty-inline">自选股不足 2 只，请先添加标的后再进行对比</div>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(168px, 1fr))',
                  gap: 6,
                  maxHeight: 280,
                  overflowY: 'auto',
                }}
              >
                {watchlist.map((w) => {
                  const active = compareSymbols.includes(w.symbol);
                  const q = quotes[normalizeSymbolKey(w.symbol)];
                  return (
                    <button
                      key={w.symbol}
                      type="button"
                      className="mg-provider-card"
                      style={{
                        borderColor: active ? 'var(--accent)' : undefined,
                        background: active ? 'var(--accent-soft)' : undefined,
                        padding: '8px 10px',
                        textAlign: 'left',
                      }}
                      onClick={() => toggleCompareSymbol(w.symbol)}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {w.name}
                        </div>
                        <div className="num" style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                          {w.code}
                          {q ? ` · ${formatPercent(q.changePercent)}` : ''}
                        </div>
                      </div>
                      {active && <Check size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} />}
                    </button>
                  );
                })}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={compareSymbols.length < 2}
                onClick={() => {
                  const chosen = watchlist.filter((w) => compareSymbols.includes(w.symbol));
                  if (chosen.length >= 2) {
                    onRunCompareAI(chosen);
                    onClose();
                  }
                }}
              >
                <Sparkles size={13} /> 生成 AI 对比报告
              </button>
            </div>
          </div>
        )}

        {/* Tab 2: NL Screener */}
        {tab === 'screener' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              <div style={{ width: 136 }}>
                <Select
                  title="扫描范围"
                  value={screenerScope}
                  options={[
                    { value: 'cn_market', label: 'A 股全市场' },
                    { value: 'watchlist', label: '仅当前自选' },
                  ]}
                  onChange={(v) => setScreenerScope(v as ScreenerScope)}
                />
              </div>
              <input
                type="text"
                className="input"
                style={{ flex: 1, minWidth: 180 }}
                placeholder="例如：PE<20 市值>500 涨幅>1 换手率>3"
                value={screenerQuery}
                onChange={(e) => setScreenerQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleRunScreener();
                }}
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={screenerLoading}
                onClick={() => void handleRunScreener()}
              >
                {screenerLoading ? <Loader2 size={12} className="spin" /> : <Play size={12} />} 筛选
              </button>
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {SCREENER_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  className="mg-pill-btn"
                  style={{ fontSize: 11 }}
                  disabled={screenerLoading}
                  onClick={() => {
                    setScreenerQuery(p.query);
                    setScreenerScope(p.scope);
                    void handleRunScreener(p.query, p.scope);
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {screenerError && (
              <div style={{ fontSize: 12, color: 'var(--up)' }}>{screenerError}</div>
            )}

            {screenerRows.length > 0 && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11.5, color: 'var(--text-muted)' }}>
                  <span>
                    已扫描 {screenerScanned} 只，命中前 {screenerRows.length} 只
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      onReviewScreenerAI(screenerQuery, screenerRows);
                      onClose();
                    }}
                  >
                    <Sparkles size={12} /> 让 AI 精选点评
                  </button>
                </div>

                <div style={{ maxHeight: 250, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {screenerRows.map((r) => {
                    const key = normalizeSymbolKey(r.symbol);
                    const inWatch = existingWatchKeys.has(key) || addedKeys.has(key);
                    return (
                      <div
                        key={r.symbol}
                        className="mg-provider-card"
                        style={{ padding: '7px 10px', cursor: 'default' }}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <strong style={{ fontSize: 12.5 }}>{r.name}</strong>
                            <span className="num" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                              {r.code}
                            </span>
                          </div>
                          <div className="num" style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                            PE {r.pe != null ? r.pe.toFixed(1) : '--'} · 市值{' '}
                            {r.marketCap != null ? `${r.marketCap.toFixed(0)}亿` : '--'} · 额{' '}
                            {formatCompactNumber(r.amount)}
                          </div>
                        </div>
                        <div className="num" style={{ textAlign: 'right', marginRight: 8 }}>
                          <div style={{ fontSize: 12.5, fontWeight: 600 }}>{formatPrice(r.price)}</div>
                          <div className={trendClass(r.changePercent)} style={{ fontSize: 11 }}>
                            {formatPercent(r.changePercent)}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={inWatch}
                          onClick={async () => {
                            await onAddWatchlistFromScreener(r);
                            setAddedKeys((prev) => new Set(prev).add(key));
                          }}
                        >
                          {inWatch ? <Check size={12} /> : <Plus size={12} />}
                          {inWatch ? '已自选' : '自选'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}

        {/* Tab 3: Lightweight Local Backtest */}
        {tab === 'backtest' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="field-grid">
              <div className="field">
                <label>回测标的</label>
                <Select
                  title="选择标的"
                  value={btSymbol}
                  options={watchlist.map((w) => ({ value: w.symbol, label: w.name, hint: w.code }))}
                  onChange={setBtSymbol}
                />
              </div>
              <div className="field">
                <label>策略模板</label>
                <Select
                  title="选择策略"
                  value={btStrategy}
                  options={(Object.keys(BACKTEST_STRATEGY_LABELS) as BacktestStrategyId[]).map(
                    (id) => ({ value: id, label: BACKTEST_STRATEGY_LABELS[id] })
                  )}
                  onChange={(v) => setBtStrategy(v as BacktestStrategyId)}
                />
              </div>
            </div>

            {btStrategy === 'rsi_reversion' && (
              <div className="field-grid">
                <div className="field">
                  <label>RSI 买入阈值（超卖）</label>
                  <input
                    type="number"
                    className="input num"
                    value={btRsiBuy}
                    onChange={(e) => setBtRsiBuy(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>RSI 卖出阈值（超买）</label>
                  <input
                    type="number"
                    className="input num"
                    value={btRsiSell}
                    onChange={(e) => setBtRsiSell(e.target.value)}
                  />
                </div>
              </div>
            )}

            {btStrategy === 'dca_periodic' && (
              <div className="field">
                <label>定投间隔（交易日，5 ≈ 每周，20 ≈ 每月）</label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  className="input num"
                  value={btDcaInterval}
                  onChange={(e) => setBtDcaInterval(e.target.value)}
                />
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={btLoading || !btTargetItem}
                onClick={() => void handleRunBacktest()}
              >
                {btLoading ? <Loader2 size={12} className="spin" /> : <Play size={12} />} 运行本地回测
              </button>
            </div>

            {btError && <div style={{ fontSize: 12, color: 'var(--up)' }}>{btError}</div>}

            {btResult && (
              <div className="metric-tile" style={{ gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: 12.5 }}>
                    {btResult.name} · {btResult.strategyLabel}
                  </strong>
                  <span className="num" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    {btResult.startDate} ~ {btResult.endDate} ({btResult.barsCount} 根日K)
                  </span>
                </div>
                <div className="mg-pos-grid">
                  <div className="mg-pos-cell">
                    <span>策略收益率</span>
                    <strong className={`num ${trendClass(btResult.totalReturnPct)}`}>
                      {formatPercent(btResult.totalReturnPct)}
                    </strong>
                  </div>
                  <div className="mg-pos-cell">
                    <span>买入持有基准</span>
                    <strong className={`num ${trendClass(btResult.buyHoldReturnPct)}`}>
                      {formatPercent(btResult.buyHoldReturnPct)}
                    </strong>
                  </div>
                  <div className="mg-pos-cell">
                    <span>最大回撤</span>
                    <strong className="num">-{btResult.maxDrawdownPct.toFixed(2)}%</strong>
                  </div>
                  <div className="mg-pos-cell">
                    <span>胜率 / 交易次数</span>
                    <strong className="num">
                      {btResult.winRatePct.toFixed(0)}% / {btResult.tradeCount}次
                    </strong>
                  </div>
                </div>
                {btTargetItem && (
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        onReviewBacktestAI(btTargetItem, btResult);
                        onClose();
                      }}
                    >
                      <Sparkles size={12} /> 让 AI 深度复盘回测结果
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Tab 4: Smart Alerts & Intraday Anomaly AI Attribution */}
        {tab === 'alerts' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {triggeredEvents.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--up)' }}>
                  实时触发预警与盘中异动 ({triggeredEvents.length})
                </div>
                {triggeredEvents.slice(0, 6).map((ev) => (
                  <div
                    key={ev.id}
                    className="mg-provider-card"
                    style={{
                      padding: '8px 10px',
                      borderColor: 'var(--up)',
                      background: 'var(--up-soft)',
                      cursor: 'default',
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 12.5, fontWeight: 600 }}>{ev.headline}</div>
                      <div className="num" style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
                        {ev.detail}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => {
                        onExplainAnomalyAI(ev);
                        onClose();
                      }}
                    >
                      <Sparkles size={12} /> AI 归因
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="metric-tile" style={{ gap: 8 }}>
              <div style={{ fontSize: 12, fontWeight: 600 }}>新建预警规则</div>
              <div className="field-grid">
                <div className="field">
                  <label>预警条件</label>
                  <Select
                    title="选择条件"
                    value={alertKind}
                    options={(Object.keys(ALERT_KIND_LABELS) as AlertRuleKind[]).map((k) => ({
                      value: k,
                      label: ALERT_KIND_LABELS[k],
                    }))}
                    onChange={(v) => setAlertKind(v as AlertRuleKind)}
                  />
                </div>
                {alertKind !== 'portfolio_drawdown_pct' && (
                  <div className="field">
                    <label>监控标的</label>
                    <Select
                      title="选择标的"
                      value={alertSymbol}
                      options={watchlist.map((w) => ({
                        value: w.symbol,
                        label: w.name,
                        hint: w.code,
                      }))}
                      onChange={setAlertSymbol}
                    />
                  </div>
                )}
              </div>

              <div className="field-grid">
                {alertKind !== 'below_cost' && (
                  <div className="field">
                    <label>
                      {alertKind.endsWith('_pct') ? '阈值 (%)' : '目标价格'}
                    </label>
                    <input
                      type="number"
                      step="any"
                      className="input num"
                      placeholder={alertKind.endsWith('_pct') ? '如 5' : '如 1450'}
                      value={alertThreshold}
                      onChange={(e) => setAlertThreshold(e.target.value)}
                    />
                  </div>
                )}
                <div className="field">
                  <label>备注（可选）</label>
                  <input
                    type="text"
                    className="input"
                    placeholder="如：跌破前低减仓"
                    value={alertNote}
                    onChange={(e) => setAlertNote(e.target.value)}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => void handleCreateAlert()}
                >
                  <Plus size={12} /> 添加预警
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 5, maxHeight: 200, overflowY: 'auto' }}>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                已配置预警规则 ({alerts.length})
              </div>
              {alerts.length === 0 ? (
                <div className="mg-empty-inline">暂无预警规则，也可直接对 AI 说「给茅台设一个跌破 1450 的提醒」</div>
              ) : (
                alerts.map((r) => (
                  <div
                    key={r.id}
                    className="mg-provider-card"
                    style={{ padding: '7px 10px', cursor: 'default', opacity: r.enabled ? 1 : 0.55 }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <strong style={{ fontSize: 12.5 }}>{r.name || '组合整体'}</strong>
                        <span className="mg-tag num">
                          {ALERT_KIND_LABELS[r.kind]}
                          {r.kind !== 'below_cost' ? ` ${r.threshold}${r.kind.endsWith('_pct') ? '%' : ''}` : ''}
                        </span>
                      </div>
                      {r.note && (
                        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                          {r.note}
                        </div>
                      )}
                    </div>
                    <input
                      type="checkbox"
                      checked={r.enabled}
                      onChange={(e) => void onSaveAlertRule({ ...r, enabled: e.target.checked })}
                      title="启用/停用"
                    />
                    <button
                      type="button"
                      className="mg-icon-btn"
                      onClick={() => void onDeleteAlertRule(r.id)}
                      title="删除规则"
                    >
                      <Trash2 size={12.5} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Tab 5: Stock + ETF + Mutual Fund Underlying Look-Through */}
        {tab === 'lookthrough' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                合并直接持仓个股与公募基金/ETF 前十大重仓，暴露真实底层集中度
              </span>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={ltLoading || summary.holdingCount === 0}
                onClick={() => void handleRunLookthrough()}
              >
                {ltLoading ? <Loader2 size={12} className="spin" /> : <Layers size={12} />} 开始穿透
              </button>
            </div>

            {ltError && <div style={{ fontSize: 12, color: 'var(--up)' }}>{ltError}</div>}

            {!ltReport && !ltLoading && (
              <div className="mg-empty-inline">
                点击「开始穿透」自动拉取持仓基金重仓并与个股仓位合并去重
              </div>
            )}

            {ltReport && (
              <>
                <div className="mg-pos-grid">
                  <div className="mg-pos-cell">
                    <span>直接个股持仓</span>
                    <strong className="num">{formatMoney(ltReport.directStockValueCNY, 'CNY')}</strong>
                  </div>
                  <div className="mg-pos-cell">
                    <span>基金/ETF（已穿透 {ltReport.parsedFundCount} 只）</span>
                    <strong className="num">{formatMoney(ltReport.fundAndEtfValueCNY, 'CNY')}</strong>
                  </div>
                </div>

                {ltReport.overlappingExposures.length > 0 && (
                  <div
                    style={{
                      padding: '7px 10px',
                      borderRadius: 8,
                      background: 'var(--up-soft)',
                      border: '1px solid var(--up)',
                      fontSize: 11.5,
                      color: 'var(--up)',
                    }}
                  >
                    发现 <strong>{ltReport.overlappingExposures.length}</strong> 只隐性重复重仓标的：
                    {ltReport.overlappingExposures
                      .slice(0, 4)
                      .map((o) => `${o.name}(${o.effectiveWeightPct.toFixed(1)}%)`)
                      .join('、')}
                  </div>
                )}

                <div style={{ maxHeight: 220, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {ltReport.topExposures.map((e) => (
                    <div
                      key={e.code}
                      className="mg-provider-card"
                      style={{ padding: '7px 10px', cursor: 'default' }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <strong style={{ fontSize: 12.5 }}>{e.name}</strong>
                          <span className="num" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                            {e.code}
                          </span>
                          {e.sources.length >= 2 && (
                            <span className="mg-tag" style={{ color: 'var(--up)' }}>
                              重叠×{e.sources.length}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                          {e.sources.map((s) => s.label).join(' · ')}
                        </div>
                      </div>
                      <div className="num" style={{ textAlign: 'right' }}>
                        <div style={{ fontSize: 12.5, fontWeight: 700 }}>
                          {e.effectiveWeightPct.toFixed(1)}%
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {formatMoney(e.totalValueCNY, 'CNY')}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => {
                      onReviewLookthroughAI(ltReport);
                      onClose();
                    }}
                  >
                    <Sparkles size={12} /> 让 AI 诊断隐性集中度风险
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </DialogSheet>
  );
};
