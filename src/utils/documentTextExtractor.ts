import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import type { LectureMaterial, LectureMaterialFigure } from '../types';
import {
  MAX_LECTURE_FILE_BYTES,
  MAX_SPREADSHEET_BYTES,
  MAX_SPREADSHEET_COLS,
  MAX_SPREADSHEET_ROWS,
  MAX_SPREADSHEET_SHEETS,
  isSafeObjectKey,
  sanitizeSpreadsheetCellValue,
  scanTextForThreats,
  scanUploadedFileBuffer,
} from './uploadSecurity';

export const DEFAULT_MAX_EXTRACTED_CHARS = 40000;
const MAX_FIGURES_PER_MATERIAL = 24;
const MAX_SINGLE_FIGURE_DATA_URL_CHARS = 220000;
const MAX_TOTAL_FIGURE_DATA_URL_CHARS = 850000;
const MIN_FIGURE_BYTE_SIZE = 350;

const TEXT_EXTENSIONS = new Set([
  'txt',
  'md',
  'csv',
  'tsv',
  'json',
  'py',
  'java',
  'c',
  'cpp',
  'h',
  'hpp',
  'cs',
  'go',
  'rs',
  'rb',
  'php',
  'sql',
  'css',
  'js',
  'jsx',
  'ts',
  'tsx',
  'xml',
  'yaml',
  'yml',
]);

const PLACEHOLDER_PATTERNS: RegExp[] = [
  /^\[Indexed\s+\w+\s+Document:\s/i,
  /^\[Attached\s+\w+\s+Assessment Reference:\s/i,
  /^\[Grounded Google Docs Lecture Notes:\s/i,
  /^\[Google Slides Presentation Deck:\s/i,
  /^\[Google Drive Technical Reference:\s/i,
  /^\[Google Drive Resource:\s/i,
  /^Uploaded file reference:\s/i,
  /^Uploaded file:\s/i,
  /^Exam attachment:\s/i,
  /^Material:\s/i,
  /^Google Docs syllabus and core course notes reference\.?$/i,
  /^Google Slides presentation covering lecture mechanisms\.?$/i,
];

export interface ExtractedLectureFileResult {
  ok: boolean;
  fileName: string;
  title: string;
  fileType: LectureMaterial['fileType'];
  fileSizeLabel: string;
  contentText: string;
  charCount: number;
  truncated?: boolean;
  warning?: string;
  blockedBySecurity?: boolean;
  figures?: LectureMaterialFigure[];
}

export function formatFileSizeLabel(bytes: number): string {
  const sizeKb = Math.max(1, Math.round(bytes / 1024));
  return sizeKb > 1024 ? `${(sizeKb / 1024).toFixed(1)} MB` : `${sizeKb} KB`;
}

export function cleanFileTitle(fileName: string): string {
  return fileName
    .replace(/\.[^.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function inferLectureFileType(fileName: string): LectureMaterial['fileType'] {
  const ext = fileName.split('.').pop()?.toLowerCase() || '';
  if (ext === 'pdf') return 'PDF';
  if (ext === 'docx' || ext === 'doc') return 'DOCX';
  if (ext === 'pptx' || ext === 'ppt') return 'SLIDES';
  return 'NOTES';
}

export function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

export function normalizeExtractedText(raw: string, maxChars = DEFAULT_MAX_EXTRACTED_CHARS): {
  text: string;
  truncated: boolean;
} {
  const cleaned = raw
    .replace(/\u0000/g, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (cleaned.length <= maxChars) {
    return { text: cleaned, truncated: false };
  }
  return {
    text: cleaned.slice(0, maxChars).trim(),
    truncated: true,
  };
}

export function isBinaryGarbageText(text: string): boolean {
  if (!text) return false;
  const trimmed = text.trimStart();
  if (trimmed.startsWith('%PDF-') || trimmed.startsWith('PK\u0003\u0004')) {
    return true;
  }
  const sample = text.slice(0, 2000);
  if (!sample.length) return false;
  let badCount = 0;
  for (let i = 0; i < sample.length; i += 1) {
    const code = sample.charCodeAt(i);
    if (code === 0xfffd || (code < 32 && code !== 9 && code !== 10 && code !== 13)) {
      badCount += 1;
    }
  }
  return badCount / sample.length > 0.03;
}

export function isPlaceholderMaterialText(text?: string | null): boolean {
  const trimmed = (text || '').trim();
  if (!trimmed) return true;
  if (isBinaryGarbageText(trimmed)) return true;

  for (const pattern of PLACEHOLDER_PATTERNS) {
    if (pattern.test(trimmed)) return true;
  }

  // Catch legacy fake-indexed strings even if prefixed with whitespace or another short line.
  if (
    (trimmed.includes('File contents indexed and available for Gemini AI question generation') ||
      (trimmed.includes('Document Title:') && trimmed.includes('Format:') && trimmed.length < 400)) &&
    trimmed.length < 700
  ) {
    return true;
  }

  // Allow image-only or figure-only slides that embed figure markers.
  if (/^!\[[^\]]*\]\((?:fig:|data:image\/|https?:\/\/)/im.test(trimmed)) {
    return false;
  }
  if (/^---\s*(?:Slide|Page)\s+\d+\s*---[\s\S]*!\[[^\]]*\]\(/im.test(trimmed)) {
    return false;
  }

  // Very short strings (e.g., just a title or filename) are not usable lecture material.
  if (trimmed.length < 30) return true;

  return false;
}

export function sanitizeLectureTextForAi(rawText?: string | null): string {
  const raw = String(rawText || '').trim();
  if (!raw || isBinaryGarbageText(raw)) return '';
  const cleanedLines = raw
    .split(/\r?\n/)
    .filter((line) => {
      const t = line.trim();
      if (!t) return true;
      if (/^===\s.+\((?:PDF|DOCX|SLIDES|NOTES)\)\s===$/i.test(t)) return false;
      if (/^\[(Indexed|Attached|Grounded Google Docs|Google Slides|Google Drive)/i.test(t)) return false;
      if (/^(?:Document Title|Format|Source URL|File Size|Uploaded):\s/i.test(t)) return false;
      if (/^File contents indexed and available for Gemini AI/i.test(t)) return false;
      if (/^Uploaded for Official Assessment/i.test(t)) return false;
      if (/^!\[[^\]]*\]\(fig:[^)]+\)$/i.test(t)) return false;
      return true;
    });
  const result = cleanedLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return isPlaceholderMaterialText(result) ? '' : result;
}

function mimeTypeFromImagePath(path: string): string | null {
  const ext = path.split('.').pop()?.toLowerCase() || '';
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'svg') return 'image/svg+xml';
  return null;
}

function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function compressCanvasToDataUrl(canvas: HTMLCanvasElement, preferPng = false): string | null {
  if (preferPng) {
    const pngUrl = canvas.toDataURL('image/png');
    if (pngUrl.length <= MAX_SINGLE_FIGURE_DATA_URL_CHARS) {
      return pngUrl;
    }
  }
  const jpegHigh = canvas.toDataURL('image/jpeg', 0.84);
  if (jpegHigh.length <= MAX_SINGLE_FIGURE_DATA_URL_CHARS) {
    return jpegHigh;
  }
  const jpegMed = canvas.toDataURL('image/jpeg', 0.68);
  return jpegMed.length <= MAX_SINGLE_FIGURE_DATA_URL_CHARS ? jpegMed : null;
}

async function encodeDataUrlString(rawDataUrl: string): Promise<string | null> {
  if (!rawDataUrl.startsWith('data:image/')) return null;

  const isSvg = /^data:image\/svg\+xml/i.test(rawDataUrl);
  // Never store raw SVG data URLs directly — rasterize in browser or skip.
  if (isSvg && (typeof document === 'undefined' || typeof Image === 'undefined')) {
    return null;
  }

  if (
    typeof document !== 'undefined' &&
    typeof Image !== 'undefined' &&
    (isSvg || rawDataUrl.length > 85000)
  ) {
    try {
      const rasterized = await new Promise<string | null>((resolve) => {
        const img = new Image();
        img.onload = () => {
          if (img.width < 24 || img.height < 24) {
            resolve(null);
            return;
          }
          const maxWidth = 960;
          const scale = img.width > maxWidth ? maxWidth / img.width : 1;
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(null);
            return;
          }
          // Fill white so transparent PNGs / diagrams never render black under JPEG
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(compressCanvasToDataUrl(canvas, isSvg));
        };
        img.onerror = () => resolve(null);
        img.src = rawDataUrl;
      });
      if (rasterized) {
        return rasterized;
      }
      if (isSvg) return null;
    } catch {
      if (isSvg) return null;
    }
  }

  if (isSvg) return null;
  return rawDataUrl.length <= MAX_SINGLE_FIGURE_DATA_URL_CHARS ? rawDataUrl : null;
}

async function encodeFigureDataUrl(bytes: Uint8Array, mime: string): Promise<string | null> {
  if (bytes.length < MIN_FIGURE_BYTE_SIZE) return null;
  const rawDataUrl = `data:${mime};base64,${uint8ToBase64(bytes)}`;
  return encodeDataUrlString(rawDataUrl);
}

function escapeMarkdownTableCell(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((part) => part.trim())
    .filter(Boolean)
    .join('; ')
    .replace(/\|/g, '\\|');
}

function formatMarkdownTable(rows: string[][]): string {
  if (rows.length === 0) return '';
  const colCount = Math.max(...rows.map((r) => r.length));
  if (colCount < 1) return '';

  const normalizedRows = rows.map((row) => {
    const padded = Array.from({ length: colCount }, (_, idx) => escapeMarkdownTableCell(row[idx] ?? ''));
    return padded;
  });

  // Skip completely empty tables
  if (!normalizedRows.some((r) => r.some((c) => c.length > 0))) {
    return '';
  }

  const header = `| ${normalizedRows[0].join(' | ')} |`;
  const divider = `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`;
  const body = normalizedRows.slice(1).map((r) => `| ${r.join(' | ')} |`);
  return [header, divider, ...body].join('\n');
}

function wrapInlineStyle(raw: string, markerStart: string, markerEnd = markerStart): string {
  if (!raw) return '';
  const leading = /^\s*/.exec(raw)?.[0] || '';
  const trailing = /\s*$/.exec(raw)?.[0] || '';
  const core = raw.trim();
  if (!core) return raw;
  return `${leading}${markerStart}${core}${markerEnd}${trailing}`;
}

function decodeHtmlAndTagsToMarkdownInline(rawHtml: string): string {
  let work = rawHtml;
  // Normalize line breaks
  work = work.replace(/<br\s*\/?>/gi, '\n');

  // Anchor tags
  work = work.replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, label) => {
    const cleanLabel = decodeHtmlAndTagsToMarkdownInline(label).replace(/\s+/g, ' ').trim();
    const cleanHref = decodeXmlEntities(href).trim();
    if (!cleanLabel) return cleanHref;
    return `[${cleanLabel}](${cleanHref})`;
  });

  const U_OPEN_SENTINEL = '\u0001U_OPEN\u0002';
  const U_CLOSE_SENTINEL = '\u0001U_CLOSE\u0002';

  // Inline formatting tags (applied iteratively to handle nesting cleanly)
  for (let pass = 0; pass < 4; pass += 1) {
    const before = work;
    work = work
      .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_, inner) => {
        const clean = decodeXmlEntities(inner.replace(/<[^>]+>/g, '')).trim();
        return clean ? `\`${clean.replace(/`/g, "'")}\`` : '';
      })
      .replace(/<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, (_, inner) =>
        wrapInlineStyle(inner, '**')
      )
      .replace(/<(?:em|i)\b[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, (_, inner) =>
        wrapInlineStyle(inner, '*')
      )
      .replace(/<u\b[^>]*>([\s\S]*?)<\/u>/gi, (_, inner) =>
        wrapInlineStyle(inner, U_OPEN_SENTINEL, U_CLOSE_SENTINEL)
      )
      .replace(/<(?:s|del|strike)\b[^>]*>([\s\S]*?)<\/(?:s|del|strike)>/gi, (_, inner) =>
        wrapInlineStyle(inner, '~~')
      )
      .replace(/<span\b[^>]*style=["']([^"']*)["'][^>]*>([\s\S]*?)<\/span>/gi, (_, styleStr, inner) => {
        let styled = inner;
        if (/font-weight\s*:\s*(?:bold|[6-9]00)/i.test(styleStr)) {
          styled = wrapInlineStyle(styled, '**');
        }
        if (/font-style\s*:\s*italic/i.test(styleStr)) {
          styled = wrapInlineStyle(styled, '*');
        }
        if (/text-decoration[^;]*underline/i.test(styleStr)) {
          styled = wrapInlineStyle(styled, U_OPEN_SENTINEL, U_CLOSE_SENTINEL);
        }
        return styled;
      });
    if (work === before) break;
  }

  // Strip remaining unknown inline tags (sup/sub/font/mark etc.), then restore <u>...</u>
  work = work
    .replace(/<[^>]+>/g, '')
    .replaceAll(U_OPEN_SENTINEL, '<u>')
    .replaceAll(U_CLOSE_SENTINEL, '</u>');
  work = decodeXmlEntities(work);
  return work.replace(/[ \t]+/g, ' ');
}

function findMatchingTagEnd(html: string, openTagStart: number, tagName: string): number {
  const openRe = new RegExp(`<${tagName}\\b[^>]*>`, 'gi');
  const closeRe = new RegExp(`</${tagName}\\s*>`, 'gi');
  let depth = 0;
  let pos = openTagStart;

  while (pos < html.length) {
    openRe.lastIndex = pos;
    closeRe.lastIndex = pos;
    const nextOpen = openRe.exec(html);
    const nextClose = closeRe.exec(html);
    if (!nextClose) return -1;

    if (nextOpen && nextOpen.index < nextClose.index) {
      depth += 1;
      pos = nextOpen.index + nextOpen[0].length;
    } else {
      depth -= 1;
      pos = nextClose.index + nextClose[0].length;
      if (depth <= 0) return pos;
    }
  }
  return -1;
}

function extractBalancedTopLevelBlocks(
  html: string,
  tagName: string
): Array<{ start: number; end: number; full: string }> {
  const results: Array<{ start: number; end: number; full: string }> = [];
  const openRe = new RegExp(`<${tagName}\\b[^>]*>`, 'gi');
  let cursor = 0;
  while (cursor < html.length) {
    openRe.lastIndex = cursor;
    const match = openRe.exec(html);
    if (!match) break;
    const end = findMatchingTagEnd(html, match.index, tagName);
    if (end === -1) break;
    results.push({
      start: match.index,
      end,
      full: html.slice(match.index, end),
    });
    cursor = end;
  }
  return results;
}

function convertHtmlTableToMarkdown(tableHtml: string): string {
  const rows: string[][] = [];
  const trBlocks = extractBalancedTopLevelBlocks(tableHtml, 'tr');

  for (const tr of trBlocks) {
    const innerTr = tr.full.replace(/^<tr\b[^>]*>/i, '').replace(/<\/tr\s*>$/i, '');
    const cellBlocks = [
      ...extractBalancedTopLevelBlocks(innerTr, 'th'),
      ...extractBalancedTopLevelBlocks(innerTr, 'td'),
    ].sort((a, b) => a.start - b.start);

    if (cellBlocks.length === 0) continue;
    const rowCells: string[] = [];
    for (const cell of cellBlocks) {
      const openTag = /^<(?:th|td)\b[^>]*>/i.exec(cell.full)?.[0] || '';
      const colspanMatch = /\bcolspan=["']?(\d+)["']?/i.exec(openTag);
      const colspan = colspanMatch ? Math.min(8, Math.max(1, Number.parseInt(colspanMatch[1], 10))) : 1;
      const innerCell = cell.full
        .replace(/^<(?:th|td)\b[^>]*>/i, '')
        .replace(/<\/(?:th|td)\s*>$/i, '')
        .replace(/<\/p>\s*<p\b[^>]*>/gi, '\n')
        .replace(/<\/li>\s*<li\b[^>]*>/gi, '\n');
      const cellText = decodeHtmlAndTagsToMarkdownInline(innerCell).trim();
      rowCells.push(cellText);
      for (let c = 1; c < colspan; c += 1) {
        rowCells.push('');
      }
    }
    if (rowCells.length > 0) {
      rows.push(rowCells);
    }
  }

  return formatMarkdownTable(rows);
}

function convertHtmlListToMarkdown(listHtml: string, ordered: boolean): string {
  const innerList = listHtml
    .replace(/^<(?:ul|ol)\b[^>]*>/i, '')
    .replace(/<\/(?:ul|ol)\s*>$/i, '');
  const liBlocks = extractBalancedTopLevelBlocks(innerList, 'li');
  const lines: string[] = [];
  let idx = 1;
  for (const li of liBlocks) {
    const innerLi = li.full.replace(/^<li\b[^>]*>/i, '').replace(/<\/li\s*>$/i, '');
    const text = decodeHtmlAndTagsToMarkdownInline(innerLi)
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .join(' ');
    if (text) {
      lines.push(ordered ? `${idx}. ${text}` : `- ${text}`);
      idx += 1;
    }
  }
  return lines.join('\n');
}

export async function convertHtmlToLectureContent(
  html: string,
  options?: { extractFigures?: boolean }
): Promise<{ text: string; figures: LectureMaterialFigure[] }> {
  const extractFigs = options?.extractFigures ?? true;
  const figures: LectureMaterialFigure[] = [];
  let totalFigChars = 0;
  let figCounter = 0;

  let working = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '');

  // Replace images first with unique figure tokens
  const imgMatches: Array<{ full: string; replacement: string }> = [];
  const imgRe = /<img\b([^>]*)>/gi;
  let imgMatch: RegExpExecArray | null;
  while ((imgMatch = imgRe.exec(working)) !== null) {
    const attrs = imgMatch[1];
    const srcMatch = /\bsrc=["']([^"']+)["']/i.exec(attrs);
    const altMatch = /\balt=["']([^"']*)["']/i.exec(attrs);
    const rawSrc = srcMatch ? decodeXmlEntities(srcMatch[1]).trim() : '';
    const altText = altMatch ? decodeXmlEntities(altMatch[1]).trim() : '';

    let replacement = '';
    if (rawSrc.startsWith('data:image/')) {
      if (extractFigs && figures.length < MAX_FIGURES_PER_MATERIAL) {
        const encoded = await encodeDataUrlString(rawSrc);
        if (encoded && totalFigChars + encoded.length <= MAX_TOTAL_FIGURE_DATA_URL_CHARS) {
          figCounter += 1;
          totalFigChars += encoded.length;
          const figId = `fig_doc_${figCounter}`;
          const caption = altText || `Figure ${figCounter}`;
          figures.push({
            id: figId,
            caption,
            dataUrl: encoded,
          });
          replacement = `\n\n![${caption}](fig:${figId})\n\n`;
        }
      }
    } else if (/^https?:\/\//i.test(rawSrc)) {
      replacement = `\n\n![${altText || 'Lecture Figure'}](${rawSrc})\n\n`;
    }
    imgMatches.push({ full: imgMatch[0], replacement });
  }
  for (const item of imgMatches) {
    working = working.replace(item.full, item.replacement);
  }

  // Replace tables with fenced placeholders so inner <p> / <ul> don't get rewritten separately
  const placeholders: Array<{ token: string; markdown: string }> = [];
  const addPlaceholder = (markdown: string): string => {
    const token = `__LECTURE_BLOCK_${placeholders.length}__`;
    placeholders.push({ token, markdown });
    return `\n\n${token}\n\n`;
  };

  // Preformatted code blocks
  working = working.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_, inner) => {
    const codeText = decodeXmlEntities(inner.replace(/<[^>]+>/g, '')).trim();
    return codeText ? addPlaceholder(`\`\`\`\n${codeText}\n\`\`\``) : '';
  });

  // Tables (balanced outer tables)
  const tableBlocks = extractBalancedTopLevelBlocks(working, 'table');
  if (tableBlocks.length > 0) {
    let rebuilt = '';
    let lastIdx = 0;
    for (const tb of tableBlocks) {
      rebuilt += working.slice(lastIdx, tb.start);
      const mdTable = convertHtmlTableToMarkdown(tb.full);
      rebuilt += mdTable ? addPlaceholder(mdTable) : '\n';
      lastIdx = tb.end;
    }
    rebuilt += working.slice(lastIdx);
    working = rebuilt;
  }

  // Lists (ul / ol)
  for (const listTag of ['ul', 'ol'] as const) {
    const blocks = extractBalancedTopLevelBlocks(working, listTag);
    if (blocks.length > 0) {
      let rebuilt = '';
      let lastIdx = 0;
      for (const blk of blocks) {
        rebuilt += working.slice(lastIdx, blk.start);
        const mdList = convertHtmlListToMarkdown(blk.full, listTag === 'ol');
        rebuilt += mdList ? addPlaceholder(mdList) : '\n';
        lastIdx = blk.end;
      }
      rebuilt += working.slice(lastIdx);
      working = rebuilt;
    }
  }

  // Headings
  working = working.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, levelStr, inner) => {
    const level = Math.min(4, Math.max(1, Number.parseInt(levelStr, 10) || 2));
    const headingText = decodeHtmlAndTagsToMarkdownInline(inner).replace(/\s+/g, ' ').trim();
    if (!headingText) return '';
    return `\n\n${'#'.repeat(level)} ${headingText}\n\n`;
  });

  // Paragraphs, blockquotes, and divs
  working = working
    .replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, inner) => {
      const txt = decodeHtmlAndTagsToMarkdownInline(inner).trim();
      return txt ? `\n\n> ${txt.replace(/\n+/g, '\n> ')}\n\n` : '';
    })
    .replace(/<p\b[^>]*>([\s\S]*?)<\/p>/gi, (_, inner) => {
      const txt = decodeHtmlAndTagsToMarkdownInline(inner).trim();
      return txt ? `\n\n${txt}\n\n` : '\n';
    })
    .replace(/<\/?(?:div|section|article|header|footer|main|figure|figcaption|tbody|thead|tr|td|th)\b[^>]*>/gi, '\n');

  // Decode any leftover inline markup outside paragraphs
  working = decodeHtmlAndTagsToMarkdownInline(working);

  // Restore structured placeholders (tables, lists, code)
  for (const ph of placeholders) {
    working = working.replace(ph.token, ph.markdown);
  }

  const finalText = working
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { text: finalText, figures };
}

