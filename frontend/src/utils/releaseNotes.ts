/**
 * Normalizes GitHub Release / CHANGELOG markdown notes for display in the About dialog:
 * strips HTML comments (such as `<!-- 亮点：... -->`) and collapses excessive blank lines.
 */
export function cleanReleaseNotes(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
