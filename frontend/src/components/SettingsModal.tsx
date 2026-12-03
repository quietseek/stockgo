import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Cpu,
  Database,
  Download,
  Globe,
  Info,
  Loader2,
  Moon,
  Palette,
  RefreshCw,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ACP_AGENT_PRESETS,
  type AppSettings,
  type DetectedEnvironment,
  type ProviderKind,
  type ProviderProfile,
  type ProviderStatus,
} from '../types/domain';
import { backend, isMobilePlatform } from '../services/wailsBridge';
import { Select, type SelectOption } from './ui/Select';
import { SegmentedControl } from './ui/SegmentedControl';
import { DialogSheet } from './ui/DialogSheet';
import { AboutContent, type UpdateState } from './AboutDialog';

export type SettingsTab = 'appearance' | 'market' | 'provider' | 'data' | 'about';

const TABS: { key: SettingsTab; label: string; Icon: typeof Palette }[] = [
  { key: 'appearance', label: '外观通用', Icon: Palette },
  { key: 'market', label: '行情汇率', Icon: Globe },
  { key: 'provider', label: '供应商', Icon: Cpu },
  { key: 'data', label: '数据备份', Icon: Database },
  { key: 'about', label: '关于', Icon: Info },
];

const REFRESH_OPTIONS: SelectOption[] = [
  { value: '5', label: '每 5 秒', hint: '高频' },
  { value: '10', label: '每 10 秒', hint: '推荐' },
  { value: '15', label: '每 15 秒' },
  { value: '30', label: '每 30 秒', hint: '省流' },
  { value: '60', label: '每 60 秒' },
];

const CLOUD_KIND_OPTIONS: SelectOption[] = [
  { value: 'openai', label: 'OpenAI 兼容 API', hint: 'GPT / DeepSeek / Kimi / Ollama' },
  { value: 'anthropic', label: 'Anthropic API', hint: 'Claude Messages' },
  { value: 'gemini', label: 'Gemini API', hint: 'Google AI Studio' },
];

