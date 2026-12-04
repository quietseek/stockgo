import { describe, expect, it } from 'vitest';
import { extractTextFromPDFBytes } from './docReader';

describe('docReader', () => {
  it('extracts readable text operators from simple PDF text blocks', () => {
    const sample = `%PDF-1.4
1 0 obj << /Length 55 >> stream
BT /F1 12 Tf (Revenue grew 18.5% YoY) Tj (Net profit margin improved) Tj ET
endstream endobj`;
    const bytes = new TextEncoder().encode(sample);
    const out = extractTextFromPDFBytes(bytes);
    expect(out).toContain('Revenue grew 18.5% YoY');
    expect(out).toContain('Net profit margin improved');
  });
});