export async function convertRichHtmlPasteToMarkdown(html: string): Promise<string | null> {
  if (!html || !/<(?:table|strong|b|em|i|u|ul|ol|h[1-6]|pre)\b/i.test(html)) {
    return null;
  }
  const result = await convertHtmlToLectureContent(html, { extractFigures: false });
  return result.text || null;
}

function resolveZipRelativePath(baseDir: string, target: string): string {
  const cleaned = target.replace(/^\/+/, '');
  if (cleaned.startsWith('ppt/') || cleaned.startsWith('word/')) {
    return cleaned;
  }
  const baseParts = baseDir.split('/').filter(Boolean);
  const relParts = cleaned.split('/').filter(Boolean);
  const stack = [...baseParts];
  for (const part of relParts) {
    if (part === '.') continue;
    if (part === '..') {
      stack.pop();
    } else {
      stack.push(part);
    }
  }
  return stack.join('/');
}

interface SlideRunSegment {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
}

function formatSlideRunSegments(segments: SlideRunSegment[]): string {
  // Coalesce adjacent runs sharing exact formatting
  const merged: SlideRunSegment[] = [];
  for (const seg of segments) {
    if (!seg.text) continue;
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.bold === seg.bold &&
      prev.italic === seg.italic &&
      prev.underline === seg.underline
    ) {
      prev.text += seg.text;
    } else {
      merged.push({ ...seg });
    }
  }

  return merged
    .map((seg) => {
      let out = seg.text;
      if (seg.underline) out = wrapInlineStyle(out, '<u>', '</u>');
      if (seg.italic) out = wrapInlineStyle(out, '*');
      if (seg.bold) out = wrapInlineStyle(out, '**');
      return out;
    })
    .join('')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function extractFormattedParagraphLine(pBody: string, allowBullets = true): {
  text: string;
  isOrdered: boolean;
  isBullet: boolean;
} {
  const pPrMatch = /<a:pPr\b[^>]*>([\s\S]*?)<\/a:pPr>/.exec(pBody);
  const pPrInner = pPrMatch ? pPrMatch[1] : '';
  const hasBuNone = /<a:buNone\b/i.test(pPrInner);
  const isOrdered = allowBullets && !hasBuNone && /<a:buAutoNum\b/i.test(pPrInner);
  const isBullet = allowBullets && !hasBuNone && !isOrdered && /<a:buChar\b/i.test(pPrInner);

  const segments: SlideRunSegment[] = [];
  const tokenRe = /<a:r\b[^>]*>([\s\S]*?)<\/a:r>|<a:fld\b[^>]*>([\s\S]*?)<\/a:fld>|<a:br\b[^>]*\/?>/gi;
  let match: RegExpExecArray | null;
  let matchedRun = false;

  while ((match = tokenRe.exec(pBody)) !== null) {
    matchedRun = true;
    const runXml = match[1] ?? match[2];
    if (!runXml) {
      segments.push({ text: ' ', bold: false, italic: false, underline: false });
      continue;
    }
    const rPrMatch = /<a:rPr\b([^>]*)(?:\/>|>[\s\S]*?<\/a:rPr>)/.exec(runXml);
    const rPrAttrs = rPrMatch ? rPrMatch[1] : '';
    const bold = /\bb=["'](?:1|true)["']/i.test(rPrAttrs);
    const italic = /\bi=["'](?:1|true)["']/i.test(rPrAttrs);
    const underline = /\bu=["'](?!none\b)[^"']+["']/i.test(rPrAttrs);

    const tMatches: string[] = [];
    const tRe = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g;
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRe.exec(runXml)) !== null) {
      const decoded = decodeXmlEntities(tMatch[1]);
      if (decoded) tMatches.push(decoded);
    }
    const text = tMatches.join('');
    if (text) {
      segments.push({ text, bold, italic, underline });
    }
  }

  if (!matchedRun) {
    const tMatches: string[] = [];
    const tRe = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g;
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRe.exec(pBody)) !== null) {
      const decoded = decodeXmlEntities(tMatch[1]);
      if (decoded) tMatches.push(decoded);
    }
    const plain = tMatches.join('').replace(/\s+/g, ' ').trim();
    return { text: plain, isOrdered, isBullet };
  }

  return { text: formatSlideRunSegments(segments), isOrdered, isBullet };
}

