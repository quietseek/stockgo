import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ImagePlus, Loader2, RefreshCw, Sparkles, Trash2, X } from 'lucide-react';
import type {
  AssetType,
  BatchImportPayload,
  Currency,
  ExtractedImportItem,
  Market,
  ProviderProfile,
  Transaction,
  WatchlistItem,
} from '../types/domain';
import { backend, isMobilePlatform } from '../services/wailsBridge';
import { searchSecurities } from '../services/marketService';
import { marketLabel } from '../utils/format';
import { Select } from './ui/Select';
import { SegmentedControl } from './ui/SegmentedControl';

interface ImageImportModalProps {
  open: boolean;
  providers: ProviderProfile[];
  activeProviderId: string;
  visionProviderId: string;
  customGroups: string[];
  initialFile?: File | null;
  onClose: () => void;
  onImport: (payload: BatchImportPayload) => Promise<void>;
}

interface EditableImportRow {
  uid: string;
  selected: boolean;
  matched: boolean;
  symbol: string;
  code: string;
  name: string;
  market: Market;
  assetType: AssetType;
  currency: Currency;
  txType: 'buy' | 'sell' | 'dividend' | 'fee' | 'watch';
  shares: number;
  price: number;
  amount: number;
  fee: number;
  executedAt: string;
  note: string;
}

function buildFallbackSymbol(code: string, market: Market): string {
  const clean = code.trim().replace(/^(sh|sz|bj|hk|us)/i, '');
  if (!clean) return '';
  if (market === 'HK') return `hk${clean.padStart(5, '0')}`;
  if (market === 'US') return `us${clean.toUpperCase()}`;
  if (market === 'FUND') return clean;
  if (clean.startsWith('6') || clean.startsWith('5')) return `sh${clean}`;
  if (clean.startsWith('8') || clean.startsWith('4') || clean.startsWith('92')) return `bj${clean}`;
  return `sz${clean}`;
}

async function resolveWithStockSDK(item: ExtractedImportItem): Promise<EditableImportRow> {
  const query = item.code || item.name;
  let symbol = buildFallbackSymbol(item.code, item.market);
  let code = item.code.replace(/^(sh|sz|bj|hk|us)/i, '');
  let name = item.name;
  let market: Market = item.market || 'CN';
  let assetType: AssetType = item.assetType || 'stock';
  let currency: Currency = item.currency || 'CNY';
  let matched = false;

  if (query) {
    try {
      const results = await searchSecurities(query);
      if (results.length > 0) {
        // Prefer exact market or exact code match
        const best =
          results.find((r) => code && r.code.toLowerCase() === code.toLowerCase()) ||
          results.find((r) => r.market === market) ||
          results[0];
        symbol = best.symbol;
        code = best.code;
        name = best.name || name;
        market = best.market;
        assetType = best.assetType;
        currency = best.currency;
        matched = true;
      }
    } catch {
      // Keep fallback symbol if network search temporarily fails
    }
  }

  return {
    uid: crypto.randomUUID(),
    selected: Boolean(symbol),
    matched,
    symbol,
    code,
    name: name || code || '未知标的',
    market,
    assetType,
    currency,
    txType: item.txType || (item.shares > 0 ? 'buy' : 'watch'),
    shares: Number(item.shares) || 0,
    price: Number(item.price) || 0,
    amount: Number(item.amount) || 0,
    fee: Number(item.fee) || 0,
    executedAt: item.executedAt || new Date().toISOString().slice(0, 16),
    note: item.note || '截图导入',
  };
}

