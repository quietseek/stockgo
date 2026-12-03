import React, { useEffect, useState } from 'react';
import { Check, Plus, Search, X } from 'lucide-react';
import type { WatchlistItem } from '../types/domain';
import { searchSecurities, type SearchSuggestion } from '../services/marketService';
import { marketLabel, normalizeSymbolKey } from '../utils/format';
import { Select } from './ui/Select';

interface SearchStockModalProps {
  open: boolean;
  initialKeyword?: string;
  existingSymbols: Set<string>;
  customGroups: string[];
  onClose: () => void;
  onAdd: (item: WatchlistItem, openTxAfter?: boolean) => void;
}

export const SearchStockModal: React.FC<SearchStockModalProps> = ({
  open,
  initialKeyword = '',
  existingSymbols,
  customGroups,
  onClose,
  onAdd,
}) => {
  const [keyword, setKeyword] = useState('');
  const [group, setGroup] = useState(customGroups[0] || '默认自选');
  const [results, setResults] = useState<SearchSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) {
      setKeyword('');
      setResults([]);
      setError('');
      return;
    }
    if (initialKeyword) {
      setKeyword(initialKeyword);
    }
  }, [open, initialKeyword]);

  useEffect(() => {
    if (!open) return;
    const q = keyword.trim();
    if (!q) {
      setResults([]);
      return;
    }
    const timer = setTimeout(() => {
      setLoading(true);
      setError('');
      searchSecurities(q)
        .then(setResults)
        .catch((e) => setError(e instanceof Error ? e.message : '搜索失败'))
        .finally(() => setLoading(false));
    }, 260);
    return () => clearTimeout(timer);
  }, [keyword, open]);

  if (!open) return null;

  const toItem = (s: SearchSuggestion): WatchlistItem => ({
    symbol: s.symbol,
    code: s.code,
    name: s.name,
    market: s.market,
    assetType: s.assetType,
    currency: s.currency,
    group,
    note: '',
    order: 0,
    addedAt: new Date().toISOString(),
  });

  return (
    <div className="modal-backdrop mg-sheet-backdrop" onClick={onClose}>
      <div className="modal-panel mg-sheet-panel" onClick={(e) => e.stopPropagation()}>
        <div className="mg-sheet-handle" aria-hidden="true" />
        <div className="modal-header">
          <span className="modal-title">添加自选</span>
          <button type="button" className="icon-action mg-sheet-close" onClick={onClose} title="关闭">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div style={{ display: 'flex', gap: 8 }}>
            <div style={{ position: 'relative', flex: 1 }}>
              <Search
                size={15}
                style={{
                  position: 'absolute',
                  left: 11,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-muted)',
                }}
              />
              <input
                autoFocus
                className="input"
                style={{ paddingLeft: 34 }}
                placeholder="代码 / 名称 / 拼音"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
              />
            </div>

            <div style={{ width: 122, flexShrink: 0 }}>
              <Select
                title="选择分组"
                value={group}
                options={[
                  { value: '默认自选', label: '默认自选' },
                  ...customGroups.map((g) => ({ value: g, label: g })),
                ]}
                onChange={setGroup}
              />
            </div>
          </div>

          {error && <div style={{ color: 'var(--up)', fontSize: 12 }}>{error}</div>}

          <div style={{ maxHeight: 340, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {loading ? (
              <div className="empty-state">搜索中...</div>
            ) : results.length === 0 ? (
              <div className="empty-state">
                {keyword.trim() ? '无匹配结果' : 'A股 / 港股 / 美股 / 基金'}
              </div>
            ) : (
              results.map((s) => {
                const added = existingSymbols.has(normalizeSymbolKey(s.symbol));
                return (
                  <div key={s.symbol} className="tx-item search-result-item">
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontWeight: 600, fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.name}</span>
                        <span className={`market-badge m-${s.market}`}>{marketLabel(s.market)}</span>
                        <span className="group-chip">{s.rawType}</span>
                      </div>
                      <div className="num" style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                        {s.symbol} · {s.currency}
                      </div>
                    </div>

                    <div className="search-result-actions">
                      <button
                        className="btn btn-sm"
                        disabled={added}
                        onClick={() => onAdd(toItem(s), false)}
                      >
                        {added ? (
                          <>
                            <Check size={12} /> 已在自选
                          </>
                        ) : (
                          <>
                            <Plus size={12} /> 加自选
                          </>
                        )}
                      </button>
                      <button
                        className="btn btn-sm btn-primary"
                        onClick={() => {
                          onAdd(toItem(s), true);
                          onClose();
                        }}
                      >
                        添加并记流水
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