function extractParagraphTextFromSlideXml(xml: string): string {
  const paragraphs: string[] = [];
  const pRegex = /<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g;
  let pMatch: RegExpExecArray | null;
  let orderedCounter = 1;

  while ((pMatch = pRegex.exec(xml)) !== null) {
    const { text, isOrdered, isBullet } = extractFormattedParagraphLine(pMatch[1], true);
    if (!text) {
      orderedCounter = 1;
      continue;
    }
    if (isOrdered) {
      paragraphs.push(`${orderedCounter}. ${text}`);
      orderedCounter += 1;
    } else if (isBullet && !/^(?:[-*•▪◦●]|\d+[.)])\s/.test(text)) {
      orderedCounter = 1;
      paragraphs.push(`- ${text}`);
    } else {
      orderedCounter = 1;
      paragraphs.push(text);
    }
  }

  if (paragraphs.length > 0) {
    return paragraphs.join('\n');
  }

  const fallback: string[] = [];
  const tRegex = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g;
  let tMatch: RegExpExecArray | null;
  while ((tMatch = tRegex.exec(xml)) !== null) {
    const decoded = decodeXmlEntities(tMatch[1]).trim();
    if (decoded) fallback.push(decoded);
  }
  return fallback.join(' ').trim();
}

function extractMarkdownTableFromPptxTable(tblXml: string): string {
  const rows: string[][] = [];
  const trRe = /<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/g;
  let trMatch: RegExpExecArray | null;

  while ((trMatch = trRe.exec(tblXml)) !== null) {
    const trInner = trMatch[1];
    const rowCells: string[] = [];
    const tcRe = /<a:tc\b[^>]*>([\s\S]*?)<\/a:tc>/g;
    let tcMatch: RegExpExecArray | null;

    while ((tcMatch = tcRe.exec(trInner)) !== null) {
      const tcInner = tcMatch[1];
      const cellLines: string[] = [];
      const pRe = /<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g;
      let pMatch: RegExpExecArray | null;
      while ((pMatch = pRe.exec(tcInner)) !== null) {
        const { text } = extractFormattedParagraphLine(pMatch[1], false);
        if (text) cellLines.push(text);
      }
      rowCells.push(cellLines.join(' / '));
    }
    if (rowCells.length > 0) {
      rows.push(rowCells);
    }
  }

  return formatMarkdownTable(rows);
}

function extractChartContentFromXml(chartXml: string): string {
  const parts: string[] = [];
  const titleMatch = /<c:title\b[^>]*>([\s\S]*?)<\/c:title>/i.exec(chartXml);
  if (titleMatch) {
    const titleText = extractParagraphTextFromSlideXml(titleMatch[1]).replace(/\n+/g, ' ').trim();
    if (titleText) parts.push(`**${titleText}**`);
  }

  const seriesRe = /<c:ser\b[^>]*>([\s\S]*?)<\/c:ser>/gi;
  const seriesData: Array<{ name: string; categories: string[]; values: string[] }> = [];
  let serMatch: RegExpExecArray | null;
  while ((serMatch = seriesRe.exec(chartXml)) !== null) {
    const serInner = serMatch[1];
    const nameMatch = /<c:tx\b[^>]*>([\s\S]*?)<\/c:tx>/i.exec(serInner);
    const seriesName = nameMatch
      ? extractParagraphTextFromSlideXml(nameMatch[1]).replace(/\n+/g, ' ').trim() ||
        decodeXmlEntities(/<c:v>([\s\S]*?)<\/c:v>/i.exec(nameMatch[1])?.[1] || '').trim()
      : '';

    const categories: string[] = [];
    const catMatch = /<c:cat\b[^>]*>([\s\S]*?)<\/c:cat>/i.exec(serInner);
    if (catMatch) {
      const ptRe = /<c:pt\b[^>]*>\s*<c:v>([\s\S]*?)<\/c:v>\s*<\/c:pt>/gi;
      let ptM: RegExpExecArray | null;
      while ((ptM = ptRe.exec(catMatch[1])) !== null) {
        categories.push(decodeXmlEntities(ptM[1]).trim());
      }
    }

    const values: string[] = [];
    const valMatch = /<c:val\b[^>]*>([\s\S]*?)<\/c:val>/i.exec(serInner);
    if (valMatch) {
      const ptRe = /<c:pt\b[^>]*>\s*<c:v>([\s\S]*?)<\/c:v>\s*<\/c:pt>/gi;
      let ptM: RegExpExecArray | null;
      while ((ptM = ptRe.exec(valMatch[1])) !== null) {
        values.push(decodeXmlEntities(ptM[1]).trim());
      }
    }

    if (categories.length > 0 || values.length > 0) {
      seriesData.push({
        name: seriesName || `Series ${seriesData.length + 1}`,
        categories,
        values,
      });
    }
  }

  if (seriesData.length > 0) {
    const maxLen = Math.max(...seriesData.map((s) => Math.max(s.categories.length, s.values.length)));
    if (maxLen > 0) {
      const headers = ['Category', ...seriesData.map((s) => s.name)];
      const tableRows: string[][] = [headers];
      const baseCats = seriesData.find((s) => s.categories.length > 0)?.categories || [];
      for (let i = 0; i < maxLen; i += 1) {
        tableRows.push([
          baseCats[i] || `Item ${i + 1}`,
          ...seriesData.map((s) => s.values[i] || ''),
        ]);
      }
      const md = formatMarkdownTable(tableRows);
      if (md) parts.push(md);
    }
  }

  if (parts.length === 0) {
    return extractParagraphTextFromSlideXml(chartXml);
  }
  return parts.join('\n\n');
}

interface SlideRelMaps {
  imageByRid: Map<string, string>;
  diagramByRid: Map<string, string>;
  chartByRid: Map<string, string>;
  allImagePaths: string[];
}

async function parsePptxSlideRels(zip: JSZip, slideIndex: number): Promise<SlideRelMaps> {
  const imageByRid = new Map<string, string>();
  const diagramByRid = new Map<string, string>();
  const chartByRid = new Map<string, string>();
  const allImagePaths: string[] = [];

  const relsPath = `ppt/slides/_rels/slide${slideIndex}.xml.rels`;
  const relsFile = zip.files[relsPath];
  if (!relsFile) {
    return { imageByRid, diagramByRid, chartByRid, allImagePaths };
  }

  const relsXml = await relsFile.async('text');
  const relRe = /<Relationship\b[^>]*>/gi;
  let relMatch: RegExpExecArray | null;
  while ((relMatch = relRe.exec(relsXml)) !== null) {
    const tag = relMatch[0];
    const idMatch = /\bId=["']([^"']+)["']/i.exec(tag);
    const targetMatch = /\bTarget=["']([^"']+)["']/i.exec(tag);
    if (!targetMatch) continue;
    const resolved = resolveZipRelativePath('ppt/slides', targetMatch[1]);
    const rId = idMatch ? idMatch[1] : '';

    if (/relationships\/image/i.test(tag)) {
      if (rId) imageByRid.set(rId, resolved);
      if (!allImagePaths.includes(resolved)) allImagePaths.push(resolved);
    } else if (/relationships\/diagramData/i.test(tag) || /\/diagrams\/data\d+\.xml$/i.test(resolved)) {
      if (rId) diagramByRid.set(rId, resolved);
    } else if (/relationships\/chart/i.test(tag) || /\/charts\/chart\d+\.xml$/i.test(resolved)) {
      if (rId) chartByRid.set(rId, resolved);
    }
  }

  return { imageByRid, diagramByRid, chartByRid, allImagePaths };
}