export const ImageImportModal: React.FC<ImageImportModalProps> = ({
  open,
  providers,
  activeProviderId,
  visionProviderId,
  customGroups,
  initialFile,
  onClose,
  onImport,
}) => {
  const mobile = isMobilePlatform();
  const visibleProviders = useMemo(
    () => providers.filter((p) => !mobile || p.kind !== 'acp'),
    [providers, mobile]
  );
  const defaultProviderId =
    visionProviderId ||
    visibleProviders.find((p) => p.id === activeProviderId)?.id ||
    visibleProviders.find((p) => p.supportsVision)?.id ||
    visibleProviders[0]?.id ||
    '';

  const [selectedProviderId, setSelectedProviderId] = useState<string>(defaultProviderId);
  const [modeHint, setModeHint] = useState<'auto' | 'holdings' | 'transactions' | 'watchlist'>('auto');
  const [group, setGroup] = useState<string>(customGroups[0] || '默认自选');
  const [watchOnly, setWatchOnly] = useState(false);

  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [mimeType, setMimeType] = useState<string>('image/png');
  const [extracting, setExtracting] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');
  const [rows, setRows] = useState<EditableImportRow[]>([]);
  const [dragOver, setDragOver] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setSelectedProviderId(defaultProviderId);
    } else {
      setPreviewUrl('');
      setRows([]);
      setError('');
      setExtracting(false);
      setResolving(false);
      setWatchOnly(false);
    }
  }, [open, defaultProviderId]);

  const activeVisionProvider = useMemo(
    () =>
      visibleProviders.find((p) => p.id === selectedProviderId) ||
      visibleProviders[0] ||
      null,
    [visibleProviders, selectedProviderId]
  );

  const runExtraction = useCallback(
    async (dataUrl: string, mime: string, hint: string) => {
      if (!activeVisionProvider) {
        setError('请先在设置中配置支持识图的 Provider');
        return;
      }
      setExtracting(true);
      setError('');
      setRows([]);
      try {
        const res = await backend.extractPortfolioFromImage(
          activeVisionProvider,
          dataUrl,
          mime,
          hint === 'auto' ? '' : hint
        );
        if (!res.items || res.items.length === 0) {
          setError('未识别到有效标的');
          return;
        }
        setResolving(true);
        const resolved = await Promise.all(res.items.map(resolveWithStockSDK));
        setRows(resolved);
      } catch (e) {
        setError(e instanceof Error ? e.message : '识别失败');
      } finally {
        setExtracting(false);
        setResolving(false);
      }
    },
    [activeVisionProvider]
  );

  const ingestFile = useCallback(
    (file: File) => {
      if (!file.type.startsWith('image/')) {
        setError('请上传图片文件');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        const mime = file.type || 'image/png';
        setPreviewUrl(dataUrl);
        setMimeType(mime);
        runExtraction(dataUrl, mime, modeHint);
      };
      reader.readAsDataURL(file);
    },
    [modeHint, runExtraction]
  );

  // Auto-process an image pasted from anywhere on the main dashboard
  useEffect(() => {
    if (open && initialFile) {
      ingestFile(initialFile);
    }
  }, [open, initialFile, ingestFile]);

  // Global Ctrl+V clipboard screenshot paste while modal is open
  useEffect(() => {
    if (!open) return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            ingestFile(file);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [open, ingestFile]);

  if (!open) return null;

  const updateRow = (uid: string, patch: Partial<EditableImportRow>) => {
    setRows((prev) => prev.map((r) => (r.uid === uid ? { ...r, ...patch } : r)));
  };

  const selectedRows = rows.filter((r) => r.selected && r.symbol.trim() !== '');

  const handleCommit = async () => {
    if (selectedRows.length === 0) return;
    setImporting(true);
    try {
      const now = new Date().toISOString();
      const watchlist: WatchlistItem[] = [];
      const transactions: Transaction[] = [];

      for (const r of selectedRows) {
        const sym = r.symbol.trim();
        watchlist.push({
          symbol: sym,
          code: r.code || sym.replace(/^(sh|sz|bj|hk|us)/i, ''),
          name: r.name,
          market: r.market,
          assetType: r.assetType,
          currency: r.currency,
          group,
          note: '',
          order: 0,
          addedAt: now,
        });

        if (!watchOnly && r.txType !== 'watch') {
          const hasQtyOrAmt = r.shares > 0 || r.amount > 0 || r.fee > 0;
          if (hasQtyOrAmt) {
            transactions.push({
              id: '',
              symbol: sym,
              name: r.name,
              market: r.market,
              type: r.txType,
              shares: r.txType === 'fee' ? 0 : r.shares,
              price: r.txType === 'buy' || r.txType === 'sell' ? r.price : 0,
              amount: r.txType === 'dividend' || r.txType === 'fee' ? r.amount : 0,
              fee: r.fee,
              currency: r.currency,
              executedAt: r.executedAt,
              note: r.note,
            });
          }
        }
      }

      await onImport({ watchlist, transactions });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : '导入失败');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="modal-backdrop mg-sheet-backdrop" onClick={onClose}>
      <div
        className="modal-panel mg-sheet-panel"
        style={{ maxWidth: 760 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mg-sheet-handle" aria-hidden="true" />
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={15} style={{ color: 'var(--accent-text)' }} />
            <span className="modal-title">AI 识图导入</span>
          </div>
          <button type="button" className="icon-action mg-sheet-close" onClick={onClose} title="关闭">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {/* Controls bar */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <SegmentedControl
              value={modeHint}
              options={[
                { value: 'auto', label: '自动' },
                { value: 'holdings', label: '持仓' },
                { value: 'transactions', label: '交割单' },
                { value: 'watchlist', label: '自选' },
              ]}
              onChange={setModeHint}
            />

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {visibleProviders.length > 0 && (
                <div style={{ width: 158 }}>
                  <Select
                    title="选择供应商"
                    value={activeVisionProvider?.id || ''}
                    options={visibleProviders.map((p) => ({
                      value: p.id,
                      label: p.name,
                      hint: p.supportsVision ? '视觉' : p.kind.toUpperCase(),
                    }))}
                    onChange={setSelectedProviderId}
                  />
                </div>
              )}

              <div style={{ width: 122 }}>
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

              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, cursor: 'pointer', color: 'var(--text-secondary)' }}>
                <input
                  type="checkbox"
                  checked={watchOnly}
                  onChange={(e) => setWatchOnly(e.target.checked)}
                />
                仅加自选
              </label>

              {previewUrl && (
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={extracting}
                  onClick={() => runExtraction(previewUrl, mimeType, modeHint)}
                >
                  <RefreshCw size={12} className={extracting ? 'spin' : ''} /> 重试
                </button>
              )}
            </div>
          </div>

          {/* Paste / Drop / Pick Zone */}
          <div
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const f = e.dataTransfer.files?.[0];
              if (f) ingestFile(f);
            }}
            style={{
              border: `1px dashed ${dragOver ? 'var(--accent)' : 'var(--border-strong)'}`,
              borderRadius: 'var(--radius-md)',
              background: dragOver ? 'var(--accent-soft)' : 'var(--surface-input)',
              padding: previewUrl ? 10 : 24,
              display: 'flex',
              alignItems: 'center',
              justifyContent: previewUrl ? 'space-between' : 'center',
              gap: 12,
              cursor: 'pointer',
              transition: 'all 140ms ease',
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) ingestFile(f);
                e.target.value = '';
              }}
            />

            {previewUrl ? (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <img
                    src={previewUrl}
                    alt="preview"
                    style={{
                      height: 52,
                      width: 84,
                      objectFit: 'cover',
                      borderRadius: 4,
                      border: '1px solid var(--border-subtle)',
                    }}
                  />
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {extracting ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--accent-text)' }}>
                        <Loader2 size={13} className="spin" /> AI 识别中...
                      </span>
                    ) : resolving ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--accent-text)' }}>
                        <Loader2 size={13} className="spin" /> 校准代码中...
                      </span>
                    ) : (
                      <span>识别到 {rows.length} 条</span>
                    )}
                  </div>
                </div>
                <span className="btn btn-sm">换图</span>
              </>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, color: 'var(--text-secondary)', textAlign: 'center' }}>
                <ImagePlus size={22} style={{ color: 'var(--accent-text)' }} />
                <span style={{ fontSize: 12.5, fontWeight: 600 }}>
                  {mobile ? '点击选图' : '粘贴 / 拖拽 / 点击选图'}
                </span>
              </div>
            )}
          </div>

          {error && (
            <div style={{ color: 'var(--up)', fontSize: 12, wordBreak: 'break-word' }}>
              {error}
            </div>
          )}

          {/* Extracted Editable Preview Table */}
          {rows.length > 0 && (
            <div
              style={{
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-md)',
                overflowX: 'auto',
                overflowY: 'hidden',
              }}
            >
              <div style={{ minWidth: 540 }}>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '26px 1.25fr 92px 84px 78px 82px 66px 26px',
                  gap: 6,
                  padding: '7px 10px',
                  fontSize: 11,
                  color: 'var(--text-muted)',
                  background: 'var(--surface-elevated)',
                  borderBottom: '1px solid var(--border-subtle)',
                }}
              >
                <span />
                <span>标的</span>
                <span>代码</span>
                <span>方向</span>
                <span>股数</span>
                <span>成本/价</span>
                <span>费用</span>
                <span />
              </div>

              <div style={{ maxHeight: 280, overflowY: 'auto' }}>
                {rows.map((r) => (
                  <div
                    key={r.uid}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '26px 1.25fr 92px 84px 78px 82px 66px 26px',
                      gap: 6,
                      padding: '6px 10px',
                      alignItems: 'center',
                      borderBottom: '1px solid var(--border-subtle)',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={r.selected}
                      onChange={(e) => updateRow(r.uid, { selected: e.target.checked })}
                    />

                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                      <span
                        style={{
                          fontSize: 12.5,
                          fontWeight: 600,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {r.name}
                      </span>
                      <span className={`market-badge m-${r.market}`}>{marketLabel(r.market)}</span>
                      {r.matched && <Check size={11} style={{ color: '#10b981', flexShrink: 0 }} />}
                    </div>

                    <input
                      className="input num"
                      style={{ height: 26, fontSize: 11.5, padding: '0 6px' }}
                      value={r.symbol}
                      onChange={(e) => updateRow(r.uid, { symbol: e.target.value })}
                    />

                    <Select
                      title="交易类型"
                      className="mg-select-compact"
                      value={watchOnly ? 'watch' : r.txType}
                      disabled={watchOnly}
                      options={[
                        { value: 'buy', label: '买入' },
                        { value: 'sell', label: '卖出' },
                        { value: 'dividend', label: '分红' },
                        { value: 'fee', label: '税费' },
                        { value: 'watch', label: '自选' },
                      ]}
                      onChange={(v) =>
                        updateRow(r.uid, { txType: v as EditableImportRow['txType'] })
                      }
                    />

                    <input
                      type="number"
                      step="any"
                      className="input num"
                      style={{ height: 26, fontSize: 11.5, padding: '0 6px' }}
                      value={r.shares}
                      disabled={watchOnly || r.txType === 'watch' || r.txType === 'fee'}
                      onChange={(e) => updateRow(r.uid, { shares: Number(e.target.value) || 0 })}
                    />

                    <input
                      type="number"
                      step="any"
                      className="input num"
                      style={{ height: 26, fontSize: 11.5, padding: '0 6px' }}
                      value={r.txType === 'dividend' ? r.amount : r.price}
                      disabled={watchOnly || r.txType === 'watch'}
                      onChange={(e) =>
                        r.txType === 'dividend'
                          ? updateRow(r.uid, { amount: Number(e.target.value) || 0 })
                          : updateRow(r.uid, { price: Number(e.target.value) || 0 })
                      }
                    />

                    <input
                      type="number"
                      step="any"
                      className="input num"
                      style={{ height: 26, fontSize: 11.5, padding: '0 6px' }}
                      value={r.fee}
                      disabled={watchOnly || r.txType === 'watch'}
                      onChange={(e) => updateRow(r.uid, { fee: Number(e.target.value) || 0 })}
                    />

                    <button
                      type="button"
                      className="icon-action btn-danger"
                      style={{ width: 24, height: 24 }}
                      onClick={() => setRows((prev) => prev.filter((x) => x.uid !== r.uid))}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={importing || extracting || selectedRows.length === 0}
            onClick={handleCommit}
          >
            {importing ? '导入中...' : `导入 (${selectedRows.length})`}
          </button>
        </div>
      </div>
    </div>
  );
};
