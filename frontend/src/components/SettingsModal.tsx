import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, Plug, RefreshCw, Upload, X } from 'lucide-react';
import pkg from '../../package.json';
import type { ACPStatus, AppSettings, DetectedEnvironment } from '../types/domain';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  detectedEnv: DetectedEnvironment | null;
  acpStatus: ACPStatus;
  onClose: () => void;
  onSaveSettings: (next: AppSettings) => Promise<void>;
  onConnectACP: (cfg: AppSettings['acp']) => Promise<void>;
  onDisconnectACP: () => Promise<void>;
  onRefreshFX: () => Promise<void>;
  onExportJSON: () => Promise<void>;
  onImportJSON: (raw: string) => Promise<void>;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  detectedEnv,
  acpStatus,
  onClose,
  onSaveSettings,
  onConnectACP,
  onDisconnectACP,
  onRefreshFX,
  onExportJSON,
  onImportJSON,
}) => {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [argsText, setArgsText] = useState('');
  const [mcpArgsText, setMcpArgsText] = useState('');
  const [saving, setSaving] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    setDraft(settings);
    setArgsText((settings.acp.args || []).join(' '));
    setMcpArgsText((settings.acp.stockMcpArgs || []).join(' '));
    setMsg('');
  }, [open, settings]);

  if (!open) return null;

  const buildNextSettings = (): AppSettings => ({
    ...draft,
    acp: {
      ...draft.acp,
      args: argsText
        .trim()
        .split(/\s+/)
        .filter(Boolean),
      stockMcpArgs: mcpArgsText
        .trim()
        .split(/\s+/)
        .filter(Boolean),
    },
  });

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveSettings(buildNextSettings());
      setMsg('设置已保存');
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const handleConnect = async () => {
    setConnecting(true);
    setMsg('');
    try {
      const next = buildNextSettings();
      await onSaveSettings(next);
      await onConnectACP(next.acp);
      setMsg('ACP Agent 连接成功！');
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '连接失败');
    } finally {
      setConnecting(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      await onImportJSON(text);
      setMsg('备份导入成功');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '导入失败');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span className="modal-title">设置</span>
          <button className="icon-action" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div className="field-grid">
            <div className="field">
              <label>主题</label>
              <select
                className="select"
                value={draft.theme}
                onChange={(e) => setDraft({ ...draft, theme: e.target.value as 'dark' | 'light' })}
              >
                <option value="dark">深色</option>
                <option value="light">浅色</option>
              </select>
            </div>
            <div className="field">
              <label>涨跌色</label>
              <select
                className="select"
                value={draft.colorScheme}
                onChange={(e) => setDraft({ ...draft, colorScheme: e.target.value as 'cn' | 'us' })}
              >
                <option value="cn">红涨绿跌</option>
                <option value="us">绿涨红跌</option>
              </select>
            </div>
            <div className="field">
              <label>刷新间隔 (秒)</label>
              <input
                type="number"
                min={3}
                max={120}
                className="input num"
                value={draft.refreshIntervalSec}
                onChange={(e) =>
                  setDraft({ ...draft, refreshIntervalSec: Math.max(3, Number(e.target.value) || 10) })
                }
              />
            </div>
            <div className="field">
              <label>汇率 USD / HKD</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  type="number"
                  step="0.001"
                  className="input num"
                  title="USD -> CNY"
                  value={draft.fxRates.USD}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      fxRates: { ...draft.fxRates, USD: Number(e.target.value) || 7.23 },
                    })
                  }
                />
                <input
                  type="number"
                  step="0.001"
                  className="input num"
                  title="HKD -> CNY"
                  value={draft.fxRates.HKD}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      fxRates: { ...draft.fxRates, HKD: Number(e.target.value) || 0.925 },
                    })
                  }
                />
                <button type="button" className="btn btn-icon" title="刷新汇率" onClick={onRefreshFX}>
                  <RefreshCw size={13} />
                </button>
              </div>
            </div>
          </div>

          <div className="section-header" style={{ marginTop: 4 }}>
            <span className="section-title">ACP</span>
            <span style={{ fontSize: 11.5, color: acpStatus.connected ? '#10b981' : 'var(--text-muted)' }}>
              {acpStatus.connected
                ? `${acpStatus.agentName}${acpStatus.mcpAttached ? ' · MCP' : ''}`
                : '未连接'}
            </span>
          </div>

          {detectedEnv && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {detectedEnv.agents.map((ag) => (
                <button
                  key={ag.id}
                  type="button"
                  className={`btn btn-sm ${draft.acp.agentPreset === ag.id ? 'btn-primary' : ''}`}
                  onClick={() => {
                    setDraft({
                      ...draft,
                      acp: {
                        ...draft.acp,
                        agentPreset: ag.id,
                        command: ag.command,
                        args: ag.args,
                        workDir: draft.acp.workDir || detectedEnv.defaultWorkDir,
                      },
                    });
                    setArgsText(ag.args.join(' '));
                  }}
                >
                  {ag.available && <CheckCircle2 size={12} />}
                  {ag.name}
                </button>
              ))}
            </div>
          )}

          <div className="field-grid">
            <div className="field">
              <label>命令</label>
              <input
                className="input num"
                placeholder="npx / opencode"
                value={draft.acp.command}
                onChange={(e) =>
                  setDraft({ ...draft, acp: { ...draft.acp, agentPreset: 'custom', command: e.target.value } })
                }
              />
            </div>
            <div className="field">
              <label>参数</label>
              <input
                className="input num"
                placeholder="-y @agentclientprotocol/codex-acp"
                value={argsText}
                onChange={(e) => setArgsText(e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label>项目目录 (CWD)</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                className="input num"
                placeholder={detectedEnv?.defaultWorkDir || 'stock-go-acp'}
                value={draft.acp.workDir}
                onChange={(e) => setDraft({ ...draft, acp: { ...draft.acp, workDir: e.target.value } })}
              />
              {detectedEnv?.defaultWorkDir && (
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ height: 35 }}
                  onClick={() =>
                    setDraft({ ...draft, acp: { ...draft.acp, workDir: detectedEnv.defaultWorkDir } })
                  }
                >
                  stock-go-acp
                </button>
              )}
            </div>
          </div>

          <div className="metric-tile" style={{ gap: 8 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12.5 }}>
              <input
                type="checkbox"
                checked={draft.acp.attachStockMcp}
                onChange={(e) =>
                  setDraft({ ...draft, acp: { ...draft.acp, attachStockMcp: e.target.checked } })
                }
              />
              <span>挂载 stock-sdk MCP</span>
            </label>

            {draft.acp.attachStockMcp && (
              <div className="field-grid">
                <div className="field">
                  <label>MCP 命令（留空自动）</label>
                  <input
                    className="input num"
                    placeholder={detectedEnv?.stockMcpCommand || 'node'}
                    value={draft.acp.stockMcpCommand}
                    onChange={(e) =>
                      setDraft({ ...draft, acp: { ...draft.acp, stockMcpCommand: e.target.value } })
                    }
                  />
                </div>
                <div className="field">
                  <label>MCP 参数（留空自动）</label>
                  <input
                    className="input num"
                    placeholder={(detectedEnv?.stockMcpArgs || ['-y', 'stock-sdk', 'mcp']).join(' ')}
                    value={mcpArgsText}
                    onChange={(e) => setMcpArgsText(e.target.value)}
                  />
                </div>
              </div>
            )}

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12 }}>
              <input
                type="checkbox"
                checked={draft.acp.autoApproveReadTools}
                onChange={(e) =>
                  setDraft({ ...draft, acp: { ...draft.acp, autoApproveReadTools: e.target.checked } })
                }
              />
              <span>自动放行只读工具</span>
            </label>
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary" disabled={connecting} onClick={handleConnect}>
              <Plug size={13} /> {connecting ? '连接中...' : acpStatus.connected ? '重连' : '连接 ACP'}
            </button>
            {acpStatus.connected && (
              <button type="button" className="btn btn-danger" onClick={onDisconnectACP}>
                断开
              </button>
            )}
            <div style={{ flex: 1 }} />
            <button type="button" className="btn btn-sm" onClick={onExportJSON}>
              <Download size={12} /> 导出
            </button>
            <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
              <Upload size={12} /> 导入
              <input type="file" accept="application/json" style={{ display: 'none' }} onChange={handleImportFile} />
            </label>
          </div>

          {msg && (
            <div style={{ fontSize: 12, color: msg.includes('失败') ? 'var(--up)' : '#10b981' }}>
              {msg}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <span className="num" style={{ marginRight: 'auto', fontSize: 11.5, color: 'var(--text-muted)' }}>
            StockGo v{pkg.version}
          </span>
          <button type="button" className="btn" onClick={onClose}>
            关闭
          </button>
          <button type="button" className="btn btn-primary" disabled={saving} onClick={handleSave}>
            {saving ? '保存中...' : '保存设置'}
          </button>
        </div>
      </div>
    </div>
  );
};