export async function extractPptxContentAndFigures(
  buffer: ArrayBuffer | Uint8Array
): Promise<{ text: string; figures: LectureMaterialFigure[] }> {
  const zip = await JSZip.loadAsync(buffer);
  const slideEntries = Object.keys(zip.files)
    .map((path) => {
      const match = /^ppt\/slides\/slide(\d+)\.xml$/i.exec(path);
      return match ? { path, index: Number.parseInt(match[1], 10) } : null;
    })
    .filter((entry): entry is { path: string; index: number } => Boolean(entry))
    .sort((a, b) => a.index - b.index);

  // 1. Parse all slide relationships and image frequencies
  const relsBySlide = new Map<number, SlideRelMaps>();
  const mediaSlideFrequency = new Map<string, number>();

  for (const slide of slideEntries) {
    const relMaps = await parsePptxSlideRels(zip, slide.index);
    relsBySlide.set(slide.index, relMaps);
    for (const imgPath of relMaps.allImagePaths) {
      mediaSlideFrequency.set(imgPath, (mediaSlideFrequency.get(imgPath) || 0) + 1);
    }
  }

  // 2. Extract slide-linked images (skipping repeated master/template logos)
  const figures: LectureMaterialFigure[] = [];
  const figBySlideAndMedia = new Map<string, LectureMaterialFigure>();
  const seenMediaPaths = new Set<string>();
  let totalFigChars = 0;

  for (const slide of slideEntries) {
    const relMaps = relsBySlide.get(slide.index);
    if (!relMaps) continue;
    for (const mediaPath of relMaps.allImagePaths) {
      if (figures.length >= MAX_FIGURES_PER_MATERIAL) break;
      if (slideEntries.length >= 5 && (mediaSlideFrequency.get(mediaPath) || 0) >= 4) {
        continue;
      }
      if (seenMediaPaths.has(mediaPath)) continue;

      const mediaFile = zip.files[mediaPath];
      const mime = mimeTypeFromImagePath(mediaPath);
      if (!mediaFile || !mime) continue;

      const bytes = await mediaFile.async('uint8array');
      const dataUrl = await encodeFigureDataUrl(bytes, mime);
      if (!dataUrl) continue;
      if (totalFigChars + dataUrl.length > MAX_TOTAL_FIGURE_DATA_URL_CHARS) break;

      seenMediaPaths.add(mediaPath);
      totalFigChars += dataUrl.length;
      const fig: LectureMaterialFigure = {
        id: `fig_s${slide.index}_${figures.length + 1}`,
        slideNumber: slide.index,
        caption: `Figure ${figures.length + 1} (Slide ${slide.index})`,
        dataUrl,
      };
      figures.push(fig);
      figBySlideAndMedia.set(`${slide.index}::${mediaPath}`, fig);
    }
  }

  // Also capture any SmartArt drawing images not already added
  for (const relsPath of Object.keys(zip.files).filter((p) => /^ppt\/diagrams\/_rels\/drawing\d+\.xml\.rels$/i.test(p)).sort()) {
    if (figures.length >= MAX_FIGURES_PER_MATERIAL) break;
    const xml = await zip.files[relsPath].async('text');
    const targetRe = /<Relationship\b[^>]*relationships\/image[^>]*Target=["']([^"']+)["'][^>]*>/gi;
    let m: RegExpExecArray | null;
    while ((m = targetRe.exec(xml)) !== null) {
      if (figures.length >= MAX_FIGURES_PER_MATERIAL) break;
      const mediaPath = resolveZipRelativePath('ppt/diagrams', m[1]);
      if (seenMediaPaths.has(mediaPath)) continue;
      const mediaFile = zip.files[mediaPath];
      const mime = mimeTypeFromImagePath(mediaPath);
      if (!mediaFile || !mime) continue;
      const bytes = await mediaFile.async('uint8array');
      const dataUrl = await encodeFigureDataUrl(bytes, mime);
      if (!dataUrl) continue;
      if (totalFigChars + dataUrl.length > MAX_TOTAL_FIGURE_DATA_URL_CHARS) break;
      seenMediaPaths.add(mediaPath);
      totalFigChars += dataUrl.length;
      figures.push({
        id: `fig_dgm_${figures.length + 1}`,
        caption: `Figure ${figures.length + 1} (Diagram)`,
        dataUrl,
      });
    }
  }

  // 3. Parse speaker notes
  const notesByIndex = new Map<number, string>();
  for (const path of Object.keys(zip.files)) {
    const match = /^ppt\/notesSlides\/notesSlide(\d+)\.xml$/i.exec(path);
    if (!match) continue;
    const notesIdx = Number.parseInt(match[1], 10);
    const notesXml = await zip.files[path].async('text');
    const noteText = extractParagraphTextFromSlideXml(notesXml)
      .split('\n')
      .filter((line) => line.trim() && !/^\d+$/.test(line.trim()))
      .join('\n')
      .trim();
    if (noteText) {
      notesByIndex.set(notesIdx, noteText);
    }
  }

  // 4. Extract slide text, tables, inline figures, and slide-linked diagrams/charts in order
  const consumedExtraXmlPaths = new Set<string>();
  const sections: string[] = [];

  for (const entry of slideEntries) {
    const rawXml = await zip.files[entry.path].async('text');
    const xml = stripTagBlocks(rawXml, 'mc:Fallback');
    const relMaps = relsBySlide.get(entry.index);
    const blockItems: Array<{ offset: number; content: string }> = [];

    // Tables (<a:tbl>)
    const tableBlocks = extractBalancedTopLevelBlocks(xml, 'a:tbl');
    const insideTable = (offset: number) =>
      tableBlocks.some((tb) => offset >= tb.start && offset < tb.end);

    for (const tb of tableBlocks) {
      const mdTable = extractMarkdownTableFromPptxTable(tb.full);
      if (mdTable) {
        blockItems.push({ offset: tb.start, content: mdTable });
      }
    }

    // Text bodies (<p:txBody>) outside tables
    const txBodyRe = /<p:txBody\b[^>]*>([\s\S]*?)<\/p:txBody>/gi;
    let txMatch: RegExpExecArray | null;
    while ((txMatch = txBodyRe.exec(xml)) !== null) {
      if (insideTable(txMatch.index)) continue;
      const bodyText = extractParagraphTextFromSlideXml(txMatch[1]);
      if (bodyText) {
        blockItems.push({ offset: txMatch.index, content: bodyText });
      }
    }

    // Inline slide images (<p:pic>)
    const picRe = /<p:pic\b[^>]*>([\s\S]*?)<\/p:pic>/gi;
    let picMatch: RegExpExecArray | null;
    const emittedFigIdsOnSlide = new Set<string>();
    while ((picMatch = picRe.exec(xml)) !== null) {
      const blipMatch = /<a:blip\b[^>]*\br:embed=["']([^"']+)["']/i.exec(picMatch[1]);
      if (!blipMatch || !relMaps) continue;
      const mediaPath = relMaps.imageByRid.get(blipMatch[1]);
      if (!mediaPath) continue;
      const fig = figBySlideAndMedia.get(`${entry.index}::${mediaPath}`);
      if (fig && !emittedFigIdsOnSlide.has(fig.id)) {
        emittedFigIdsOnSlide.add(fig.id);
        blockItems.push({ offset: picMatch.index, content: `![${fig.caption}](fig:${fig.id})` });
      }
    }

    // Slide-linked SmartArt (<dgm:relIds r:dm="rId..."/>)
    const dgmRe = /<dgm:relIds\b[^>]*\br:dm=["']([^"']+)["']/gi;
    let dgmMatch: RegExpExecArray | null;
    while ((dgmMatch = dgmRe.exec(xml)) !== null) {
      const dgmPath = relMaps?.diagramByRid.get(dgmMatch[1]);
      if (!dgmPath || !zip.files[dgmPath]) continue;
      consumedExtraXmlPaths.add(dgmPath);
      const dgmXml = await zip.files[dgmPath].async('text');
      const dgmText = extractParagraphTextFromSlideXml(dgmXml);
      if (dgmText) {
        blockItems.push({ offset: dgmMatch.index, content: dgmText });
      }
    }

    // Slide-linked Charts (<c:chart r:id="rId..."/>)
    const chartRe = /<c:chart\b[^>]*\br:id=["']([^"']+)["']/gi;
    let chartMatch: RegExpExecArray | null;
    while ((chartMatch = chartRe.exec(xml)) !== null) {
      const chartPath = relMaps?.chartByRid.get(chartMatch[1]);
      if (!chartPath || !zip.files[chartPath]) continue;
      consumedExtraXmlPaths.add(chartPath);
      const chartXml = await zip.files[chartPath].async('text');
      const chartContent = extractChartContentFromXml(chartXml);
      if (chartContent) {
        blockItems.push({ offset: chartMatch.index, content: chartContent });
      }
    }

    blockItems.sort((a, b) => a.offset - b.offset);
    const parts = blockItems.map((b) => b.content).filter(Boolean);

    // Fallback if slide XML had paragraphs outside <p:txBody> (e.g. non-standard shapes)
    if (parts.length === 0) {
      const fallbackSlideText = extractParagraphTextFromSlideXml(xml);
      if (fallbackSlideText) parts.push(fallbackSlideText);
    }

    const noteText = notesByIndex.get(entry.index);
    if (noteText) parts.push(`Speaker Notes: ${noteText}`);

    if (parts.length > 0) {
      sections.push(`--- Slide ${entry.index} ---\n${parts.join('\n\n')}`);
    }
  }

  // Capture any unlinked SmartArt diagrams and embedded charts
  const extraDiagramPaths = Object.keys(zip.files)
    .filter((p) => /^ppt\/(diagrams\/data|charts\/chart)\d+\.xml$/i.test(p) && !consumedExtraXmlPaths.has(p))
    .sort();
  const extraTextParts: string[] = [];
  for (const path of extraDiagramPaths) {
    const xml = await zip.files[path].async('text');
    const content = /charts\/chart/i.test(path)
      ? extractChartContentFromXml(xml)
      : extractParagraphTextFromSlideXml(xml);
    if (content) {
      extraTextParts.push(content);
    }
  }
  if (extraTextParts.length > 0) {
    sections.push(`--- Diagrams & Charts ---\n${extraTextParts.join('\n\n')}`);
  }

  return {
    text: sections.join('\n\n').trim(),
    figures,
  };
}

export async function extractTextFromPptxBuffer(buffer: ArrayBuffer | Uint8Array): Promise<string> {
  const { text } = await extractPptxContentAndFigures(buffer);
  return text;
}

export async function extractFiguresFromPptxBuffer(
  buffer: ArrayBuffer | Uint8Array
): Promise<LectureMaterialFigure[]> {
  const { figures } = await extractPptxContentAndFigures(buffer);
  return figures;
}

function stripTagBlocks(xml: string, tagName: string): string {
  const blocks = extractBalancedTopLevelBlocks(xml, tagName);
  if (blocks.length === 0) return xml;
  let out = '';
  let cursor = 0;
  for (const blk of blocks) {
    out += xml.slice(cursor, blk.start);
    cursor = blk.end;
  }
  out += xml.slice(cursor);
  return out;
}

interface DocxRunFlags {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
}

interface DocxStyleDef {
  basedOn?: string;
  headingLevel?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
}

function parseDocxToggleProp(xml: string, prop: string): boolean | undefined {
  const re = new RegExp(`<w:${prop}\\b([^>]*)(?:/>|>[\\s\\S]*?</w:${prop}>)`, 'i');
  const m = re.exec(xml);
  if (!m) return undefined;
  const valM = /\bw:val=["']([^"']+)["']/i.exec(m[1] || '');
  if (!valM) return true;
  const v = valM[1].toLowerCase();
  return !(v === '0' || v === 'false' || v === 'off');
}

function parseDocxUnderlineProp(xml: string): boolean | undefined {
  const m = /<w:u\b([^>]*)(?:\/>|>[\s\S]*?<\/w:u>)/i.exec(xml);
  if (!m) return undefined;
  const valM = /\bw:val=["']([^"']+)["']/i.exec(m[1] || '');
  if (!valM) return true;
  return valM[1].toLowerCase() !== 'none';
}

function inferHeadingLevelFromStyleName(name: string, styleId: string): number | undefined {
  const combined = `${name} ${styleId}`.trim().toLowerCase();
  if (/^title$/i.test(name.trim()) || /^title$/i.test(styleId.trim())) {
    return 1;
  }
  if (/^subtitle$/i.test(name.trim()) || /^subtitle$/i.test(styleId.trim())) {
    return 2;
  }
  const match = /\bheading\s*([1-6])\b/i.exec(combined) || /^h([1-6])$/i.exec(styleId.trim());
  if (match) {
    return Math.min(4, Math.max(1, Number.parseInt(match[1], 10) || 2));
  }
  return undefined;
}

