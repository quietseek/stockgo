import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Filter,
  GitCompare,
  Loader2,
  Play,
  Plus,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type { LiveQuote, WatchlistItem } from '../types/domain';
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
import { formatCompactNumber, formatPercent, formatPrice, normalizeSymbolKey, trendClass } from '../utils/format';
import { DialogSheet } from './ui/DialogSheet';
import { SegmentedControl } from './ui/SegmentedControl';
import { Select } from './ui/Select';

export type QuantToolTab = 'compare' | 'screener' | 'backtest';

interface AIQuantToolsModalProps {
  open: boolean;
  initialTab: QuantToolTab;
  watchlist: WatchlistItem[];
  quotes: Record<string, LiveQuote>;
  selectedItem: WatchlistItem | null;
  onClose: () => void;
  onRunCompareAI: (items: WatchlistItem[]) => void;
  onAddWatchlistFromScreener: (row: ScreenerResultRow) => Promise<void> | void;
  onReviewScreenerAI: (queryText: string, rows: ScreenerResultRow[]) => void;
  onReviewBacktestAI: (item: WatchlistItem, summary: BacktestSummary) => void;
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
  selectedItem,
  onClose,
  onRunCompareAI,
  onAddWatchlistFromScreener,
  onReviewScreenerAI,
  onReviewBacktestAI,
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

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    const seed = selectedItem?.symbol || watchlist[0]?.symbol || '';
    if (seed) {
      setBtSymbol((prev) => prev || seed);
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

  return (
    <DialogSheet open={open} title="AI 投研工具箱" maxWidth={620} onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <SegmentedControl
          value={tab}
          options={[
            { value: 'compare', label: '多标的 PK', icon: <GitCompare size={12} /> },
            { value: 'screener', label: '智能选股', icon: <Filter size={12} /> },
            { value: 'backtest', label: '策略回测', icon: <TrendingUp size={12} /> },
          ]}
          onChange={setTab}
        />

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
      </div>
    </DialogSheet>
  );
};
