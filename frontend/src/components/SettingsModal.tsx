import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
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
  type BriefingSchedule,
  type DetectedEnvironment,
  type InvestorProfile,
  type InvestorStyle,
  type ProviderKind,
  type ProviderModel,
  type ProviderProfile,
  type ProviderStatus,
  type RiskTolerance,
} from '../types/domain';
import { backend, isMobilePlatform } from '../services/wailsBridge';
import { BACK_PRIORITY, useBackHandler } from '../utils/mobileBack';
import { Select, type SelectOption } from './ui/Select';
import { ModelCombobox } from './ui/ModelCombobox';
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

const BOSS_KEY_OPTIONS: SelectOption[] = [
  { value: 'Alt+Q', label: 'Alt + Q', hint: '推荐 · 单手盲按' },
  { value: 'Alt+X', label: 'Alt + X' },
  { value: 'Alt+S', label: 'Alt + S' },
  { value: 'Alt+H', label: 'Alt + H' },
  { value: 'Ctrl+Alt+H', label: 'Ctrl + Alt + H' },
  { value: 'Ctrl+Alt+Q', label: 'Ctrl + Alt + Q' },
  { value: 'off', label: '关闭全局老板键', hint: '仅保留托盘点击' },
];

const CLOUD_KIND_OPTIONS: SelectOption[] = [
  { value: 'openai', label: 'OpenAI 兼容 API', hint: 'GPT / DeepSeek / Kimi / Ollama' },
  { value: 'anthropic', label: 'Anthropic API', hint: 'Claude Messages' },
  { value: 'gemini', label: 'Gemini API', hint: 'Google AI Studio' },
];

const INVESTOR_STYLE_OPTIONS: SelectOption[] = [
  { value: '', label: '未指定（通用投研）' },
  { value: 'value', label: '价值红利', hint: '低估长持 / 股息现金流' },
  { value: 'growth', label: '成长趋势', hint: '高景气赛道 / 业绩增速' },
  { value: 'swing', label: '波段交易', hint: '量价形态 / 顺势择时' },
  { value: 'dca', label: '指数定投', hint: 'ETF / 基金分批定投' },
  { value: 'balanced', label: '核心-卫星均衡', hint: '底仓稳健 + 弹性仓位' },
];

const RISK_TOLERANCE_OPTIONS: SelectOption[] = [
  { value: '', label: '未指定' },
  { value: 'conservative', label: '保守型', hint: '严控回撤优先' },
  { value: 'moderate', label: '稳健型', hint: '收益与回撤平衡' },
  { value: 'aggressive', label: '进取型', hint: '可承受较高波动' },
];