function parseDocxStylesXml(stylesXml: string): Map<string, DocxStyleDef> {
  const map = new Map<string, DocxStyleDef>();
  const styleBlocks = extractBalancedTopLevelBlocks(stylesXml, 'w:style');

  for (const blk of styleBlocks) {
    const openTag = /^<w:style\b([^>]*)>/i.exec(blk.full)?.[1] || '';
    const idMatch = /\bw:styleId=["']([^"']+)["']/i.exec(openTag);
    if (!idMatch) continue;
    const styleId = idMatch[1];

    const nameMatch = /<w:name\b[^>]*\bw:val=["']([^"']+)["']/i.exec(blk.full);
    const basedOnMatch = /<w:basedOn\b[^>]*\bw:val=["']([^"']+)["']/i.exec(blk.full);
    const pPrBlocks = extractBalancedTopLevelBlocks(blk.full, 'w:pPr');
    const rPrBlocks = extractBalancedTopLevelBlocks(blk.full, 'w:rPr');
    const pPrXml = pPrBlocks.map((b) => b.full).join('');
    const rPrXml = rPrBlocks.map((b) => b.full).join('');

    let headingLevel = inferHeadingLevelFromStyleName(nameMatch?.[1] || '', styleId);
    const outlineMatch = /<w:outlineLvl\b[^>]*\bw:val=["'](\d+)["']/i.exec(pPrXml);
    if (outlineMatch) {
      const lvl = Number.parseInt(outlineMatch[1], 10) + 1;
      if (lvl >= 1 && lvl <= 6) {
        headingLevel = Math.min(4, lvl);
      }
    }

    map.set(styleId, {
      basedOn: basedOnMatch?.[1],
      headingLevel,
      bold: parseDocxToggleProp(rPrXml, 'b') ?? parseDocxToggleProp(rPrXml, 'bCs'),
      italic: parseDocxToggleProp(rPrXml, 'i') ?? parseDocxToggleProp(rPrXml, 'iCs'),
      underline: parseDocxUnderlineProp(rPrXml),
      strike: parseDocxToggleProp(rPrXml, 'strike') ?? parseDocxToggleProp(rPrXml, 'dstrike'),
    });
  }

  return map;
}

function resolveDocxStyle(
  styleId: string | undefined,
  stylesMap: Map<string, DocxStyleDef>
): { headingLevel?: number; flags: DocxRunFlags } {
  const chain: DocxStyleDef[] = [];
  const visited = new Set<string>();
  let curId = styleId;

  while (curId && !visited.has(curId) && chain.length < 10) {
    visited.add(curId);
    const def = stylesMap.get(curId);
    if (!def) break;
    chain.unshift(def);
    curId = def.basedOn;
  }

  let headingLevel: number | undefined;
  const flags: DocxRunFlags = { bold: false, italic: false, underline: false, strike: false };
  for (const def of chain) {
    if (def.headingLevel !== undefined) headingLevel = def.headingLevel;
    if (def.bold !== undefined) flags.bold = def.bold;
    if (def.italic !== undefined) flags.italic = def.italic;
    if (def.underline !== undefined) flags.underline = def.underline;
    if (def.strike !== undefined) flags.strike = def.strike;
  }

  if (headingLevel === undefined && styleId) {
    headingLevel = inferHeadingLevelFromStyleName('', styleId);
  }

  return { headingLevel, flags };
}

function parseDocxNumberingXml(numberingXml: string): (numId: string, ilvl: number) => 'bullet' | 'ordered' | null {
  const abstractFormats = new Map<string, Map<number, 'bullet' | 'ordered'>>();
  const abstractBlocks = extractBalancedTopLevelBlocks(numberingXml, 'w:abstractNum');

  for (const blk of abstractBlocks) {
    const absId = /\bw:abstractNumId=["']([^"']+)["']/i.exec(blk.full)?.[1];
    if (!absId) continue;
    const lvlMap = new Map<number, 'bullet' | 'ordered'>();
    const lvlBlocks = extractBalancedTopLevelBlocks(blk.full, 'w:lvl');
    for (const lvlBlk of lvlBlocks) {
      const ilvlStr = /\bw:ilvl=["'](\d+)["']/i.exec(lvlBlk.full)?.[1];
      const ilvl = ilvlStr ? Number.parseInt(ilvlStr, 10) : 0;
      const numFmt = /<w:numFmt\b[^>]*\bw:val=["']([^"']+)["']/i.exec(lvlBlk.full)?.[1]?.toLowerCase();
      if (!numFmt || numFmt === 'none') continue;
      lvlMap.set(ilvl, numFmt === 'bullet' ? 'bullet' : 'ordered');
    }
    abstractFormats.set(absId, lvlMap);
  }

  const numToAbstract = new Map<string, string>();
  const numBlocks = extractBalancedTopLevelBlocks(numberingXml, 'w:num');
  for (const blk of numBlocks) {
    const numId = /\bw:numId=["']([^"']+)["']/i.exec(blk.full)?.[1];
    const absId = /<w:abstractNumId\b[^>]*\bw:val=["']([^"']+)["']/i.exec(blk.full)?.[1];
    if (numId && absId) {
      numToAbstract.set(numId, absId);
    }
  }

  return (numId: string, ilvl: number) => {
    const absId = numToAbstract.get(numId);
    if (!absId) return null;
    const lvlMap = abstractFormats.get(absId);
    if (!lvlMap) return null;
    return lvlMap.get(ilvl) ?? lvlMap.get(0) ?? null;
  };
}

interface DocxSegment {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
}

function formatDocxSegments(segments: DocxSegment[]): string {
  const merged: DocxSegment[] = [];
  for (const seg of segments) {
    if (!seg.text) continue;
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.bold === seg.bold &&
      prev.italic === seg.italic &&
      prev.underline === seg.underline &&
      prev.strike === seg.strike
    ) {
      prev.text += seg.text;
    } else {
      merged.push({ ...seg });
    }
  }

  return merged
    .map((seg) => {
      let out = seg.text;
      if (seg.underline) out = wrapInlineStyle(out, '<u>', '</u>');
      if (seg.strike) out = wrapInlineStyle(out, '~~');
      if (seg.italic) out = wrapInlineStyle(out, '*');
      if (seg.bold) out = wrapInlineStyle(out, '**');
      return out;
    })
    .join('')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function unwrapOuterBoldForHeading(text: string): string {
  const trimmed = text.trim();
  if (
    trimmed.startsWith('**') &&
    trimmed.endsWith('**') &&
    trimmed.indexOf('**', 2) === trimmed.length - 2
  ) {
    return trimmed.slice(2, -2).trim();
  }
  return trimmed;
}

async function extractDocxFromXmlZip(
  buffer: ArrayBuffer | Uint8Array
): Promise<{ text: string; figures: LectureMaterialFigure[] } | null> {
  try {
    const zip = await JSZip.loadAsync(buffer);
    const docFile = zip.files['word/document.xml'];
    if (!docFile) return null;

    const rawDocXml = await docFile.async('text');
    const cleanDocXml = stripTagBlocks(rawDocXml, 'mc:Fallback');
    const bodyMatch = /<w:body\b[^>]*>([\s\S]*)<\/w:body>/i.exec(cleanDocXml);
    const bodyXml = bodyMatch ? bodyMatch[1] : cleanDocXml;

    // 1. Relationships (document.xml.rels) for image embeds
    const imageByRid = new Map<string, string>();
    const relsFile = zip.files['word/_rels/document.xml.rels'];
    if (relsFile) {
      const relsXml = await relsFile.async('text');
      const relRe = /<Relationship\b[^>]*>/gi;
      let relM: RegExpExecArray | null;
      while ((relM = relRe.exec(relsXml)) !== null) {
        const tag = relM[0];
        if (!/relationships\/image/i.test(tag)) continue;
        const idM = /\bId=["']([^"']+)["']/i.exec(tag);
        const targetM = /\bTarget=["']([^"']+)["']/i.exec(tag);
        if (idM && targetM) {
          imageByRid.set(idM[1], resolveZipRelativePath('word', targetM[1]));
        }
      }
    }

    // 2. Styles & numbering definitions
    const stylesFile = zip.files['word/styles.xml'];
    const stylesMap = stylesFile
      ? parseDocxStylesXml(await stylesFile.async('text'))
      : new Map<string, DocxStyleDef>();

    const numberingFile = zip.files['word/numbering.xml'];
    const resolveNumFormat = numberingFile
      ? parseDocxNumberingXml(await numberingFile.async('text'))
      : () => null;

    // 3. Figure extraction helper indexed by resolved media path
    const figures: LectureMaterialFigure[] = [];
    const figByMediaPath = new Map<string, LectureMaterialFigure>();
    let totalFigChars = 0;

    const ensureFigureForRid = async (rId: string): Promise<LectureMaterialFigure | null> => {
      const mediaPath = imageByRid.get(rId);
      if (!mediaPath) return null;
      const existing = figByMediaPath.get(mediaPath);
      if (existing) return existing;
      if (figures.length >= MAX_FIGURES_PER_MATERIAL) return null;

      const mediaFile = zip.files[mediaPath];
      const mime = mimeTypeFromImagePath(mediaPath);
      if (!mediaFile || !mime) return null;

      const bytes = await mediaFile.async('uint8array');
      const dataUrl = await encodeFigureDataUrl(bytes, mime);
      if (!dataUrl) return null;
      if (totalFigChars + dataUrl.length > MAX_TOTAL_FIGURE_DATA_URL_CHARS) return null;

      totalFigChars += dataUrl.length;
      const fig: LectureMaterialFigure = {
        id: `fig_doc_${figures.length + 1}`,
        caption: `Figure ${figures.length + 1}`,
        dataUrl,
      };
      figures.push(fig);
      figByMediaPath.set(mediaPath, fig);
      return fig;
    };

    const collectEmbeddedRids = (xmlChunk: string): string[] => {
      const rids: string[] = [];
      const blipRe = /<a:blip\b[^>]*\br:(?:embed|link)=["']([^"']+)["']/gi;
      let m: RegExpExecArray | null;
      while ((m = blipRe.exec(xmlChunk)) !== null) {
        if (!rids.includes(m[1])) rids.push(m[1]);
      }
      const vmlRe = /<v:imagedata\b[^>]*\br:id=["']([^"']+)["']/gi;
      while ((m = vmlRe.exec(xmlChunk)) !== null) {
        if (!rids.includes(m[1])) rids.push(m[1]);
      }
      return rids;
    };

    type ParsedItem =
      | { kind: 'heading' | 'paragraph' | 'table' | 'image'; text: string }
      | { kind: 'list_bullet' | 'list_ordered'; text: string };

    const parseParagraphBlock = async (
      pFullXml: string,
      inTableCell: boolean
    ): Promise<ParsedItem[]> => {
      const out: ParsedItem[] = [];
      const inner = pFullXml.replace(/^<w:p\b[^>]*>/i, '').replace(/<\/w:p\s*>$/i, '');

      // Extract any nested textboxes (Word shapes/diagrams) first so nested paragraphs don't mix with outer runs
      const txbxBlocks = extractBalancedTopLevelBlocks(inner, 'w:txbxContent');
      const rids = collectEmbeddedRids(inner);
      const mainInner = stripTagBlocks(inner, 'w:txbxContent');

      const pPrBlocks = extractBalancedTopLevelBlocks(mainInner, 'w:pPr');
      const pPrXml = pPrBlocks[0]?.full || '';
      const pStyleId = /<w:pStyle\b[^>]*\bw:val=["']([^"']+)["']/i.exec(pPrXml)?.[1];
      const resolvedStyle = resolveDocxStyle(pStyleId, stylesMap);

      let headingLevel = inTableCell ? undefined : resolvedStyle.headingLevel;
      if (!inTableCell) {
        const directOutline = /<w:outlineLvl\b[^>]*\bw:val=["'](\d+)["']/i.exec(pPrXml);
        if (directOutline) {
          const lvl = Number.parseInt(directOutline[1], 10) + 1;
          if (lvl >= 1 && lvl <= 6) headingLevel = Math.min(4, lvl);
        }
      }

      const pPrRPrXml = extractBalancedTopLevelBlocks(pPrXml, 'w:rPr')[0]?.full || '';
      const pBaseFlags: DocxRunFlags = {
        bold: parseDocxToggleProp(pPrRPrXml, 'b') ?? parseDocxToggleProp(pPrRPrXml, 'bCs') ?? resolvedStyle.flags.bold,
        italic: parseDocxToggleProp(pPrRPrXml, 'i') ?? parseDocxToggleProp(pPrRPrXml, 'iCs') ?? resolvedStyle.flags.italic,
        underline: parseDocxUnderlineProp(pPrRPrXml) ?? resolvedStyle.flags.underline,
        strike:
          parseDocxToggleProp(pPrRPrXml, 'strike') ??
          parseDocxToggleProp(pPrRPrXml, 'dstrike') ??
          resolvedStyle.flags.strike,
      };

      let listType: 'bullet' | 'ordered' | null = null;
      const numPrXml = extractBalancedTopLevelBlocks(pPrXml, 'w:numPr')[0]?.full || '';
      if (numPrXml) {
        const numId = /<w:numId\b[^>]*\bw:val=["']([^"']+)["']/i.exec(numPrXml)?.[1];
        const ilvlStr = /<w:ilvl\b[^>]*\bw:val=["'](\d+)["']/i.exec(numPrXml)?.[1];
        const ilvl = ilvlStr ? Number.parseInt(ilvlStr, 10) : 0;
        if (numId && numId !== '0') {
          listType = resolveNumFormat(numId, ilvl) || 'bullet';
        }
      }

      // Extract runs outside w:pPr and strip tracked deletions (<w:del>)
      const contentOnlyXml = stripTagBlocks(stripTagBlocks(mainInner, 'w:pPr'), 'w:del');
      const runBlocks = extractBalancedTopLevelBlocks(contentOnlyXml, 'w:r');
      const segments: DocxSegment[] = [];

      for (const rBlk of runBlocks) {
        const rInner = rBlk.full.replace(/^<w:r\b[^>]*>/i, '').replace(/<\/w:r\s*>$/i, '');
        const rPrXml = extractBalancedTopLevelBlocks(rInner, 'w:rPr')[0]?.full || '';
        const charStyleId = /<w:rStyle\b[^>]*\bw:val=["']([^"']+)["']/i.exec(rPrXml)?.[1];
        const charStyleFlags = charStyleId ? resolveDocxStyle(charStyleId, stylesMap).flags : undefined;

        const runFlags: DocxRunFlags = {
          bold:
            parseDocxToggleProp(rPrXml, 'b') ??
            parseDocxToggleProp(rPrXml, 'bCs') ??
            charStyleFlags?.bold ??
            pBaseFlags.bold,
          italic:
            parseDocxToggleProp(rPrXml, 'i') ??
            parseDocxToggleProp(rPrXml, 'iCs') ??
            charStyleFlags?.italic ??
            pBaseFlags.italic,
          underline: parseDocxUnderlineProp(rPrXml) ?? charStyleFlags?.underline ?? pBaseFlags.underline,
          strike:
            parseDocxToggleProp(rPrXml, 'strike') ??
            parseDocxToggleProp(rPrXml, 'dstrike') ??
            charStyleFlags?.strike ??
            pBaseFlags.strike,
        };

        const rNoProps = stripTagBlocks(rInner, 'w:rPr');
        const tokenRe = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:(tab|br|cr)\b[^>]*\/?>/gi;
        let tM: RegExpExecArray | null;
        while ((tM = tokenRe.exec(rNoProps)) !== null) {
          if (tM[1] !== undefined) {
            const txt = decodeXmlEntities(tM[1]);
            if (txt) segments.push({ text: txt, ...runFlags });
          } else if (tM[2]) {
            const tagKind = tM[2].toLowerCase();
            segments.push({
              text: tagKind === 'br' && !inTableCell ? '\n' : ' ',
              ...runFlags,
            });
          }
        }
      }

      const formattedLine = formatDocxSegments(segments);
      if (formattedLine) {
        if (headingLevel && !listType) {
          out.push({
            kind: 'heading',
            text: `${'#'.repeat(headingLevel)} ${unwrapOuterBoldForHeading(formattedLine)}`,
          });
        } else if (listType === 'bullet' && !inTableCell) {
          const cleanBullet = formattedLine.replace(/^(?:[-*•▪◦●]\s+)/, '');
          out.push({ kind: 'list_bullet', text: `- ${cleanBullet}` });
        } else if (listType === 'ordered' && !inTableCell) {
          out.push({ kind: 'list_ordered', text: formattedLine });
        } else {
          out.push({ kind: 'paragraph', text: formattedLine });
        }
      }

      // Emit embedded images from drawings / VML in this paragraph
      for (const rId of rids) {
        const fig = await ensureFigureForRid(rId);
        if (fig) {
          out.push({ kind: 'image', text: `![${fig.caption}](fig:${fig.id})` });
        }
      }

      // Emit nested diagram / callout textbox paragraphs cleanly
      for (const tb of txbxBlocks) {
        const nestedPs = extractBalancedTopLevelBlocks(tb.full, 'w:p');
        for (const np of nestedPs) {
          const nestedItems = await parseParagraphBlock(np.full, inTableCell);
          out.push(...nestedItems);
        }
      }

      return out;
    };

    const parseTableBlock = async (tblFullXml: string): Promise<ParsedItem[]> => {
      const trBlocks = extractBalancedTopLevelBlocks(tblFullXml, 'w:tr');
      const tableRows: string[][] = [];
      const trailingImages: ParsedItem[] = [];

      for (const tr of trBlocks) {
        const tcBlocks = extractBalancedTopLevelBlocks(tr.full, 'w:tc');
        const rowCells: string[] = [];

        for (const tc of tcBlocks) {
          const tcPrXml = extractBalancedTopLevelBlocks(tc.full, 'w:tcPr')[0]?.full || '';
          const spanM = /<w:gridSpan\b[^>]*\bw:val=["'](\d+)["']/i.exec(tcPrXml);
          const span = spanM ? Math.min(8, Math.max(1, Number.parseInt(spanM[1], 10))) : 1;

          const tcNoNestedTables = stripTagBlocks(tc.full, 'w:tbl');
          const cellPs = extractBalancedTopLevelBlocks(tcNoNestedTables, 'w:p');
          const cellTexts: string[] = [];
          for (const cp of cellPs) {
            const items = await parseParagraphBlock(cp.full, true);
            for (const it of items) {
              if (it.kind === 'image') {
                trailingImages.push(it);
              } else if (it.text) {
                cellTexts.push(it.text);
              }
            }
          }
          rowCells.push(cellTexts.join(' / '));
          for (let s = 1; s < span; s += 1) {
            rowCells.push('');
          }
        }

        if (rowCells.some((c) => c.length > 0)) {
          tableRows.push(rowCells);
        }
      }

      const items: ParsedItem[] = [];
      const mdTable = formatMarkdownTable(tableRows);
      if (mdTable) {
        items.push({ kind: 'table', text: mdTable });
      }
      items.push(...trailingImages);
      return items;
    };

    // Walk top-level <w:p> and <w:tbl> in document order
    const topTables = extractBalancedTopLevelBlocks(bodyXml, 'w:tbl');
    const insideTopTable = (offset: number) =>
      topTables.some((tb) => offset >= tb.start && offset < tb.end);
    const topParagraphs = extractBalancedTopLevelBlocks(bodyXml, 'w:p').filter(
      (p) => !insideTopTable(p.start)
    );

    const orderedNodes = [
      ...topTables.map((tb) => ({ type: 'tbl' as const, start: tb.start, full: tb.full })),
      ...topParagraphs.map((p) => ({ type: 'p' as const, start: p.start, full: p.full })),
    ].sort((a, b) => a.start - b.start);

    const parsedItems: ParsedItem[] = [];
    for (const node of orderedNodes) {
      if (node.type === 'tbl') {
        parsedItems.push(...(await parseTableBlock(node.full)));
      } else {
        parsedItems.push(...(await parseParagraphBlock(node.full, false)));
      }
    }

    // Group ordered list counters and join blocks cleanly
    const chunks: string[] = [];
    let orderedCounter = 1;
    let currentListBuffer: string[] = [];
    let currentListKind: 'list_bullet' | 'list_ordered' | null = null;

    const flushList = () => {
      if (currentListBuffer.length > 0) {
        chunks.push(currentListBuffer.join('\n'));
        currentListBuffer = [];
        currentListKind = null;
      }
    };

    for (const item of parsedItems) {
      if (item.kind === 'list_bullet') {
        orderedCounter = 1;
        if (currentListKind !== 'list_bullet') {
          flushList();
          currentListKind = 'list_bullet';
        }
        currentListBuffer.push(item.text);
      } else if (item.kind === 'list_ordered') {
        if (currentListKind !== 'list_ordered') {
          flushList();
          currentListKind = 'list_ordered';
          orderedCounter = 1;
        }
        const alreadyNumbered = /^\d+[.)]\s/.test(item.text);
        const line = alreadyNumbered ? item.text : `${orderedCounter}. ${item.text}`;
        orderedCounter += 1;
        currentListBuffer.push(line);
      } else {
        orderedCounter = 1;
        flushList();
        chunks.push(item.text);
      }
    }
    flushList();

    // Also include any leftover word/media/* images referenced only inside diagrams/shapes if any weren't already added
    const mediaPaths = Object.keys(zip.files)
      .filter((p) => /^word\/media\/.+$/i.test(p) && Boolean(mimeTypeFromImagePath(p)))
      .sort();
    for (const mediaPath of mediaPaths) {
      if (figByMediaPath.has(mediaPath)) continue;
      if (figures.length >= MAX_FIGURES_PER_MATERIAL) break;
      const mediaFile = zip.files[mediaPath];
      const mime = mimeTypeFromImagePath(mediaPath);
      if (!mediaFile || !mime) continue;
      const bytes = await mediaFile.async('uint8array');
      const dataUrl = await encodeFigureDataUrl(bytes, mime);
      if (!dataUrl) continue;
      if (totalFigChars + dataUrl.length > MAX_TOTAL_FIGURE_DATA_URL_CHARS) break;
      totalFigChars += dataUrl.length;
      const fig: LectureMaterialFigure = {
        id: `fig_doc_${figures.length + 1}`,
        caption: `Figure ${figures.length + 1}`,
        dataUrl,
      };
      figures.push(fig);
      figByMediaPath.set(mediaPath, fig);
      chunks.push(`![${fig.caption}](fig:${fig.id})`);
    }

    const finalText = chunks.join('\n\n').trim();
    return { text: finalText, figures };
  } catch {
    return null;
  }
}

export async function extractDocxContentAndFigures(
  buffer: ArrayBuffer | Uint8Array
): Promise<{ text: string; figures: LectureMaterialFigure[] }> {
  // Primary: direct OOXML parser works identically in browser & Node tests,
  // preserving inherited heading/bold/italic/underline/strike styles, lists, tables, diagrams, and inline figures.
  const directResult = await extractDocxFromXmlZip(buffer);
  if (directResult && (directResult.text || directResult.figures.length > 0)) {
    return directResult;
  }

  // Fallback: mammoth
  const mammothModule = await import('mammoth');
  type MammothInput = { arrayBuffer: ArrayBuffer } | { buffer: Buffer };
  type MammothApi = {
    convertToHtml?: (
      input: MammothInput,
      options?: Record<string, unknown>
    ) => Promise<{ value: string }>;
    extractRawText: (input: MammothInput) => Promise<{ value: string }>;
  };
  const mammothApi =
    (mammothModule as unknown as { default?: MammothApi }).default ||
    (mammothModule as unknown as MammothApi);

  const ab: ArrayBuffer =
    buffer instanceof ArrayBuffer
      ? buffer
      : buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
  const mammothInput: MammothInput =
    typeof document === 'undefined' && typeof Buffer !== 'undefined'
      ? { buffer: Buffer.from(ab) }
      : { arrayBuffer: ab };

  if (typeof mammothApi.convertToHtml === 'function') {
    try {
      const htmlResult = await mammothApi.convertToHtml(mammothInput, {
        styleMap: ['u => u', 'strike => s'],
      });
      if (htmlResult?.value) {
        const converted = await convertHtmlToLectureContent(htmlResult.value, {
          extractFigures: true,
        });
        if (converted.text || converted.figures.length > 0) {
          const figures =
            converted.figures.length > 0
              ? converted.figures
              : await extractFiguresFromDocxBuffer(buffer);
          return {
            text: converted.text,
            figures,
          };
        }
      }
    } catch {
      // Fall back to extractRawText + zip figure scan below
    }
  }

  const rawResult = await mammothApi.extractRawText(mammothInput);
  const figures = await extractFiguresFromDocxBuffer(buffer);
  return {
    text: (rawResult?.value || '').trim(),
    figures,
  };
}

export async function extractTextFromDocxBuffer(buffer: ArrayBuffer | Uint8Array): Promise<string> {
  const { text } = await extractDocxContentAndFigures(buffer);
  return text;
}

export async function extractFiguresFromDocxBuffer(
  buffer: ArrayBuffer | Uint8Array
): Promise<LectureMaterialFigure[]> {
  try {
    const zip = await JSZip.loadAsync(buffer);
    const mediaPaths = Object.keys(zip.files)
      .filter((p) => /^word\/media\/.+$/i.test(p) && Boolean(mimeTypeFromImagePath(p)))
      .sort();

    const figures: LectureMaterialFigure[] = [];
    let totalChars = 0;
    for (const mediaPath of mediaPaths) {
      if (figures.length >= MAX_FIGURES_PER_MATERIAL) break;
      const mediaFile = zip.files[mediaPath];
      const mime = mimeTypeFromImagePath(mediaPath);
      if (!mediaFile || !mime) continue;
      const bytes = await mediaFile.async('uint8array');
      const dataUrl = await encodeFigureDataUrl(bytes, mime);
      if (!dataUrl) continue;
      if (totalChars + dataUrl.length > MAX_TOTAL_FIGURE_DATA_URL_CHARS) break;
      totalChars += dataUrl.length;
      figures.push({
        id: `fig_doc_${figures.length + 1}`,
        caption: `Figure ${figures.length + 1}`,
        dataUrl,
      });
    }
    return figures;
  } catch {
    return [];
  }
}

interface PdfTextSpan {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
  bold: boolean;
  italic: boolean;
}

interface PdfRow {
  y: number;
  height: number;
  spans: PdfTextSpan[];
}

function renderPdfRowSpans(spans: PdfTextSpan[]): string {
  const sorted = [...spans].sort((a, b) => a.x - b.x);
  const segs: SlideRunSegment[] = [];

  for (let i = 0; i < sorted.length; i += 1) {
    const sp = sorted[i];
    const prev = sorted[i - 1];
    if (prev) {
      const gap = sp.x - (prev.x + prev.width);
      if (gap > Math.max(2, sp.height * 0.18)) {
        segs.push({ text: ' ', bold: false, italic: false, underline: false });
      }
    }
    segs.push({
      text: sp.str,
      bold: sp.bold,
      italic: sp.italic,
      underline: false,
    });
  }

  return formatSlideRunSegments(segs);
}

function splitRowIntoPdfColumnCells(row: PdfRow): Array<{ xStart: number; text: string }> {
  const sorted = [...row.spans].sort((a, b) => a.x - b.x);
  if (sorted.length === 0) return [];
  const gapThreshold = Math.max(14, (row.height || 10) * 1.45);
  const groups: PdfTextSpan[][] = [[sorted[0]]];

  for (let i = 1; i < sorted.length; i += 1) {
    const curr = sorted[i];
    const prev = sorted[i - 1];
    const gap = curr.x - (prev.x + Math.max(0, prev.width));
    if (gap > gapThreshold) {
      groups.push([curr]);
    } else {
      groups[groups.length - 1].push(curr);
    }
  }

  return groups
    .map((g) => ({
      xStart: g[0].x,
      text: renderPdfRowSpans(g),
    }))
    .filter((c) => c.text.length > 0);
}

function formatPdfRowsWithTables(rows: PdfRow[]): string {
  if (rows.length === 0) return '';

  const analyzed = rows.map((row) => ({
    row,
    cells: splitRowIntoPdfColumnCells(row),
  }));

  const outBlocks: string[] = [];
  let i = 0;

  while (i < analyzed.length) {
    const cur = analyzed[i];
    // Try starting a table block if current row has >= 2 distinct columns (and <= 8)
    if (cur.cells.length >= 2 && cur.cells.length <= 8) {
      // Cluster consecutive multi-column rows that share column alignment
      let j = i + 1;
      const colAnchors = cur.cells.map((c) => c.xStart);

      while (j < analyzed.length) {
        const next = analyzed[j];
        const yDiff = Math.abs(analyzed[j - 1].row.y - next.row.y);
        const maxRowGap = Math.max(28, (cur.row.height || 12) * 2.6);
        if (yDiff > maxRowGap || next.cells.length < 2 || next.cells.length > 8) {
          break;
        }
        // Check that at least 2 cells align close to existing column anchors
        const alignedCount = next.cells.filter((nc) =>
          colAnchors.some((ax) => Math.abs(ax - nc.xStart) <= 28)
        ).length;
        if (alignedCount < 2) {
          break;
        }
        for (const nc of next.cells) {
          if (!colAnchors.some((ax) => Math.abs(ax - nc.xStart) <= 28)) {
            colAnchors.push(nc.xStart);
          }
        }
        j += 1;
      }

      const rowCount = j - i;
      if (rowCount >= 2 && colAnchors.length >= 2 && colAnchors.length <= 8) {
        const sortedAnchors = [...colAnchors].sort((a, b) => a - b);
        const tableRows: string[][] = [];
        for (let r = i; r < j; r += 1) {
          const gridRow = Array.from({ length: sortedAnchors.length }, () => '');
          for (const cell of analyzed[r].cells) {
            let bestCol = 0;
            let bestDist = Infinity;
            for (let c = 0; c < sortedAnchors.length; c += 1) {
              const d = Math.abs(sortedAnchors[c] - cell.xStart);
              if (d < bestDist) {
                bestDist = d;
                bestCol = c;
              }
            }
            gridRow[bestCol] = gridRow[bestCol] ? `${gridRow[bestCol]} ${cell.text}` : cell.text;
          }
          tableRows.push(gridRow);
        }
        const mdTable = formatMarkdownTable(tableRows);
        if (mdTable) {
          outBlocks.push(mdTable);
          i = j;
          continue;
        }
      }
    }

    const line = renderPdfRowSpans(cur.row.spans);
    if (line) {
      outBlocks.push(line);
    }
    i += 1;
  }

  return outBlocks.join('\n').trim();
}

function pdfImageObjToDataUrl(imgObj: unknown): Promise<string | null> {
  if (!imgObj || typeof imgObj !== 'object' || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  const obj = imgObj as {
    bitmap?: ImageBitmap;
    width?: number;
    height?: number;
    data?: Uint8ClampedArray | Uint8Array;
    kind?: number;
  };
  const width = obj.width || obj.bitmap?.width || 0;
  const height = obj.height || obj.bitmap?.height || 0;
  if (width < 48 || height < 48) {
    return Promise.resolve(null);
  }

  const maxW = 920;
  const scale = width > maxW ? maxW / width : 1;
  const outW = Math.max(1, Math.round(width * scale));
  const outH = Math.max(1, Math.round(height * scale));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) return Promise.resolve(null);

  outCtx.fillStyle = '#FFFFFF';
  outCtx.fillRect(0, 0, outW, outH);

  if (obj.bitmap) {
    outCtx.drawImage(obj.bitmap, 0, 0, outW, outH);
    const dataUrl = compressCanvasToDataUrl(outCanvas, false);
    return Promise.resolve(dataUrl);
  }

  if (obj.data && width > 0 && height > 0) {
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = width;
    srcCanvas.height = height;
    const srcCtx = srcCanvas.getContext('2d');
    if (!srcCtx) return Promise.resolve(null);

    const imgData = srcCtx.createImageData(width, height);
    const src = obj.data;
    const dst = imgData.data;
    const pxCount = width * height;

    if (src.length === pxCount * 4) {
      dst.set(src);
    } else if (src.length === pxCount * 3) {
      for (let s = 0, d = 0; s < src.length; s += 3, d += 4) {
        dst[d] = src[s];
        dst[d + 1] = src[s + 1];
        dst[d + 2] = src[s + 2];
        dst[d + 3] = 255;
      }
    } else if (src.length === pxCount) {
      for (let s = 0, d = 0; s < src.length; s += 1, d += 4) {
        const g = src[s];
        dst[d] = g;
        dst[d + 1] = g;
        dst[d + 2] = g;
        dst[d + 3] = 255;
      }
    } else {
      return Promise.resolve(null);
    }

    srcCtx.putImageData(imgData, 0, 0);
    outCtx.drawImage(srcCanvas, 0, 0, outW, outH);
    const dataUrl = compressCanvasToDataUrl(outCanvas, false);
    return Promise.resolve(dataUrl);
  }

  return Promise.resolve(null);
}

export async function extractPdfContentAndFigures(
  buffer: ArrayBuffer
): Promise<{ text: string; figures: LectureMaterialFigure[] }> {
  const pdfjsLib = await import('pdfjs-dist');
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();

  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
  });
  const pdfDoc = await loadingTask.promise;
  const figures: LectureMaterialFigure[] = [];
  let totalFigChars = 0;

  try {
    const pages: string[] = [];
    const seenImageNames = new Map<string, number>();

    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum += 1) {
      const page = await pdfDoc.getPage(pageNum);
      const textContent = await page.getTextContent();
      const styles = (textContent.styles || {}) as Record<string, { fontFamily?: string }>;

      const rows: PdfRow[] = [];
      for (const rawItem of textContent.items) {
        if (!('str' in rawItem)) continue;
        const item = rawItem as {
          str: string;
          width?: number;
          height?: number;
          transform?: number[];
          fontName?: string;
        };
        if (!item.str) continue;
        const x = Array.isArray(item.transform) ? item.transform[4] || 0 : 0;
        const y = Array.isArray(item.transform) ? item.transform[5] || 0 : 0;
        const height =
          typeof item.height === 'number' && item.height > 0
            ? item.height
            : Array.isArray(item.transform)
            ? Math.abs(item.transform[0] || item.transform[3] || 11)
            : 11;
        const width = typeof item.width === 'number' ? item.width : item.str.length * (height * 0.48);

        const styleMeta = item.fontName ? styles[item.fontName] : undefined;
        const fontHint = `${item.fontName || ''} ${styleMeta?.fontFamily || ''}`;
        const bold = /\b(?:bold|black|heavy|semibold|demibold)\b|-bold/i.test(fontHint);
        const italic = /\b(?:italic|oblique|slant)\b|-italic/i.test(fontHint);

        const existingRow = rows.find((r) => Math.abs(r.y - y) <= 3.5);
        const span: PdfTextSpan = { str: item.str, x, y, width, height, bold, italic };
        if (existingRow) {
          existingRow.spans.push(span);
          existingRow.height = Math.max(existingRow.height, height);
        } else {
          rows.push({ y, height, spans: [span] });
        }
      }

      rows.sort((a, b) => b.y - a.y);
      let pageText = formatPdfRowsWithTables(rows);

      // Extract embedded raster images / vector diagrams when running in browser
      const pageFigureLines: string[] = [];
      if (
        typeof document !== 'undefined' &&
        figures.length < MAX_FIGURES_PER_MATERIAL &&
        totalFigChars < MAX_TOTAL_FIGURE_DATA_URL_CHARS
      ) {
        try {
          const OPS = pdfjsLib.OPS;
          const opList = await page.getOperatorList();
          const imageNames: string[] = [];
          let hasInlineImage = false;
          let vectorDrawOps = 0;

          for (let k = 0; k < opList.fnArray.length; k += 1) {
            const fn = opList.fnArray[k];
            if (fn === OPS.paintImageXObject || fn === OPS.paintImageMaskXObject) {
              const imgName = opList.argsArray[k]?.[0];
              if (typeof imgName === 'string' && !imageNames.includes(imgName)) {
                imageNames.push(imgName);
              }
            } else if (fn === OPS.paintInlineImageXObject) {
              hasInlineImage = true;
            } else if (
              fn === OPS.constructPath ||
              fn === OPS.stroke ||
              fn === OPS.fill ||
              fn === OPS.eoFill ||
              fn === OPS.fillStroke
            ) {
              vectorDrawOps += 1;
            }
          }

          let extractedDirectFromPage = 0;
          if (imageNames.length > 0 || hasInlineImage) {
            // Render once lightly so PDF.js populates page.objs, or read directly if present
            const pageViewport = page.getViewport({ scale: 1.0 });
            if (imageNames.length > 0) {
              // Ensure page.objs is populated
              const dummyCanvas = document.createElement('canvas');
              dummyCanvas.width = Math.max(1, Math.round(pageViewport.width * 0.5));
              dummyCanvas.height = Math.max(1, Math.round(pageViewport.height * 0.5));
              const dummyCtx = dummyCanvas.getContext('2d');
              if (dummyCtx) {
                const sv = page.getViewport({ scale: 0.5 });
                await page.render({ canvasContext: dummyCtx, viewport: sv, canvas: dummyCanvas }).promise;
              }
            }

            for (const imgName of imageNames) {
              if (figures.length >= MAX_FIGURES_PER_MATERIAL) break;
              const freq = (seenImageNames.get(imgName) || 0) + 1;
              seenImageNames.set(imgName, freq);
              if (pdfDoc.numPages >= 5 && freq >= 4) continue;

              const rawObj = page.objs.has(imgName)
                ? page.objs.get(imgName)
                : page.commonObjs.has(imgName)
                ? page.commonObjs.get(imgName)
                : null;
              const dataUrl = await pdfImageObjToDataUrl(rawObj);
              if (!dataUrl) continue;
              if (totalFigChars + dataUrl.length > MAX_TOTAL_FIGURE_DATA_URL_CHARS) break;

              totalFigChars += dataUrl.length;
              extractedDirectFromPage += 1;
              const fig: LectureMaterialFigure = {
                id: `fig_p${pageNum}_${figures.length + 1}`,
                pageNumber: pageNum,
                caption: `Figure ${figures.length + 1} (Page ${pageNum})`,
                dataUrl,
              };
              figures.push(fig);
              pageFigureLines.push(`![${fig.caption}](fig:${fig.id})`);
            }
          }

          // If page has complex vector diagram/chart paths (or inline/mask images that weren't directly extracted),
          // capture a crisp visual render of the page so diagrams & charts appear faithfully.
          const needsPageVisualFallback =
            (vectorDrawOps >= 24 && extractedDirectFromPage === 0) ||
            ((hasInlineImage || imageNames.length > 0) && extractedDirectFromPage === 0);

          if (
            needsPageVisualFallback &&
            figures.length < MAX_FIGURES_PER_MATERIAL &&
            totalFigChars < MAX_TOTAL_FIGURE_DATA_URL_CHARS
          ) {
            const baseVp = page.getViewport({ scale: 1.0 });
            const targetScale = Math.min(1.5, Math.max(0.85, 880 / Math.max(baseVp.width, 1)));
            const vp = page.getViewport({ scale: targetScale });
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(vp.width));
            canvas.height = Math.max(1, Math.round(vp.height));
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.fillStyle = '#FFFFFF';
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
              const pageDataUrl = compressCanvasToDataUrl(canvas, false);
              if (pageDataUrl && totalFigChars + pageDataUrl.length <= MAX_TOTAL_FIGURE_DATA_URL_CHARS) {
                totalFigChars += pageDataUrl.length;
                const fig: LectureMaterialFigure = {
                  id: `fig_p${pageNum}_vis_${figures.length + 1}`,
                  pageNumber: pageNum,
                  caption: `Page ${pageNum} Visual / Diagram`,
                  dataUrl: pageDataUrl,
                };
                figures.push(fig);
                pageFigureLines.push(`![${fig.caption}](fig:${fig.id})`);
              }
            }
          }
        } catch {
          // Non-fatal: continue returning extracted text even if PDF image extraction fails on a page
        }
      }

      const combinedPage = [pageText, ...pageFigureLines].filter(Boolean).join('\n\n').trim();
      if (combinedPage) {
        pages.push(`--- Page ${pageNum} ---\n${combinedPage}`);
      }
    }

    return {
      text: pages.join('\n\n').trim(),
      figures,
    };
  } finally {
    await loadingTask.destroy();
  }
}

