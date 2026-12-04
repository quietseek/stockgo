import React from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { backend } from '../../services/wailsBridge';

export type ExternalOpener = (url: string) => Promise<void> | void;

/**
 * Normalizes a markdown link href into an http(s) URL suitable for opening in
 * the OS browser, or returns null for relative paths, anchors, or non-http(s) schemes.
 */
export function resolveExternalHref(href?: string): string | null {
  const trimmed = (href ?? '').trim();
  if (!trimmed) return null;

  const candidate = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

export interface LinkActivationEvent {
  preventDefault: () => void;
  button?: number;
}

/**
 * Handles activation of a markdown anchor element. Always prevents default
 * navigation so the host WebView never navigates away from the app.
 */
export function handleMarkdownLinkClick(
  event: LinkActivationEvent,
  href: string | undefined,
  openExternal: ExternalOpener = (url) => backend.openExternal(url),
  scrollToHash?: (id: string) => void
): boolean {
  event.preventDefault();

  const externalUrl = resolveExternalHref(href);
  if (externalUrl) {
    void Promise.resolve(openExternal(externalUrl)).catch((err) => {
      console.error('openExternal failed:', err);
    });
    return true;
  }

  const trimmed = (href ?? '').trim();
  if (trimmed.startsWith('#') && trimmed.length > 1) {
    try {
      const targetId = decodeURIComponent(trimmed.slice(1));
      if (scrollToHash) {
        scrollToHash(targetId);
      } else if (typeof document !== 'undefined') {
        document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth' });
      }
    } catch {
      // Ignore malformed URI fragments.
    }
  }

  return false;
}

const MARKDOWN_COMPONENTS: Components = {
  a: ({ node: _node, href, children, title, onClick, onAuxClick, ...props }) => {
    const externalUrl = resolveExternalHref(href);
    return (
      <a
        {...props}
        href={externalUrl ?? href}
        target={externalUrl ? '_blank' : undefined}
        rel={externalUrl ? 'noopener noreferrer' : undefined}
        title={title || externalUrl || undefined}
        onClick={(e) => {
          onClick?.(e);
          if (e.defaultPrevented) return;
          handleMarkdownLinkClick(e, href);
        }}
        onAuxClick={(e) => {
          onAuxClick?.(e);
          if (e.defaultPrevented || e.button !== 1) return;
          handleMarkdownLinkClick(e, href);
        }}
      >
        {children}
      </a>
    );
  },
};

export interface MarkdownContentProps {
  children: string;
}

export const MarkdownContent: React.FC<MarkdownContentProps> = ({ children }) => (
  <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>
    {children}
  </ReactMarkdown>
);