const HTTP_PRESETS: { label: string; kind: ProviderKind; baseUrl: string; model: string; vision: boolean }[] = [
  { label: 'OpenAI', kind: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', vision: true },
  { label: 'DeepSeek', kind: 'openai', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', vision: true },
  { label: 'Claude', kind: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-sonnet-4-20250514', vision: true },
  { label: 'Gemini', kind: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com', model: 'gemini-2.5-flash', vision: true },
];

function providerModelCacheKey(p: ProviderProfile): string {
  return `${p.kind}|${(p.baseUrl || '').trim()}|${(p.apiKey || '').trim()}`;
}

function modelPlaceholderForKind(kind: ProviderKind): string {
  if (kind === 'anthropic') return 'claude-sonnet-4-20250514';
  if (kind === 'gemini') return 'gemini-2.5-flash';
  return 'gpt-4o-mini';
}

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
  mobileLayout?: boolean;
  mobileInitialSection?: SettingsTab | null;
  onMobileSectionChange?: (section: SettingsTab | null) => void;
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
  mobileLayout = false,
  mobileInitialSection = null,
  onMobileSectionChange,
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
  const useVerticalNav = mobileLayout || mobile;
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [mobileSection, setMobileSection] = useState<SettingsTab | null>(mobileInitialSection);
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [expandedCardId, setExpandedCardId] = useState<string | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [modelCache, setModelCache] = useState<
    Record<string, { key: string; models: ProviderModel[]; error?: string }>
  >({});
  const [fetchingModelsMap, setFetchingModelsMap] = useState<Record<string, boolean>>({});
  const [modelPickerSignal, setModelPickerSignal] = useState<Record<string, number>>({});
  const [fxBusy, setFxBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; isError?: boolean } | null>(null);

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestDraftRef = useRef<AppSettings>(settings);
  const lastSavedJsonRef = useRef<string>(JSON.stringify(settings));
  const modelFetchSeqRef = useRef<Record<string, number>>({});

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setMobileSection(mobileInitialSection);
    if (mobileInitialSection) {
      setTab(mobileInitialSection);
    }
  }, [mobileInitialSection]);

  useBackHandler(
    useVerticalNav && mobileSection !== null,
    () => {
      setMobileSection(null);
      setNotice(null);
      onMobileSectionChange?.(null);
    },
    BACK_PRIORITY.SUBVIEW
  );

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

  const investorProfile: InvestorProfile = draft.investorProfile ?? {
    style: '',
    riskTolerance: '',
    maxSingleWeightPct: 25,
    stopLossRule: '',
    customPrompt: '',
  };

  const updateInvestorProfile = useCallback(
    (patch: Partial<InvestorProfile>, immediate = false) => {
      commit(
        (prev) => ({
          ...prev,
          investorProfile: {
            style: prev.investorProfile?.style ?? '',
            riskTolerance: prev.investorProfile?.riskTolerance ?? '',
            maxSingleWeightPct: prev.investorProfile?.maxSingleWeightPct ?? 25,
            stopLossRule: prev.investorProfile?.stopLossRule ?? '',
            customPrompt: prev.investorProfile?.customPrompt ?? '',
            ...patch,
          },
        }),
        immediate
      );
    },
    [commit]
  );

  const briefingSchedule: BriefingSchedule = draft.briefingSchedule ?? {
    enabled: false,
    morningTime: '09:15',
    closeTime: '15:15',
  };

  const updateBriefingSchedule = useCallback(
    (patch: Partial<BriefingSchedule>, immediate = false) => {
      commit(
        (prev) => ({
          ...prev,
          briefingSchedule: {
            enabled: prev.briefingSchedule?.enabled ?? false,
            morningTime: prev.briefingSchedule?.morningTime || '09:15',
            closeTime: prev.briefingSchedule?.closeTime || '15:15',
            lastMorningDate: prev.briefingSchedule?.lastMorningDate,
            lastCloseDate: prev.briefingSchedule?.lastCloseDate,
            ...patch,
          },
        }),
        immediate
      );
    },
    [commit]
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

  const handleFetchModels = async (profile: ProviderProfile, options?: { openPicker?: boolean }) => {
    const cacheKey = providerModelCacheKey(profile);
    const seq = (modelFetchSeqRef.current[profile.id] || 0) + 1;
    modelFetchSeqRef.current[profile.id] = seq;

    if (options?.openPicker) {
      setModelPickerSignal((prev) => ({ ...prev, [profile.id]: (prev[profile.id] || 0) + 1 }));
    }

    setFetchingModelsMap((prev) => ({ ...prev, [profile.id]: true }));
    setModelCache((prev) => {
      const existing = prev[profile.id];
      if (existing && existing.key === cacheKey && existing.error) {
        return { ...prev, [profile.id]: { ...existing, error: undefined } };
      }
      return prev;
    });

    try {
      const models = await backend.listProviderModels(profile);
      if (modelFetchSeqRef.current[profile.id] !== seq) return;
      setModelCache((prev) => ({
        ...prev,
        [profile.id]: { key: cacheKey, models },
      }));
    } catch (err) {
      if (modelFetchSeqRef.current[profile.id] !== seq) return;
      const msg = err instanceof Error ? err.message : '获取模型列表失败';
      setModelCache((prev) => {
        const existing = prev[profile.id];
        const keptModels = existing && existing.key === cacheKey ? existing.models : [];
        return {
          ...prev,
          [profile.id]: { key: cacheKey, models: keptModels, error: msg },
        };
      });
    } finally {
      if (modelFetchSeqRef.current[profile.id] === seq) {
        setFetchingModelsMap((prev) => ({ ...prev, [profile.id]: false }));
      }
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

  const activeSection: SettingsTab = useVerticalNav ? (mobileSection ?? tab) : tab;
  const activeTabMeta = TABS.find((t) => t.key === activeSection) ?? TABS[0];

  const activeProviderSummary = useMemo(() => {
    const pool = mobile ? cloudProviders : draft.providers;
    const active = pool.find((p) => p.id === draft.activeProviderId) || pool[0];
    return active?.name || '未配置';
  }, [mobile, cloudProviders, draft.providers, draft.activeProviderId]);

  const mobileSummaries: Record<SettingsTab, string> = {
    appearance: `${draft.theme === 'dark' ? '深色' : '浅色'} · ${draft.colorScheme === 'cn' ? '红涨绿跌' : '绿涨红跌'}`,
    market: `每 ${draft.refreshIntervalSec || 10} 秒 · $${draft.fxRates.USD.toFixed(2)}`,
    provider: activeProviderSummary,
    data: '导入 / 导出',
    about: hasUpdate && updateState.result?.latest ? `新版本 v${updateState.result.latest}` : '版本与更新',
  };

  if (useVerticalNav && mobileSection === null) {
    const primaryTabs = TABS.filter((t) => t.key === 'appearance' || t.key === 'market' || t.key === 'provider');
    const secondaryTabs = TABS.filter((t) => t.key === 'data' || t.key === 'about');

    const renderGroup = (title: string, items: typeof TABS) => (
      <div className="mg-msettings-section">
        <div className="mg-msettings-group-title">{title}</div>
        <div className="mg-msettings-group">
          {items.map(({ key, label, Icon }) => (
            <button
              key={key}
              type="button"
              className="mg-msettings-row"
              onClick={() => {
                setTab(key);
                setMobileSection(key);
                onMobileSectionChange?.(key);
                setNotice(null);
              }}
            >
              <span className="mg-msettings-icon">
                <Icon size={16} />
              </span>
              <span className="mg-msettings-label">{label}</span>
              <span className="mg-msettings-value">
                {key === 'about' && hasUpdate && <span className="mg-update-dot" />}
                <span>{mobileSummaries[key]}</span>
              </span>
              <ChevronRight size={15} className="mg-msettings-chevron" />
            </button>
          ))}
        </div>
      </div>
    );

    return (
      <div className="mg-msettings-list">
        {renderGroup('偏好与服务', primaryTabs)}
        {renderGroup('数据与应用', secondaryTabs)}
      </div>
    );
  }

  return (
    <div className={`mg-settings-shell ${useVerticalNav ? 'is-mobile-subpage' : ''}`}>
      {useVerticalNav ? (
        <div className="mg-msettings-subbar">
          <button
            type="button"
            className="mg-msettings-back"
            onClick={() => {
              setMobileSection(null);
              onMobileSectionChange?.(null);
              setNotice(null);
            }}
          >
            <ChevronLeft size={18} />
            <span>设置</span>
          </button>
          <span className="mg-msettings-subtitle">{activeTabMeta.label}</span>
          <span className="mg-msettings-spacer" aria-hidden="true" />
        </div>
      ) : (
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
      )}

      <div className="mg-settings-content">
        {activeSection === 'appearance' && (
          <div className="mg-settings-section">
            {!useVerticalNav && <div className="mg-settings-title">外观通用</div>}

            <div className="mg-setting-row">
              <div className="mg-setting-label">
                <strong>主题</strong>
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
                <strong>涨跌配色</strong>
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
                <strong>隐藏金额</strong>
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
                    <strong>全局老板键</strong>
                    <span className="mg-setting-desc">后台任意界面一键隐藏或恢复窗口，也可点击系统托盘图标</span>
                  </div>
                  <div style={{ width: 176 }}>
                    <Select
                      value={draft.bossKey || 'Alt+Q'}
                      options={BOSS_KEY_OPTIONS}
                      onChange={(val) => {
                        commit((p) => ({ ...p, bossKey: val }), true);
                        void backend.setBossKey(val).catch(console.error);
                      }}
                    />
                  </div>
                </div>

                <div className="mg-setting-row">
                  <div className="mg-setting-label">
                    <strong>迷你窗透明度</strong>
                    <span className="mg-setting-desc">仅作用于迷你浮窗与悬浮条模式，主窗口保持 100%</span>
                  </div>
                  <div className="mg-opacity-setting">
                    <input
                      type="range"
                      min={35}
                      max={100}
                      step={5}
                      value={Math.round(((draft.miniOpacity && draft.miniOpacity > 0 ? draft.miniOpacity : 1) * 100))}
                      onChange={(e) => {
                        const next = Number(e.target.value) / 100;
                        commit((p) => ({ ...p, miniOpacity: next }), false);
                        void backend.setMiniOpacity(next).catch(console.error);
                      }}
                      aria-label="迷你窗透明度"
                    />
                    <span className="mg-opacity-setting-val num">
                      {Math.round(((draft.miniOpacity && draft.miniOpacity > 0 ? draft.miniOpacity : 1) * 100))}%
                    </span>
                  </div>
                </div>

                <div className="mg-setting-row">
                  <div className="mg-setting-label">
                    <strong>自动检查更新</strong>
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
                    <strong>更新清单地址</strong>
                  </div>
                  <input
                    className="input mono"
                    value={draft.updateManifestUrl || ''}
                    placeholder="可选，如 https://.../latest.json"
                    onChange={(e) => commit((p) => ({ ...p, updateManifestUrl: e.target.value.trim() }))}
                  />
                </div>
              </>
            )}
          </div>
        )}

        {activeSection === 'market' && (
          <div className="mg-settings-section">
            {!useVerticalNav && <div className="mg-settings-title">行情汇率</div>}

            <div className="mg-setting-row">
              <div className="mg-setting-label">
                <strong>刷新频率</strong>
              </div>
              <div style={{ width: 170 }}>
                <Select
                  title="刷新频率"
                  value={String(draft.refreshIntervalSec || 10)}
                  options={REFRESH_OPTIONS}
                  onChange={(v) => commit((p) => ({ ...p, refreshIntervalSec: Number(v) || 10 }), true)}
                />
              </div>
            </div>

            <div className="mg-setting-row">
              <div className="mg-setting-label">
                <strong>USD → CNY</strong>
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
                <strong>HKD → CNY</strong>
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
                <strong>同步汇率</strong>
                {draft.fxRates.updatedAt && (
                  <span>{draft.fxRates.updatedAt.slice(0, 16).replace('T', ' ')}</span>
                )}
              </div>
              <button
                type="button"
                className="btn btn-sm"
                disabled={fxBusy}
                onClick={async () => {
                  setFxBusy(true);
                  try {
                    await onRefreshFX();
                    setNotice({ text: '汇率已更新' });
                  } finally {
                    setFxBusy(false);
                  }
                }}
              >
                <RefreshCw size={12} className={fxBusy ? 'spin' : ''} /> 同步
              </button>
            </div>
          </div>
        )}

        {activeSection === 'provider' && (
          <div className="mg-settings-section">
            {/* Section 1: MarkGo-style Local ACP Agent Cards (Desktop Only) */}
            {!mobile && (
              <>
                <div className="mg-settings-title">本地 ACP</div>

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
                    ＋ 自定义 Agent
                  </button>
                </div>
              </>
            )}

            {/* Section 2: Cloud API Providers (Desktop + Mobile) */}
            {!mobile && (
              <div className="mg-settings-title" style={{ marginTop: 8 }}>
                云端 API
              </div>
            )}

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
                  const cacheKey = providerModelCacheKey(p);
                  const cachedEntry = modelCache[p.id];
                  const hasValidCache = Boolean(cachedEntry && cachedEntry.key === cacheKey);
                  const fetchedModels = hasValidCache ? cachedEntry.models : [];
                  const fetchModelsError = hasValidCache ? cachedEntry.error : undefined;
                  const isFetchingModels = Boolean(fetchingModelsMap[p.id]);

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
                                title="协议类型"
                                value={p.kind}
                                options={CLOUD_KIND_OPTIONS}
                                onChange={(v) => updateCloudProfile(p.id, { kind: v as ProviderKind }, true)}
                              />
                            </label>
                          </div>

                          <label className="form-field">
                            <span>Base URL</span>
                            <input
                              className="input mono"
                              value={p.baseUrl || ''}
                              placeholder="https://api.openai.com/v1"
                              onChange={(e) => updateCloudProfile(p.id, { baseUrl: e.target.value.trim() })}
                            />
                          </label>

                          <div className="form-grid">
                            <label className="form-field">
                              <span>API Key</span>
                              <input
                                className="input mono"
                                type="password"
                                value={p.apiKey || ''}
                                placeholder="sk-..."
                                onChange={(e) => updateCloudProfile(p.id, { apiKey: e.target.value.trim() })}
                              />
                            </label>
                            <div className="form-field">
                              <div className="mg-model-field-head">
                                <span>模型</span>
                                <button
                                  type="button"
                                  className="mg-model-fetch-btn"
                                  disabled={isFetchingModels}
                                  onClick={() => void handleFetchModels(p, { openPicker: true })}
                                >
                                  <RefreshCw size={11} className={isFetchingModels ? 'spin' : ''} />
                                  <span>
                                    {isFetchingModels
                                      ? '获取中…'
                                      : fetchedModels.length > 0
                                        ? `刷新 (${fetchedModels.length})`
                                        : '获取模型'}
                                  </span>
                                </button>
                              </div>
                              <ModelCombobox
                                value={p.model || ''}
                                placeholder={modelPlaceholderForKind(p.kind)}
                                models={fetchedModels}
                                fetched={hasValidCache}
                                loading={isFetchingModels}
                                error={fetchModelsError}
                                openSignal={modelPickerSignal[p.id] || 0}
                                onChange={(model, immediate) =>
                                  updateCloudProfile(p.id, { model }, Boolean(immediate))
                                }
                                onFetch={() => handleFetchModels(p)}
                              />
                            </div>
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
                              <span>行情工具</span>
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

            {/* Section 3: Personal Investor Profile (Injected into AI System Prompt & ACP AGENTS.md) */}
            <div className="mg-settings-title" style={{ marginTop: 12 }}>
              个人投资画像（AI 投研护栏）
            </div>

            <div className="mg-setting-row">
              <div className="mg-setting-label">
                <strong>投资风格</strong>
                <span>注入 AI 提示词，使策略建议贴合个人体系</span>
              </div>
              <div style={{ width: 185 }}>
                <Select
                  title="选择投资风格"
                  value={investorProfile.style || ''}
                  options={INVESTOR_STYLE_OPTIONS}
                  onChange={(v) => updateInvestorProfile({ style: v as InvestorStyle }, true)}
                />
              </div>
            </div>

            <div className="mg-setting-row">
              <div className="mg-setting-label">
                <strong>风险偏好</strong>
                <span>决定回撤提示与仓位控制尺度</span>
              </div>
              <div style={{ width: 185 }}>
                <Select
                  title="选择风险偏好"
                  value={investorProfile.riskTolerance || ''}
                  options={RISK_TOLERANCE_OPTIONS}
                  onChange={(v) => updateInvestorProfile({ riskTolerance: v as RiskTolerance }, true)}
                />
              </div>
            </div>

            <div className="mg-setting-row">
              <div className="mg-setting-label">
                <strong>单票仓位红线 (%)</strong>
                <span>记账试算与组合体检超限时自动高亮预警</span>
              </div>
              <input
                type="number"
                min={5}
                max={100}
                step={5}
                className="input num"
                style={{ width: 92, textAlign: 'right' }}
                value={investorProfile.maxSingleWeightPct || 25}
                onChange={(e) => {
                  const n = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                  updateInvestorProfile({ maxSingleWeightPct: n });
                }}
              />
            </div>

            <div className="field">
              <label>止损与风控纪律（可选）</label>
              <input
                type="text"
                className="input"
                placeholder="例如：单票回撤 10% 减半，跌破 20 日均线不加仓"
                value={investorProfile.stopLossRule || ''}
                onChange={(e) => updateInvestorProfile({ stopLossRule: e.target.value })}
              />
            </div>

            <div className="field">
              <label>自定义投研偏好补充（可选）</label>
              <textarea
                rows={2}
                className="input"
                placeholder="例如：偏好高股息与自由现金流，不参与 ST 与纯题材炒作"
                value={investorProfile.customPrompt || ''}
                onChange={(e) => updateInvestorProfile({ customPrompt: e.target.value })}
              />
            </div>

            {/* Section 4: Scheduled Morning / Market Close AI Briefings */}
            <div className="mg-settings-title" style={{ marginTop: 12 }}>
              定时早晚报提醒
            </div>

            <div className="mg-setting-row">
              <div className="mg-setting-label">
                <strong>开启每日早报 / 收盘复盘提示</strong>
                <span>到达设定时间后在主界面展示一键生成入口</span>
              </div>
              <input
                type="checkbox"
                checked={Boolean(briefingSchedule.enabled)}
                onChange={(e) => updateBriefingSchedule({ enabled: e.target.checked }, true)}
              />
            </div>

            {briefingSchedule.enabled && (
              <div className="field-grid">
                <div className="field">
                  <label>盘前早报时间</label>
                  <input
                    type="time"
                    className="input num"
                    value={briefingSchedule.morningTime || '09:15'}
                    onChange={(e) => updateBriefingSchedule({ morningTime: e.target.value }, true)}
                  />
                </div>
                <div className="field">
                  <label>收盘复盘时间</label>
                  <input
                    type="time"
                    className="input num"
                    value={briefingSchedule.closeTime || '15:15'}
                    onChange={(e) => updateBriefingSchedule({ closeTime: e.target.value }, true)}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {activeSection === 'data' && (
          <div className="mg-settings-section">
            {!useVerticalNav && <div className="mg-settings-title">数据备份</div>}

            <div className="mg-setting-row">
              <div className="mg-setting-label">
                <strong>导出备份</strong>
                <span>JSON（不含 API Key）</span>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => void onExportJSON()}>
                <Download size={13} /> 导出
              </button>
            </div>

            <div className="mg-setting-row">
              <div className="mg-setting-label">
                <strong>导入恢复</strong>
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

        {activeSection === 'about' && (
          <div className="mg-settings-section" style={{ margin: 'auto 0' }}>
            <AboutContent
              active={activeSection === 'about'}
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