const HTTP_PRESETS: { label: string; kind: ProviderKind; baseUrl: string; model: string; vision: boolean }[] = [
  { label: 'OpenAI', kind: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', vision: true },
  { label: 'DeepSeek', kind: 'openai', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', vision: false },
  { label: 'Claude', kind: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-sonnet-4-20250514', vision: true },
  { label: 'Gemini', kind: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com', model: 'gemini-2.5-flash', vision: true },
];

function fullCommandText(p: ProviderProfile): string {
  const base = (p.command || '').trim();
  if (!base) return '';
  if (p.args && p.args.length > 0) {
    return `${base} ${p.args.join(' ')}`.trim();
  }
  return base;
}

function buildACPList(providers: ProviderProfile[], activeId: string): ProviderProfile[] {
  const existingACP = providers.filter((p) => p.kind === 'acp');
  const usedIds = new Set<string>();
  const ordered: ProviderProfile[] = [];

  for (const preset of ACP_AGENT_PRESETS) {
    const matched = existingACP.find(
      (p) =>
        !usedIds.has(p.id) &&
        (p.id === `acp-${preset.id}` ||
          p.agentPreset === preset.id ||
          (p.id === 'acp-default' && p.agentPreset === preset.id))
    );
    if (matched) {
      usedIds.add(matched.id);
      ordered.push({
        ...matched,
        command: fullCommandText(matched) || preset.command,
        args: [],
        installed: matched.installed || matched.id === activeId,
      });
    } else {
      ordered.push({
        id: `acp-${preset.id}`,
        name: preset.name,
        kind: 'acp',
        agentPreset: preset.id,
        command: preset.command,
        args: [],
        installed: false,
        attachStockMcp: true,
        enableMarketTools: true,
        supportsVision: true,
        autoApproveReadTools: true,
      });
    }
  }

  for (const p of existingACP) {
    if (!usedIds.has(p.id)) {
      ordered.push({
        ...p,
        command: fullCommandText(p),
        args: [],
      });
    }
  }

  return ordered;
}

export interface SettingsViewProps {
  settings: AppSettings;
  detectedEnv: DetectedEnvironment | null;
  providerStatus: ProviderStatus;
  initialTab?: SettingsTab;
  updateState: UpdateState;
  hasUpdate?: boolean;
  onCheckUpdate: () => void;
  onSaveSettings: (next: AppSettings) => Promise<void>;
  onSelectProvider: (profile: ProviderProfile) => Promise<void>;
  onRefreshFX: () => Promise<void>;
  onExportJSON: () => Promise<void>;
  onImportJSON: (raw: string) => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  providerStatus,
  initialTab = 'appearance',
  updateState,
  hasUpdate = false,
  onCheckUpdate,
  onSaveSettings,
  onSelectProvider,
  onRefreshFX,
  onExportJSON,
  onImportJSON,
}) => {
  const mobile = isMobilePlatform();
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [expandedCardId, setExpandedCardId] = useState<string | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [fxBusy, setFxBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; isError?: boolean } | null>(null);

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestDraftRef = useRef<AppSettings>(settings);
  const lastSavedJsonRef = useRef<string>(JSON.stringify(settings));

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    const incomingJson = JSON.stringify(settings);
    if (incomingJson !== lastSavedJsonRef.current) {
      setDraft(settings);
      latestDraftRef.current = settings;
      lastSavedJsonRef.current = incomingJson;
    }
  }, [settings]);

  const flushSave = useCallback(
    async (next: AppSettings) => {
      const serialized = JSON.stringify(next);
      if (serialized === lastSavedJsonRef.current) return;
      lastSavedJsonRef.current = serialized;
      try {
        await onSaveSettings(next);
      } catch (err) {
        setNotice({ text: err instanceof Error ? err.message : '保存设置失败', isError: true });
      }
    },
    [onSaveSettings]
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        void flushSave(latestDraftRef.current);
      }
    };
  }, [flushSave]);

  const commit = useCallback(
    (updater: (prev: AppSettings) => AppSettings, immediate = false) => {
      setDraft((prev) => {
        const next = updater(prev);
        latestDraftRef.current = next;
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        if (immediate) {
          void flushSave(next);
        } else {
          saveTimerRef.current = setTimeout(() => {
            saveTimerRef.current = null;
            void flushSave(latestDraftRef.current);
          }, 360);
        }
        return next;
      });
    },
    [flushSave]
  );

  const acpAgents = useMemo(
    () => buildACPList(draft.providers, draft.activeProviderId),
    [draft.providers, draft.activeProviderId]
  );

  const cloudProviders = useMemo(
    () => draft.providers.filter((p) => p.kind !== 'acp'),
    [draft.providers]
  );

  // Upsert an ACP card into draft.providers when modified or installed
  const upsertACPProfile = useCallback(
    (profile: ProviderProfile, patch: Partial<ProviderProfile>, extra?: Partial<AppSettings>, immediate = false) => {
      commit(
        (prev) => {
          const exists = prev.providers.some((p) => p.id === profile.id);
          const merged: ProviderProfile = {
            ...profile,
            ...patch,
            kind: 'acp',
            args: [],
            attachStockMcp: true,
            enableMarketTools: true,
            supportsVision: true,
            autoApproveReadTools: true,
          };
          const providers = exists
            ? prev.providers.map((p) => (p.id === profile.id ? merged : p))
            : [...prev.providers, merged];
          return { ...prev, ...extra, providers };
        },
        immediate
      );
    },
    [commit]
  );

  // MarkGo-style 1-click install / use / reconnect for ACP Agent
  const handleConnectACP = async (agent: ProviderProfile) => {
    if (!agent.command?.trim()) {
      setNotice({ text: '请先展开并填写启动命令', isError: true });
      setExpandedCardId(agent.id);
      return;
    }
    const prevActive = latestDraftRef.current.activeProviderId;
    const wasInstalled = Boolean(agent.installed);
    setConnectingId(agent.id);
    setNotice(null);

    const targetProfile: ProviderProfile = {
      ...agent,
      args: [],
      attachStockMcp: true,
      enableMarketTools: true,
      supportsVision: true,
      autoApproveReadTools: true,
    };

    try {
      await onSelectProvider(targetProfile);
      upsertACPProfile(targetProfile, { installed: true }, { activeProviderId: targetProfile.id }, true);
      setNotice({ text: `已连接 ${targetProfile.name}` });
    } catch (err) {
      if (!wasInstalled) {
        commit((prev) => ({ ...prev, activeProviderId: prevActive }), true);
      }
      setNotice({ text: err instanceof Error ? err.message : '连接失败', isError: true });
    } finally {
      setConnectingId(null);
    }
  };

  const handleUninstallACP = async (agent: ProviderProfile) => {
    const isPreset = ACP_AGENT_PRESETS.some((p) => p.id === agent.agentPreset || `acp-${p.id}` === agent.id);
    if (agent.id === draft.activeProviderId) {
      await backend.disconnectProvider().catch(() => {});
    }
    commit(
      (prev) => {
        const providers = isPreset
          ? prev.providers.map((p) => (p.id === agent.id ? { ...p, installed: false } : p))
          : prev.providers.filter((p) => p.id !== agent.id);
        const nextActive =
          prev.activeProviderId === agent.id
            ? providers.find((p) => (p.kind === 'acp' ? p.installed : true))?.id || ''
            : prev.activeProviderId;
        return { ...prev, providers, activeProviderId: nextActive };
      },
      true
    );
    setExpandedCardId(null);
    setNotice({ text: isPreset ? `已卸载 ${agent.name}` : `已删除 ${agent.name}` });
  };

  const handleAddCustomACP = () => {
    const id = `acp-custom-${Date.now().toString(36)}`;
    const nextProfile: ProviderProfile = {
      id,
      name: '自定义 Agent',
      kind: 'acp',
      agentPreset: 'custom',
      command: '',
      args: [],
      installed: false,
      attachStockMcp: true,
      enableMarketTools: true,
      supportsVision: true,
      autoApproveReadTools: true,
    };
    commit((prev) => ({ ...prev, providers: [...prev.providers, nextProfile] }), true);
    setExpandedCardId(id);
  };

  // Cloud HTTP Provider helpers
  const updateCloudProfile = (id: string, patch: Partial<ProviderProfile>, immediate = false) => {
    commit(
      (prev) => ({
        ...prev,
        providers: prev.providers.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      }),
      immediate
    );
  };

  const addHTTPPreset = (preset: (typeof HTTP_PRESETS)[number]) => {
    const id = `${preset.kind}-${Date.now().toString(36)}`;
    const nextProfile: ProviderProfile = {
      id,
      name: preset.label,
      kind: preset.kind,
      baseUrl: preset.baseUrl,
      apiKey: '',
      model: preset.model,
      supportsVision: preset.vision,
      enableMarketTools: true,
    };
    commit(
      (prev) => ({
        ...prev,
        providers: [...prev.providers, nextProfile],
        activeProviderId: prev.activeProviderId || id,
      }),
      true
    );
    setExpandedCardId(id);
    setNotice({ text: `已添加 ${preset.label}，请填写 API Key` });
  };

  const deleteCloudProfile = (id: string) => {
    commit(
      (prev) => {
        const remaining = prev.providers.filter((p) => p.id !== id);
        const nextActive =
          prev.activeProviderId === id
            ? remaining.find((p) => (p.kind === 'acp' ? p.installed : true))?.id || ''
            : prev.activeProviderId;
        const nextVision = prev.visionProviderId === id ? '' : prev.visionProviderId;
        return { ...prev, providers: remaining, activeProviderId: nextActive, visionProviderId: nextVision };
      },
      true
    );
    if (expandedCardId === id) setExpandedCardId(null);
  };

  const handleActivateCloud = async (profile: ProviderProfile) => {
    setConnectingId(profile.id);
    setNotice(null);
    try {
      await flushSave(latestDraftRef.current);
      commit((prev) => ({ ...prev, activeProviderId: profile.id }), true);
      await onSelectProvider(profile);
      setNotice({ text: `已切换至「${profile.name}」` });
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : '切换失败', isError: true });
    } finally {
      setConnectingId(null);
    }
  };

  const handleTestCloud = async (profile: ProviderProfile) => {
    setTestingId(profile.id);
    setNotice(null);
    try {
      await flushSave(latestDraftRef.current);
      const msg = await backend.testProvider(profile);
      setNotice({ text: msg });
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : '连接测试失败', isError: true });
    } finally {
      setTestingId(null);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      await onImportJSON(text);
      setNotice({ text: '备份已恢复（本机已保存的 API Key 已自动保留）' });
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : '导入失败', isError: true });
    } finally {
      e.target.value = '';
    }
  };

  const visionOptions: SelectOption[] = useMemo(() => {
    const opts: SelectOption[] = [{ value: '', label: '跟随当前对话 Provider' }];
    const installedACP = mobile ? [] : acpAgents.filter((a) => a.installed);
    for (const p of [...installedACP, ...cloudProviders]) {
      opts.push({
        value: p.id,
        label: p.name,
        hint: p.supportsVision ? '支持视觉' : p.kind.toUpperCase(),
      });
    }
    return opts;
  }, [acpAgents, cloudProviders, mobile]);

  const autoCheckEnabled = draft.autoCheckUpdate !== false;

  const renderACPBadge = (agent: ProviderProfile) => {
    if (connectingId === agent.id) {
      return <span className="mg-int-badge is-busy">{agent.installed ? '连接中' : '安装中'}</span>;
    }
    if (agent.id === draft.activeProviderId) {
      if (providerStatus.connected && providerStatus.providerId === agent.id) {
        return <span className="mg-int-badge is-ok">已连接</span>;
      }
      if (providerStatus.lastError && providerStatus.providerId === agent.id && agent.installed) {
        return <span className="mg-int-badge is-err">连接失败</span>;
      }
      if (agent.installed) {
        return <span className="mg-int-badge">当前使用</span>;
      }
    }
    return agent.installed ? <span className="mg-int-badge">已安装</span> : null;
  };

  return (
    <div className="mg-settings-shell">
      <nav className="mg-settings-nav" aria-label="设置分组">
        {TABS.map(({ key, label, Icon }) => (
          <button
            key={key}
            type="button"
            className={`mg-settings-nav-btn ${tab === key ? 'is-active' : ''}`}
            onClick={() => {
              setTab(key);
              setNotice(null);
            }}
          >
            <Icon size={14} />
            <span>{label}</span>
            {key === 'about' && hasUpdate && <span className="mg-update-dot" />}
          </button>
        ))}
      </nav>

      <div className="mg-settings-content">
        {tab === 'appearance' && (
          <div className="mg-settings-section">
            <div>
              <div className="mg-settings-title">外观通用</div>
              <div className="mg-settings-desc">所有更改即时保存生效，无需手动点击保存。</div>
            </div>

            <div className="mg-setting-row">
              <div className="mg-setting-label">
                <strong>界面主题</strong>
                <span>MarkGo 静谧灰阶主题，减轻长时间盯盘疲劳</span>
              </div>
              <SegmentedControl
                value={draft.theme}
                options={[
                  { value: 'dark', label: '深色', icon: <Moon size={12} /> },
                  { value: 'light', label: '浅色', icon: <Sun size={12} /> },
                ]}
                onChange={(theme) => commit((p) => ({ ...p, theme }), true)}
              />
            </div>

            <div className="mg-setting-row">
              <div className="mg-setting-label">
                <strong>涨跌配色习惯</strong>
                <span>仅涨跌幅与盈亏使用红绿语义色</span>
              </div>
              <SegmentedControl
                value={draft.colorScheme}
                options={[
                  { value: 'cn', label: '红涨绿跌' },
                  { value: 'us', label: '绿涨红跌' },
                ]}
                onChange={(colorScheme) => commit((p) => ({ ...p, colorScheme }), true)}
              />
            </div>

            <div className="mg-setting-row">
              <div className="mg-setting-label">
                <strong>隐藏敏感金额（隐私模式）</strong>
                <span>将市值、持仓股数与盈亏金额替换为 ****</span>
              </div>
              <SegmentedControl
                value={draft.hideAmounts ? 'hide' : 'show'}
                options={[
                  { value: 'show', label: '显示' },
                  { value: 'hide', label: '隐藏' },
                ]}
                onChange={(v) => commit((p) => ({ ...p, hideAmounts: v === 'hide' }), true)}
              />
            </div>

            {!mobile && (
              <>
                <div className="mg-setting-row">
                  <div className="mg-setting-label">
                    <strong>自动检查更新</strong>
                    <span>启动后及每 6 小时在后台检查新版本，有更新时在左下角提示</span>
                  </div>
                  <SegmentedControl
                    value={autoCheckEnabled ? 'on' : 'off'}
                    options={[
                      { value: 'on', label: '开启' },
                      { value: 'off', label: '关闭' },
                    ]}
                    onChange={(v) => commit((p) => ({ ...p, autoCheckUpdate: v === 'on' }), true)}
                  />
                </div>

                <div className="mg-setting-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
                  <div className="mg-setting-label">
                    <strong>自定义更新清单地址（可选）</strong>
                    <span>默认检查 GitHub Releases；私有仓库可填写自建 latest.json 地址</span>
                  </div>
                  <input
                    className="input mono"
                    value={draft.updateManifestUrl || ''}
                    placeholder="https://quietseek.github.io/stockgo/latest.json"
                    onChange={(e) => commit((p) => ({ ...p, updateManifestUrl: e.target.value.trim() }))}
                  />
                </div>
              </>
            )}
          </div>
        )}

        {tab === 'market' && (
          <div className="mg-settings-section">
            <div>
              <div className="mg-settings-title">行情汇率</div>
              <div className="mg-settings-desc">跨市场市值按设定汇率折算为人民币（CNY）统一展示。</div>
            </div>

            <div className="mg-setting-row">
              <div className="mg-setting-label">
                <strong>行情自动刷新频率</strong>
                <span>交易时段建议 5–15 秒</span>
              </div>
              <div style={{ width: 170 }}>
                <Select
                  value={String(draft.refreshIntervalSec || 10)}
                  options={REFRESH_OPTIONS}
                  onChange={(v) => commit((p) => ({ ...p, refreshIntervalSec: Number(v) || 10 }), true)}
                />
              </div>
            </div>

            <div className="mg-setting-row">
              <div className="mg-setting-label">
                <strong>美元兑人民币 (USD → CNY)</strong>
                <span>美股折算基准汇率</span>
              </div>
              <input
                className="input num"
                style={{ width: 120, textAlign: 'right' }}
                type="number"
                step="0.0001"
                value={draft.fxRates.USD}
                onChange={(e) =>
                  commit((p) => ({
                    ...p,
                    fxRates: { ...p.fxRates, USD: Number(e.target.value) || 7.23 },
                  }))
                }
              />
            </div>

            <div className="mg-setting-row">
              <div className="mg-setting-label">
                <strong>港币兑人民币 (HKD → CNY)</strong>
                <span>港股折算基准汇率</span>
              </div>
              <input
                className="input num"
                style={{ width: 120, textAlign: 'right' }}
                type="number"
                step="0.0001"
                value={draft.fxRates.HKD}
                onChange={(e) =>
                  commit((p) => ({
                    ...p,
                    fxRates: { ...p.fxRates, HKD: Number(e.target.value) || 0.925 },
                  }))
                }
              />
            </div>

            <div className="mg-setting-row">
              <div className="mg-setting-label">
                <strong>在线同步最新汇率</strong>
                <span>
                  {draft.fxRates.updatedAt
                    ? `上次更新：${draft.fxRates.updatedAt.slice(0, 16).replace('T', ' ')}`
                    : '尚未同步'}
                </span>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                disabled={fxBusy}
                onClick={async () => {
                  setFxBusy(true);
                  try {
                    await onRefreshFX();
                    setNotice({ text: '实时汇率已更新' });
                  } finally {
                    setFxBusy(false);
                  }
                }}
              >
                <RefreshCw size={12} className={fxBusy ? 'spin' : ''} /> 立即同步
              </button>
            </div>
          </div>
        )}

        {tab === 'provider' && (
          <div className="mg-settings-section">
            {/* Section 1: MarkGo-style Local ACP Agent Cards (Desktop Only) */}
            {!mobile && (
              <>
                <div>
                  <div className="mg-settings-title">本地 ACP Agent</div>
                  <div className="mg-settings-desc">
                    一键连接本机编码 Agent，零配置自动挂载 stock-sdk 实时行情工具。
                  </div>
                </div>

                <div className="mg-int-list">
                  {acpAgents.map((agent) => {
                    const preset = ACP_AGENT_PRESETS.find(
                      (p) => p.id === agent.agentPreset || `acp-${p.id}` === agent.id
                    );
                    const expanded = expandedCardId === agent.id;
                    const isActive = agent.id === draft.activeProviderId && agent.installed;
                    const isBusy = connectingId === agent.id;

                    return (
                      <div key={agent.id} className={`mg-int-card ${expanded ? 'is-open' : ''}`}>
                        <div className="mg-int-row">
                          <span className="mg-int-avatar">
                            {(agent.name.trim()[0] || '?').toUpperCase()}
                          </span>
                          <div className="mg-int-main">
                            <div className="mg-int-name">
                              <span>{agent.name}</span>
                              {renderACPBadge(agent)}
                            </div>
                            <div className="mg-int-desc">
                              {preset ? preset.description : agent.command || '尚未填写启动命令'}
                            </div>
                          </div>

                          {!agent.installed ? (
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={Boolean(connectingId) || !agent.command?.trim()}
                              onClick={() => void handleConnectACP(agent)}
                            >
                              {isBusy ? '安装中…' : '安装'}
                            </button>
                          ) : isActive ? (
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              disabled={Boolean(connectingId)}
                              onClick={() => void handleConnectACP(agent)}
                            >
                              {isBusy ? '连接中…' : '重新连接'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={Boolean(connectingId)}
                              onClick={() => void handleConnectACP(agent)}
                            >
                              {isBusy ? '连接中…' : '使用'}
                            </button>
                          )}

                          <button
                            type="button"
                            className={`mg-icon-btn mg-int-more ${expanded ? 'is-open' : ''}`}
                            title="展开启动命令配置"
                            onClick={() => setExpandedCardId(expanded ? null : agent.id)}
                          >
                            <ChevronDown size={14} />
                          </button>
                        </div>

                        {expanded && (
                          <div className="mg-int-detail">
                            {!preset && (
                              <input
                                className="input"
                                value={agent.name}
                                placeholder="Agent 名称"
                                onChange={(e) => upsertACPProfile(agent, { name: e.target.value })}
                              />
                            )}
                            <textarea
                              className="input mono"
                              rows={2}
                              value={agent.command || ''}
                              placeholder="ACP 模式的启动命令，如 npx -y @agentclientprotocol/codex-acp"
                              onChange={(e) => upsertACPProfile(agent, { command: e.target.value })}
                            />
                            <div className="mg-int-detail-foot">
                              {preset && (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-ghost"
                                  disabled={(agent.command || '') === preset.command}
                                  onClick={() => upsertACPProfile(agent, { command: preset.command }, undefined, true)}
                                >
                                  恢复默认命令
                                </button>
                              )}
                              {(agent.installed || !preset) && (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-ghost"
                                  onClick={() => void handleUninstallACP(agent)}
                                >
                                  {preset ? '卸载' : '删除'}
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  <button type="button" className="mg-int-add" onClick={handleAddCustomACP}>
                    ＋ 添加自定义 Agent
                  </button>
                </div>

                <p className="mg-int-note">
                  需先在终端完成对应 Agent 的登录；预置 Agent 通过 npx 启动，首次会自动下载。
                </p>
              </>
            )}

            {/* Section 2: Cloud API Providers (Desktop + Mobile) */}
            <div style={{ marginTop: mobile ? 0 : 8 }}>
              <div className="mg-settings-title">云端 API Provider</div>
              <div className="mg-settings-desc">
                支持 OpenAI 兼容 / Anthropic / Gemini（桌面与 iOS / Android 通用，API Key 经系统钥匙串加密）。
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {HTTP_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  className="btn btn-sm"
                  onClick={() => addHTTPPreset(preset)}
                >
                  ＋ {preset.label}
                </button>
              ))}
            </div>

            {cloudProviders.length > 0 && (
              <div className="mg-int-list">
                {cloudProviders.map((p) => {
                  const expanded = expandedCardId === p.id;
                  const isActive = p.id === draft.activeProviderId;
                  const isTesting = testingId === p.id;

                  return (
                    <div key={p.id} className={`mg-int-card ${expanded ? 'is-open' : ''}`}>
                      <div className="mg-int-row">
                        <span className="mg-int-avatar">
                          {(p.name.trim()[0] || '?').toUpperCase()}
                        </span>
                        <div className="mg-int-main">
                          <div className="mg-int-name">
                            <span>{p.name}</span>
                            <span className="mg-int-badge">{p.kind.toUpperCase()}</span>
                            {isActive && <span className="mg-int-badge is-ok">当前使用</span>}
                          </div>
                          <div className="mg-int-desc num">
                            {p.model || '未填写模型'}
                            {p.apiKey ? ' · 已配置 Key' : ' · 需填写 API Key'}
                          </div>
                        </div>

                        {!isActive && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={Boolean(connectingId)}
                            onClick={() => void handleActivateCloud(p)}
                          >
                            {connectingId === p.id ? '切换中…' : '使用'}
                          </button>
                        )}
                        <button
                          type="button"
                          className={`mg-icon-btn mg-int-more ${expanded ? 'is-open' : ''}`}
                          title="展开 API 配置"
                          onClick={() => setExpandedCardId(expanded ? null : p.id)}
                        >
                          <ChevronDown size={14} />
                        </button>
                      </div>

                      {expanded && (
                        <div className="mg-int-detail">
                          <div className="form-grid">
                            <label className="form-field">
                              <span>名称</span>
                              <input
                                className="input"
                                value={p.name}
                                onChange={(e) => updateCloudProfile(p.id, { name: e.target.value })}
                              />
                            </label>
                            <label className="form-field">
                              <span>协议类型</span>
                              <Select
                                value={p.kind}
                                options={CLOUD_KIND_OPTIONS}
                                onChange={(v) => updateCloudProfile(p.id, { kind: v as ProviderKind }, true)}
                              />
                            </label>
                          </div>

                          <label className="form-field">
                            <span>接口地址 (Base URL)</span>
                            <input
                              className="input mono"
                              value={p.baseUrl || ''}
                              placeholder="https://api.openai.com/v1"
                              onChange={(e) => updateCloudProfile(p.id, { baseUrl: e.target.value.trim() })}
                            />
                          </label>

                          <div className="form-grid">
                            <label className="form-field">
                              <span>API Key（本机加密存储）</span>
                              <input
                                className="input mono"
                                type="password"
                                value={p.apiKey || ''}
                                placeholder="sk-..."
                                onChange={(e) => updateCloudProfile(p.id, { apiKey: e.target.value.trim() })}
                              />
                            </label>
                            <label className="form-field">
                              <span>模型 (Model)</span>
                              <input
                                className="input mono"
                                value={p.model || ''}
                                placeholder="gpt-4o-mini / deepseek-chat"
                                onChange={(e) => updateCloudProfile(p.id, { model: e.target.value.trim() })}
                              />
                            </label>
                          </div>

                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center' }}>
                            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                              <input
                                type="checkbox"
                                checked={Boolean(p.enableMarketTools)}
                                onChange={(e) =>
                                  updateCloudProfile(p.id, { enableMarketTools: e.target.checked }, true)
                                }
                              />
                              <span>启用内置行情查询工具</span>
                            </label>
                            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                              <input
                                type="checkbox"
                                checked={Boolean(p.supportsVision)}
                                onChange={(e) =>
                                  updateCloudProfile(p.id, { supportsVision: e.target.checked }, true)
                                }
                              />
                              <span>支持截图视觉识别</span>
                            </label>
                          </div>

                          <div className="mg-int-detail-foot">
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={isTesting}
                              onClick={() => void handleTestCloud(p)}
                            >
                              {isTesting ? <Loader2 size={12} className="spin" /> : null} 测试连接
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              onClick={() => deleteCloudProfile(p.id)}
                            >
                              <Trash2 size={12} /> 删除
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Vision Provider Override */}
            <div className="mg-setting-row" style={{ marginTop: 4 }}>
              <div className="mg-setting-label">
                <strong>识图导入专用 Provider</strong>
                <span>当前默认模型不支持视觉（如纯文本模型）时，可单独指定视觉 Provider</span>
              </div>
              <div style={{ width: 210 }}>
                <Select
                  value={draft.visionProviderId || ''}
                  options={visionOptions}
                  onChange={(visionProviderId) => commit((p) => ({ ...p, visionProviderId }), true)}
                />
              </div>
            </div>
          </div>
        )}

        {tab === 'data' && (
          <div className="mg-settings-section">
            <div>
              <div className="mg-settings-title">数据备份</div>
              <div className="mg-settings-desc">
                导出的 JSON 备份会自动脱敏清除所有 API Key，可安全跨设备迁移或云盘备份。
              </div>
            </div>

            <div className="mg-setting-row">
              <div className="mg-setting-label">
                <strong>导出脱敏 JSON 备份</strong>
                <span>包含自选列表、全部交易流水、AI 洞察记录与非敏感设置</span>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => void onExportJSON()}>
                <Download size={13} /> 导出备份
              </button>
            </div>

            <div className="mg-setting-row">
              <div className="mg-setting-label">
                <strong>从 JSON 备份恢复</strong>
                <span>自动保留本机已加密保存的 Provider API Key</span>
              </div>
              <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
                <Upload size={13} /> 选择文件
                <input
                  type="file"
                  accept="application/json,.json"
                  style={{ display: 'none' }}
                  onChange={(e) => void handleImportFile(e)}
                />
              </label>
            </div>
          </div>
        )}

        {tab === 'about' && (
          <div className="mg-settings-section" style={{ margin: 'auto 0' }}>
            <AboutContent
              active={tab === 'about'}
              update={updateState}
              customManifestUrl={draft.updateManifestUrl || ''}
              onCheck={onCheckUpdate}
            />
          </div>
        )}

        {notice && (
          <div
            style={{
              padding: '8px 11px',
              borderRadius: 7,
              fontSize: 12,
              background: notice.isError ? 'var(--up-soft)' : 'var(--surface-muted)',
              color: notice.isError ? 'var(--up)' : 'var(--text-primary)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            {notice.text}
          </div>
        )}
      </div>
    </div>
  );
};

interface SettingsModalProps extends SettingsViewProps {
  open: boolean;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ open, onClose, ...viewProps }) => (
  <DialogSheet open={open} title="设置" onClose={onClose} className="mg-settings-modal">
    <SettingsView {...viewProps} />
  </DialogSheet>
);
