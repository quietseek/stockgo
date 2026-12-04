import { describe, expect, it } from 'vitest';
import { cleanReleaseNotes } from './releaseNotes';

describe('cleanReleaseNotes', () => {
  it('strips single-line and multi-line HTML comments and normalizes blank lines', () => {
    const raw = [
      '<!-- 亮点：Android 固定正式签名无缝覆盖升级 -->',
      '',
      '### 修复问题',
      '',
      '- **修复问题 A**：说明内容',
      '<!--',
      '内部备注',
      '-->',
      '',
      '',
      '### 优化改进',
      '- 优化体验',
    ].join('\n');

    expect(cleanReleaseNotes(raw)).toBe(
      ['### 修复问题', '', '- **修复问题 A**：说明内容', '', '### 优化改进', '- 优化体验'].join('\n')
    );
  });

  it('returns empty string for comment-only or blank notes', () => {
    expect(cleanReleaseNotes('<!-- only comment -->\n  ')).toBe('');
    expect(cleanReleaseNotes('')).toBe('');
  });
});
