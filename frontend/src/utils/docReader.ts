export interface AttachedReportDoc {
  name: string;
  sizeBytes: number;
  text: string;
  truncated: boolean;
}

const MAX_DOC_CHARS = 16000;

/**
 * Extracts readable text from plain text / Markdown / CSV / JSON or basic uncompressed PDF text streams.
 * Caps output at MAX_DOC_CHARS so cloud/local LLM contexts stay fast and within token limits.
 */
export function extractTextFromPDFBytes(bytes: Uint8Array): string {
  // Decode as latin1 to safely scan PDF string literals in parentheses inside BT...ET text blocks
  let raw = '';
  const chunkSize = 32768;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    raw += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }

  const pieces: string[] = [];
  const blockRe = /BT([\s\S]*?)ET/g;
  for (const bm of raw.matchAll(blockRe)) {
    const block = bm[1] || '';
    const strRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*(?:Tj|'|")/g;
    for (const sm of block.matchAll(strRe)) {
      const cleaned = (sm[1] || '')
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, '')
        .replace(/\\t/g, ' ')
        .replace(/\\\(/g, '(')
        .replace(/\\\)/g, ')')
        .replace(/\\\\/g, '\\')
        .trim();
      if (cleaned) pieces.push(cleaned);
    }
  }
  return pieces.join(' ').replace(/\s{2,}/g, ' ').trim();
}

export async function readReportDocumentFile(file: File): Promise<AttachedReportDoc> {
  const lower = file.name.toLowerCase();
  let text = '';

  if (lower.endsWith('.pdf')) {
    const buf = await file.arrayBuffer();
    text = extractTextFromPDFBytes(new Uint8Array(buf));
    if (!text || text.length < 20) {
      throw new Error(
        '该 PDF 为扫描件或压缩字体流，浏览器端暂无法直接抽取文字，建议另存为 TXT/MD 或直接复制正文粘贴。'
      );
    }
  } else {
    text = (await file.text()).trim();
    if (!text) {
      throw new Error('文档内容为空');
    }
  }

  const truncated = text.length > MAX_DOC_CHARS;
  const finalText = truncated ? `${text.slice(0, MAX_DOC_CHARS)}\n\n[注：原文较长，已截断前 ${MAX_DOC_CHARS} 字符]` : text;

  return {
    name: file.name,
    sizeBytes: file.size,
    text: finalText,
    truncated,
  };
}