export async function extractTextFromPdfBuffer(buffer: ArrayBuffer): Promise<string> {
  const { text } = await extractPdfContentAndFigures(buffer);
  return text;
}

export function extractTextFromSpreadsheetBuffer(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.byteLength > MAX_SPREADSHEET_BYTES) {
    throw new Error(
      `Spreadsheet exceeds the ${Math.round(MAX_SPREADSHEET_BYTES / (1024 * 1024))} MB maximum size limit.`
    );
  }
  const workbook = XLSX.read(buffer, {
    type: 'array',
    cellFormula: false,
    cellHTML: false,
    cellNF: false,
    cellStyles: false,
    sheetRows: MAX_SPREADSHEET_ROWS + 2,
  });
  if (workbook.SheetNames.length > MAX_SPREADSHEET_SHEETS) {
    throw new Error(`Workbook exceeds the ${MAX_SPREADSHEET_SHEETS}-sheet limit.`);
  }
  const sections: string[] = [];
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    for (const key of Object.keys(sheet)) {
      if (!isSafeObjectKey(key) || key.startsWith('!')) continue;
      const cell = sheet[key] as { f?: unknown } | undefined;
      if (cell && typeof cell === 'object' && 'f' in cell) {
        delete cell.f;
      }
    }
    const rawGrid = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: '',
      raw: false,
    });
    const rows = rawGrid
      .map((r) =>
        Array.isArray(r)
          ? r.slice(0, MAX_SPREADSHEET_COLS).map((cell) => sanitizeSpreadsheetCellValue(cell))
          : []
      )
      .filter((r) => r.some((cell) => cell.length > 0));
    if (rows.length === 0) continue;
    if (rows.length > MAX_SPREADSHEET_ROWS + 1) {
      throw new Error(
        `Sheet "${sheetName}" exceeds the ${MAX_SPREADSHEET_ROWS}-row limit.`
      );
    }

    const mdTable = formatMarkdownTable(rows);
    if (mdTable) {
      sections.push(`--- Sheet: ${sheetName} ---\n${mdTable}`);
    }
  }
  return sections.join('\n\n').trim();
}

