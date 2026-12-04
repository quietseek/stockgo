import React, { useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ExternalLink, RefreshCw } from 'lucide-react';
import type { AppInfo, UpdateCheck, UpdateProgress } from '../types/domain';
import { backend } from '../services/wailsBridge';
import { cleanReleaseNotes } from '../utils/releaseNotes';
import { DialogSheet } from './ui/DialogSheet';

export interface UpdateState {
  checking: boolean;
  result?: UpdateCheck;
}

export interface AboutContentProps {
  active?: boolean;
  update: UpdateState;
  customManifestUrl?: string;
  onCheck: () => void;
}

export const AboutContent: React.FC<AboutContentProps> = ({
  active = true,
  update,
  customManifestUrl = '',
  onCheck,
}) => {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [installing, setInstalling] = useState<UpdateProgress | null>(null);
  const [installHint, setInstallHint] = useState('');
  const [installError, setInstallError] = useState('');

  useEffect(() => {
    if (!active) return;
    backend.getAppInfo().then(setInfo).catch(console.error);
  }, [active]);

  useEffect(() => {
    if (!active) return;
    return backend.onUpdateProgress((p) => {
      if (p.phase === 'installer_opened') {
        setInstalling(null);
        setInstallError('');
        setInstallHint('已打开系统安装器，请按提示完成更新');
        return;
      }
      if (p.phase === 'permission_denied') {
        setInstalling(null);
        setInstallError('');
        setInstallHint('未授予安装权限，请点击「立即更新」重新授权');
        return;
      }
      if (p.phase === 'installer_failed') {
        setInstalling(null);
        setInstallHint('');
        setInstallError('无法拉起系统安装器，请前往下载页手动安装');
        return;
      }
      setInstallHint('');
      setInstalling(p);
    });
  }, [active]);

  const r = update.result;
  const cleanedNotes = useMemo(() => cleanReleaseNotes(r?.releaseNotes || ''), [r?.releaseNotes]);
  const mb = (n: number) => (n / 1024 / 1024).toFixed(1);
  const isAndroid = info?.platform === 'android';

  const handleInstall = async () => {
    setInstallError('');
    setInstallHint('');
    setInstalling({ phase: 'download', received: 0, total: 0 });
    try {
      const res = await backend.installUpdate(customManifestUrl);
      if (!res.ok) {
        setInstalling(null);
        setInstallError(res.error || '更新失败');
      }
    } catch (err) {
      setInstalling(null);
      setInstallError(err instanceof Error ? err.message : '更新失败');
    }
  };

  const progressText = !installing
    ? ''
    : installing.phase === 'permission'
      ? '请在系统设置中允许安装未知来源应用，返回后将自动继续…'
      : installing.phase === 'install'
        ? isAndroid
          ? '正在打开系统安装器…'
          : '正在安装，完成后会自动重新打开…'
        : installing.total > 0
          ? `正在下载 ${Math.floor((installing.received / installing.total) * 100)}%（${mb(installing.received)} / ${mb(installing.total)} MB）`
          : `正在下载 ${mb(installing.received)} MB`;

  const subtitle = installing
    ? progressText
    : installError
      ? `自动更新失败：${installError}`
      : installHint
        ? installHint
        : update.checking
          ? '检查中…'
          : !r
            ? ''
            : !r.ok
              ? r.error || '检查失败'
              : r.hasUpdate
                ? `新版本 v${r.latest}`
                : '已是最新';

  return (
    <div className="mg-about">
      <img
        src="./favicon.png"
        alt="StockGo"
        width={68}
        height={68}
        className="mg-about-icon"
      />
      <h2 className="mg-about-name">{info?.name || 'StockGo'}</h2>
      <p className="mg-about-tagline">跨市场自选股收益看板与智能分析</p>

      <div className={`mg-about-update ${r?.ok && r.hasUpdate ? 'is-has-update' : ''}`}>
        <div className="mg-about-version">
          <strong className="num">版本 v{info?.version ?? '…'}</strong>
          {subtitle && <small>{subtitle}</small>}
        </div>

        {r?.ok && r.hasUpdate ? (
          r.installable && !installError ? (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={Boolean(installing)}
              onClick={() => void handleInstall()}
            >
              {installing ? '更新中…' : '立即更新'}
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => r.url && void backend.openExternal(r.url)}
            >
              <ExternalLink size={12} /> 前往下载
            </button>
          )
        ) : (
          <button
            type="button"
            className="btn btn-sm"
            disabled={update.checking}
            onClick={onCheck}
          >
            <RefreshCw size={12} className={update.checking ? 'spin' : ''} /> 检查更新
          </button>
        )}
      </div>

      {installing?.phase === 'download' && installing.total > 0 && (
        <div className="mg-about-progress">
          <span
            style={{
              width: `${Math.min(100, (installing.received / installing.total) * 100)}%`,
            }}
          />
        </div>
      )}

      {r?.ok && r.hasUpdate && cleanedNotes && (
        <div className="mg-about-notes">
          <div className="mg-about-notes-title">v{r.latest} 更新内容</div>
          <div className="mg-about-notes-body mg-about-markdown">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                a: ({ href, children, ...props }) => (
                  <a
                    {...props}
                    href={href}
                    onClick={(e) => {
                      if (!href) return;
                      e.preventDefault();
                      void backend.openExternal(href);
                    }}
                  >
                    {children}
                  </a>
                ),
              }}
            >
              {cleanedNotes}
            </ReactMarkdown>
          </div>
        </div>
      )}

      {info && (
        <p className="mg-about-meta num">
          Wails {info.wails} · Go {info.go} · {info.platform}/{info.arch}
        </p>
      )}

      <div className="mg-about-links">
        <button
          type="button"
          className="mg-about-link"
          onClick={() => info && void backend.openExternal(info.homepage)}
        >
          GitHub
        </button>
        <span className="mg-leg-dim">·</span>
        <button
          type="button"
          className="mg-about-link"
          onClick={() => info && void backend.openExternal(info.releasesUrl)}
        >
          更新日志
        </button>
      </div>

      <p className="mg-about-meta">MIT License</p>
    </div>
  );
};

interface AboutDialogProps {
  open: boolean;
  update: UpdateState;
  customManifestUrl?: string;
  onCheck: () => void;
  onClose: () => void;
}

export const AboutDialog: React.FC<AboutDialogProps> = ({
  open,
  update,
  customManifestUrl = '',
  onCheck,
  onClose,
}) => (
  <DialogSheet open={open} title="关于" onClose={onClose} className="mg-about-modal">
    <AboutContent
      active={open}
      update={update}
      customManifestUrl={customManifestUrl}
      onCheck={onCheck}
    />
  </DialogSheet>
);
