import { describe, expect, it, vi } from 'vitest';
import { handleMarkdownLinkClick, resolveExternalHref } from './MarkdownContent';

describe('resolveExternalHref', () => {
  it('accepts http and https URLs and normalizes scheme/whitespace', () => {
    expect(resolveExternalHref('https://gu.qq.com/sz002130')).toBe('https://gu.qq.com/sz002130');
    expect(resolveExternalHref('  HTTP://Example.com/report?id=1  ')).toBe(
      'http://example.com/report?id=1'
    );
    expect(resolveExternalHref('//example.com/news')).toBe('https://example.com/news');
  });

  it('rejects relative paths, anchors, empty values, and non-http(s) schemes', () => {
    expect(resolveExternalHref('')).toBeNull();
    expect(resolveExternalHref('   ')).toBeNull();
    expect(resolveExternalHref(undefined)).toBeNull();
    expect(resolveExternalHref('#section-1')).toBeNull();
    expect(resolveExternalHref('/relative/path')).toBeNull();
    expect(resolveExternalHref('docs/readme.md')).toBeNull();
    expect(resolveExternalHref('javascript:alert(1)')).toBeNull();
    expect(resolveExternalHref('mailto:test@example.com')).toBeNull();
    expect(resolveExternalHref('file:///etc/passwd')).toBeNull();
  });
});

describe('handleMarkdownLinkClick', () => {
  it('prevents default navigation and opens valid http(s) links externally', () => {
    const preventDefault = vi.fn();
    const openExternal = vi.fn();

    const opened = handleMarkdownLinkClick(
      { preventDefault },
      'https://gu.qq.com/sz002130',
      openExternal
    );

    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(openExternal).toHaveBeenCalledWith('https://gu.qq.com/sz002130');
    expect(opened).toBe(true);
  });

  it('still prevents default navigation for relative or unsupported links without calling openExternal', () => {
    const preventDefault = vi.fn();
    const openExternal = vi.fn();

    const opened = handleMarkdownLinkClick({ preventDefault }, '/local/page', openExternal);

    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(openExternal).not.toHaveBeenCalled();
    expect(opened).toBe(false);
  });

  it('scrolls to hash anchor without navigating away', () => {
    const preventDefault = vi.fn();
    const openExternal = vi.fn();
    const scrollToHash = vi.fn();

    const opened = handleMarkdownLinkClick(
      { preventDefault },
      '#%E6%A0%B8%E5%BF%83%E9%A3%8E%E9%99%A9',
      openExternal,
      scrollToHash
    );

    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(openExternal).not.toHaveBeenCalled();
    expect(scrollToHash).toHaveBeenCalledWith('核心风险');
    expect(opened).toBe(false);
  });
});