export async function extractTextFromLectureFile(
  file: File,
  maxChars = DEFAULT_MAX_EXTRACTED_CHARS
): Promise<ExtractedLectureFileResult> {
  const fileSizeLabel = formatFileSizeLabel(file.size);
  const fileType = inferLectureFileType(file.name);
  const title = cleanFileTitle(file.name);
  const ext = file.name.split('.').pop()?.toLowerCase() || '';

  const isSpreadsheetExt = ext === 'xlsx' || ext === 'xls' || ext === 'csv';
  const maxBytes = isSpreadsheetExt ? MAX_SPREADSHEET_BYTES : MAX_LECTURE_FILE_BYTES;
  if (file.size > maxBytes) {
    return {
      ok: false,
      blockedBySecurity: true,
      fileName: file.name,
      title,
      fileType,
      fileSizeLabel,
      contentText: '',
      charCount: 0,
      warning: `File exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit for ${isSpreadsheetExt ? 'spreadsheets' : 'lecture materials'}.`,
    };
  }

  if (ext === 'doc' || ext === 'ppt') {
    return {
      ok: false,
      fileName: file.name,
      title,
      fileType,
      fileSizeLabel,
      contentText: '',
      charCount: 0,
      warning: `Legacy .${ext} binary files cannot be extracted directly in the browser. Please re-save as .${ext}x or text-based .pdf, or paste the lecture text manually.`,
    };
  }

  try {
    const rawBuffer = await file.arrayBuffer();
    const rawBytes = new Uint8Array(rawBuffer);
    const preScan = scanUploadedFileBuffer({
      fileName: file.name,
      mimeType: file.type || '',
      bytes: rawBytes,
      kind: isSpreadsheetExt ? 'spreadsheet' : ext === 'pdf' ? 'pdf' : 'lecture',
    });
    if (!preScan.ok) {
      return {
        ok: false,
        blockedBySecurity: true,
        fileName: file.name,
        title,
        fileType,
        fileSizeLabel,
        contentText: '',
        charCount: 0,
        warning: preScan.summary,
      };
    }

    let rawText = '';
    let figures: LectureMaterialFigure[] = [];
    if (ext === 'pdf') {
      const pdfRes = await extractPdfContentAndFigures(rawBuffer);
      rawText = pdfRes.text;
      figures = pdfRes.figures;
    } else if (ext === 'docx') {
      const docxRes = await extractDocxContentAndFigures(rawBuffer);
      rawText = docxRes.text;
      figures = docxRes.figures;
    } else if (ext === 'pptx') {
      const pptxRes = await extractPptxContentAndFigures(rawBuffer);
      rawText = pptxRes.text;
      figures = pptxRes.figures;
    } else if (ext === 'xlsx' || ext === 'xls') {
      rawText = extractTextFromSpreadsheetBuffer(rawBuffer);
    } else if (ext === 'html' || ext === 'htm') {
      const htmlText = new TextDecoder('utf-8').decode(rawBytes);
      const htmlRes = await convertHtmlToLectureContent(htmlText, { extractFigures: true });
      rawText = htmlRes.text;
      figures = htmlRes.figures;
    } else if (TEXT_EXTENSIONS.has(ext) || file.type.startsWith('text/')) {
      rawText = new TextDecoder('utf-8').decode(rawBytes);
    } else {
      return {
        ok: false,
        fileName: file.name,
        title,
        fileType,
        fileSizeLabel,
        contentText: '',
        charCount: 0,
        warning: `Unsupported file format (.${ext || 'unknown'}). Upload a .pdf, .docx, .pptx, .xlsx, .html, .txt, .md, or code file, or paste the lecture text manually.`,
      };
    }

    const postScanCtx =
      ext === 'csv'
        ? 'csv'
        : ext === 'xlsx' || ext === 'xls'
          ? 'spreadsheet'
          : ext === 'pdf'
            ? 'pdf'
            : ['py', 'java', 'c', 'cpp', 'h', 'hpp', 'ts', 'tsx', 'js', 'jsx', 'sql', 'json'].includes(ext)
              ? 'code'
              : 'document';
    const postFindings = scanTextForThreats(rawText, postScanCtx);
    if (postFindings.length > 0) {
      return {
        ok: false,
        blockedBySecurity: true,
        fileName: file.name,
        title,
        fileType,
        fileSizeLabel,
        contentText: '',
        charCount: 0,
        warning: `Upload blocked for security: ${postFindings[0].message}`,
      };
    }

    const { text, truncated } = normalizeExtractedText(rawText, maxChars);
    const hasUsableFigures = figures.length > 0;
    const finalText =
      text ||
      (hasUsableFigures
        ? figures.map((f) => `![${f.caption}](fig:${f.id})`).join('\n\n')
        : '');

    if (
      !finalText ||
      isBinaryGarbageText(finalText) ||
      (!hasUsableFigures && finalText.length < 40)
    ) {
      return {
        ok: false,
        fileName: file.name,
        title,
        fileType,
        fileSizeLabel,
        contentText: '',
        charCount: finalText.length,
        warning:
          ext === 'pdf'
            ? `No selectable text could be extracted from "${file.name}". It may be a scanned/image-only PDF. Please upload a text-based PDF/DOCX/PPTX or paste the lecture text manually.`
            : `No readable lecture text could be extracted from "${file.name}". Please check the file or paste the lecture text manually.`,
      };
    }

    return {
      ok: true,
      fileName: file.name,
      title,
      fileType,
      fileSizeLabel,
      contentText: finalText,
      charCount: finalText.length,
      truncated,
      figures: hasUsableFigures ? figures : undefined,
      warning: truncated
        ? `Extracted the first ${maxChars.toLocaleString()} characters from "${file.name}" for AI generation.`
        : undefined,
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Unable to parse document.';
    return {
      ok: false,
      fileName: file.name,
      title,
      fileType,
      fileSizeLabel,
      contentText: '',
      charCount: 0,
      warning: `Failed to read "${file.name}": ${detail}. If the file is password-protected or corrupted, unlock/re-export it or paste the lecture text manually.`,
    };
  }
}
