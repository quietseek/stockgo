import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type {
  Currency,
  LiveQuote,
  Transaction,
  TransactionType,
  WatchlistItem,
} from '../types/domain';
import { currencySymbol, formatMoney, normalizeSymbolKey } from '../utils/format';

interface TransactionModalProps {
  open: boolean;
  watchlist: WatchlistItem[];
  quotes: Record<string, LiveQuote>;
  defaultItem?: WatchlistItem | null;
  editingTx?: Transaction | null;
  onClose: () => void;
  onSave: (tx: Transaction, isEdit: boolean) => void;
}

function nowLocalInput(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const TransactionModal: React.FC<TransactionModalProps> = ({
  open,
  watchlist,
  quotes,
  defaultItem,
  editingTx,
  onClose,
  onSave,
}) => {
  const [symbol, setSymbol] = useState('');
  const [txType, setTxType] = useState<TransactionType>('buy');
  const [shares, setShares] = useState('100');
  const [price, setPrice] = useState('');
  const [amount, setAmount] = useState('');
  const [fee, setFee] = useState('0');
  const [executedAt, setExecutedAt] = useState(nowLocalInput());
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!open) return;

    if (editingTx) {
      setSymbol(editingTx.symbol);
      setTxType(editingTx.type);
      setShares(String(editingTx.shares || 0));
      setPrice(String(editingTx.price || 0));
      setAmount(String(editingTx.amount || 0));
      setFee(String(editingTx.fee || 0));
      setExecutedAt(editingTx.executedAt || nowLocalInput());
      setNote(editingTx.note || '');
      return;
    }

    const target = defaultItem || watchlist[0];
    if (target) {
      setSymbol(target.symbol);
      const q = quotes[normalizeSymbolKey(target.symbol)];
      setPrice(q && q.price > 0 ? String(q.price) : '');
    }
    setTxType('buy');
    setShares('100');
    setAmount('');
    setFee('0');
    setExecutedAt(nowLocalInput());
    setNote('');
  }, [open, defaultItem, editingTx, watchlist, quotes]);

  if (!open) return null;

  const selectedItem = watchlist.find(
    (w) => normalizeSymbolKey(w.symbol) === normalizeSymbolKey(symbol)
  );
  const currency: Currency = selectedItem?.currency || editingTx?.currency || 'CNY';

  const parsedShares = Number(shares) || 0;
  const parsedPrice = Number(price) || 0;
  const parsedAmount = Number(amount) || 0;
  const parsedFee = Math.max(0, Number(fee) || 0);

  const estimatedTotal =
    txType === 'buy'
      ? parsedShares * parsedPrice + parsedFee
      : txType === 'sell'
      ? Math.max(0, parsedShares * parsedPrice - parsedFee)
      : txType === 'dividend'
      ? parsedAmount - parsedFee
      : parsedFee || parsedAmount;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem && !editingTx) return;

    const tx: Transaction = {
      id: editingTx?.id || '',
      symbol: selectedItem?.symbol || editingTx!.symbol,
      name: selectedItem?.name || editingTx!.name,
      market: selectedItem?.market || editingTx!.market,
      type: txType,
      shares: txType === 'fee' ? 0 : parsedShares,
      price: txType === 'buy' || txType === 'sell' ? parsedPrice : 0,
      amount: txType === 'dividend' || txType === 'fee' ? parsedAmount : 0,
      fee: parsedFee,
      currency,
      executedAt,
      note: note.trim(),
    };

    onSave(tx, Boolean(editingTx));
    onClose();
  };

  return (
    <div className="modal-backdrop mg-sheet-backdrop" onClick={onClose}>
      <div className="modal-panel mg-sheet-panel" onClick={(e) => e.stopPropagation()}>
        <div className="mg-sheet-handle" aria-hidden="true" />
        <div className="modal-header">
          <span className="modal-title">{editingTx ? '编辑流水' : '记一笔'}</span>
          <button className="icon-action" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            {/* Type Switcher */}
            <div className="segmented" style={{ width: '100%', display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)' }}>
              {(
                [
                  ['buy', '买入'],
                  ['sell', '卖出'],
                  ['dividend', '分红 / 送股'],
                  ['fee', '税费调整'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  className={txType === k ? 'is-active' : ''}
                  onClick={() => setTxType(k)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="field-grid">
              <div className="field">
                <label>标的</label>
                <select
                  className="select"
                  value={symbol}
                  disabled={Boolean(editingTx)}
                  onChange={(e) => {
                    const nextSym = e.target.value;
                    setSymbol(nextSym);
                    const q = quotes[normalizeSymbolKey(nextSym)];
                    if (q && q.price > 0) setPrice(String(q.price));
                  }}
                >
                  {watchlist.map((w) => (
                    <option key={w.symbol} value={w.symbol}>
                      {w.name} ({w.symbol})
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label>成交时间</label>
                <input
                  type="datetime-local"
                  className="input num"
                  value={executedAt}
                  onChange={(e) => setExecutedAt(e.target.value)}
                  required
                />
              </div>
            </div>

            {(txType === 'buy' || txType === 'sell') && (
              <div className="field-grid">
                <div className="field">
                  <label>成交股数 / 份额</label>
                  <input
                    type="number"
                    step="any"
                    min="0.0001"
                    className="input num"
                    value={shares}
                    onChange={(e) => setShares(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label>成交均价 ({currencySymbol(currency)})</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    className="input num"
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    required
                  />
                </div>
              </div>
            )}

            {txType === 'dividend' && (
              <div className="field-grid">
                <div className="field">
                  <label>现金分红金额 ({currencySymbol(currency)})</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    className="input num"
                    placeholder="若为纯送转股请填 0"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>送转股数（可选）</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    className="input num"
                    placeholder="现金分红请填 0"
                    value={shares}
                    onChange={(e) => setShares(e.target.value)}
                  />
                </div>
              </div>
            )}

            <div className="field-grid">
              <div className="field">
                <label>{txType === 'fee' ? `扣费金额 (${currencySymbol(currency)})` : `佣金 / 印花税 (${currencySymbol(currency)})`}</label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  className="input num"
                  value={fee}
                  onChange={(e) => setFee(e.target.value)}
                />
              </div>
              <div className="field">
                <label>备注</label>
                <input
                  type="text"
                  className="input"
                  placeholder="选填"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </div>
            </div>

            <div
              className="metric-tile"
              style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
            >
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                {txType === 'buy'
                  ? '预计扣款成本（含费）'
                  : txType === 'sell'
                  ? '预计净到账（扣费后）'
                  : txType === 'dividend'
                  ? '预计净分红收入'
                  : '计入已实现费用'}
              </span>
              <span className="num" style={{ fontSize: 16, fontWeight: 700 }}>
                {formatMoney(estimatedTotal, currency)}
              </span>
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn" onClick={onClose}>
              取消
            </button>
            <button type="submit" className="btn btn-primary">
              {editingTx ? '保存修改' : '确认记账'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
