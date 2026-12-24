export interface FormattedDefinitionItem {
  term?: string;
  separator?: ':' | '';
  body: string;
  orderedPrefix?: string;
}

export type RichTextSegment =
  | { type: 'text'; text: string }
  | { type: 'bold'; children: RichTextSegment[] }
  | { type: 'italic'; children: RichTextSegment[] }
  | { type: 'underline'; children: RichTextSegment[] }
  | { type: 'strike'; children: RichTextSegment[] }
  | { type: 'code'; text: string }
  | { type: 'link'; label: string; href: string };

export type FormattedLectureBlock =
  | { type: 'subheading'; text: string }
  | { type: 'bullet_list'; items: FormattedDefinitionItem[] }
  | { type: 'ordered_list'; items: FormattedDefinitionItem[] }
  | { type: 'speaker_notes'; text: string }
  | { type: 'image'; caption: string; url: string }
  | {
      type: 'table';
      headers: string[];
      rows: string[][];
      alignments?: Array<'left' | 'center' | 'right'>;
    }
  | { type: 'code'; language?: string; code: string }
  | { type: 'paragraph'; text: string };

export interface ParsedLectureSection {
  kind: 'slide' | 'page' | 'sheet' | 'diagrams' | 'document';
  badgeLabel?: string;
  slideNumber?: number;
  pageNumber?: number;
  title?: string;
  blocks: FormattedLectureBlock[];
}

const SECTION_DELIMITER_RE =
  /^---\s*(?:(Slide)\s+(\d+)|(Page)\s+(\d+)|(Sheet):\s*(.+?)|(Diagrams\s*&\s*Charts))\s*---$/i;
const MARKDOWN_IMAGE_RE = /^!\[([^\]]*)\]\(([^)\s]+)\)$/;
const MARKDOWN_HEADING_RE = /^#{1,6}\s+(.+)$/;
const BULLET_PREFIX_RE = /^(?:[-*•▪◦●])\s+(.+)$/;
const ORDERED_PREFIX_RE = /^(\d+[.)])\s+(.+)$/;
const SPEAKER_NOTES_RE = /^Speaker Notes:\s*(.+)$/i;
const CODE_FENCE_OPEN_RE = /^```([a-zA-Z0-9_+-]*)\s*$/;
const CODE_FENCE_CLOSE_RE = /^```\s*$/;

const LOWERCASE_CONNECTORS = new Set([
  'a',
  'an',
  'and',
  'as',
  'at',
  'by',
  'for',
  'from',
  'in',
  'into',
  'of',
  'on',
  'or',
  'over',
  'per',
  'the',
  'to',
  'under',
  'via',
  'vs',
  'with',
]);

const IGNORED_URL_SCHEMES = new Set(['http', 'https', 'ftp', 'mailto', 'file', 'data', 'tel']);

function stripInlineFormattingForChecks(raw: string): string {
  return raw
    .replace(/<\/?u>/gi, '')
    .replace(/\*\*\*|\*\*|\*|~~|`/g, '')
    .trim();
}

function stripOuterBoldMarkers(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('**') && trimmed.endsWith('**') && trimmed.length > 4) {
    return trimmed.slice(2, -2).trim();
  }
  return trimmed;
}

function isTitleLikeTerm(rawTerm: string): boolean {
  const term = stripInlineFormattingForChecks(rawTerm);
  if (!term || term.length < 2 || term.length > 52) return false;
  if (/[.!?;()[\]{}|]/.test(term)) return false;
  if (IGNORED_URL_SCHEMES.has(term.toLowerCase())) return false;
  if (/^\d+$/.test(term)) return false;

  const words = term.split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 6) return false;

  const firstChar = words[0][0];
  if (!firstChar || !/[A-Z0-9]/.test(firstChar)) return false;

  let capitalizedCount = 0;
  let nonConnectorLowerCount = 0;
  for (let i = 0; i < words.length; i += 1) {
    const w = words[i];
    const cleanWord = w.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
    if (!cleanWord) continue;
    if (/^[A-Z0-9]/.test(cleanWord)) {
      capitalizedCount += 1;
    } else if (!LOWERCASE_CONNECTORS.has(cleanWord.toLowerCase())) {
      nonConnectorLowerCount += 1;
    }
  }

  if (capitalizedCount === 0) return false;
  if (words.length > 2 && nonConnectorLowerCount > 0) return false;
  if (words.length === 2 && nonConnectorLowerCount > 1) return false;
  return true;
}

interface ParentheticalSegment {
  term: string;
  parens: string;
  start: number;
  end: number;
}

function findMatchingParenEnd(text: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function splitParentheticalDefinitions(line: string): {
  leadIn?: string;
  items: FormattedDefinitionItem[];
} | null {
  const trimmed = line.trim();
  if (!trimmed.includes('(') || !trimmed.includes(')')) return null;

  let work = trimmed;
  let leadIn: string | undefined;
  const firstOpen = work.indexOf('(');
  const colonBeforeParen = work.slice(0, firstOpen).indexOf(':');
  if (colonBeforeParen > 0 && colonBeforeParen < 60) {
    const candidateLead = work.slice(0, colonBeforeParen + 1).trim();
    const afterLead = work.slice(colonBeforeParen + 1).trim();
    if (afterLead.includes('(') && isTitleLikeTerm(candidateLead.slice(0, -1))) {
      leadIn = candidateLead;
      work = afterLead;
    }
  }

  const segments: ParentheticalSegment[] = [];
  let cursor = 0;
  while (cursor < work.length) {
    while (cursor < work.length && /[\s,;•·]/.test(work[cursor])) {
      cursor += 1;
    }
    if (cursor >= work.length) break;

    const openIdx = work.indexOf('(', cursor);
    if (openIdx === -1) return null;

    const rawTerm = work.slice(cursor, openIdx).trim();
    if (!isTitleLikeTerm(rawTerm)) {
      return null;
    }

    const closeIdx = findMatchingParenEnd(work, openIdx);
    if (closeIdx === -1) return null;

    const parens = work.slice(openIdx, closeIdx + 1).trim();
    if (parens.length < 4) return null;

    segments.push({
      term: stripOuterBoldMarkers(rawTerm),
      parens,
      start: cursor,
      end: closeIdx + 1,
    });
    cursor = closeIdx + 1;
  }

  if (segments.length < 2) return null;

  return {
    leadIn,
    items: segments.map((seg) => ({
      term: seg.term,
      separator: '',
      body: seg.parens,
    })),
  };
}

interface ColonMarker {
  termStart: number;
  term: string;
  colonIdx: number;
}

function findColonDefinitionMarkers(line: string): ColonMarker[] {
  const markers: ColonMarker[] = [];
  for (let i = 0; i < line.length; i += 1) {
    if (line[i] !== ':') continue;
    const nextChar = line[i + 1] ?? '';
    if (nextChar === '/' || nextChar === '\\' || nextChar === '') continue;

    const searchStart = Math.max(0, i - 55);
    const leftSlice = line.slice(searchStart, i);

    let boundaryRel = -1;
    for (let j = leftSlice.length - 1; j >= 0; j -= 1) {
      const ch = leftSlice[j];
      if (
        ch === '.' ||
        ch === ';' ||
        ch === '!' ||
        ch === '?' ||
        ch === ')' ||
        ch === '—' ||
        ch === '–' ||
        ch === '\n'
      ) {
        boundaryRel = j + 1;
        break;
      }
    }

    const chunkStart = boundaryRel >= 0 ? searchStart + boundaryRel : searchStart;
    let candidate = line.slice(chunkStart, i).trimStart();
    let candidateStart = line.indexOf(candidate, chunkStart);
    if (candidateStart === -1) continue;

    if (!isTitleLikeTerm(candidate)) {
      const wordsWithOffsets: Array<{ word: string; offset: number }> = [];
      const wordRe = /\S+/g;
      let wm: RegExpExecArray | null;
      while ((wm = wordRe.exec(candidate)) !== null) {
        wordsWithOffsets.push({ word: wm[0], offset: candidateStart + wm.index });
      }
      let matchedShort: { term: string; start: number } | null = null;
      for (let count = Math.min(5, wordsWithOffsets.length); count >= 1; count -= 1) {
        const sliceStartOffset = wordsWithOffsets[wordsWithOffsets.length - count].offset;
        const subTerm = line.slice(sliceStartOffset, i).trim();
        if (isTitleLikeTerm(subTerm)) {
          if (sliceStartOffset === 0 || /[\s.;!?)—–]/.test(line[sliceStartOffset - 1])) {
            matchedShort = { term: subTerm, start: sliceStartOffset };
            break;
          }
        }
      }
      if (!matchedShort) continue;
      candidate = matchedShort.term;
      candidateStart = matchedShort.start;
    }

    if (/^\d+$/.test(stripInlineFormattingForChecks(candidate)) && /^\d/.test(nextChar)) continue;

    markers.push({
      termStart: candidateStart,
      term: stripOuterBoldMarkers(candidate.trim()),
      colonIdx: i,
    });
  }

  return markers.filter((m, idx) => idx === 0 || m.termStart >= markers[idx - 1].colonIdx + 1);
}

function splitColonDefinitions(line: string): {
  leadIn?: string;
  items: FormattedDefinitionItem[];
} | null {
  const markers = findColonDefinitionMarkers(line);
  if (markers.length < 2) return null;

  const items: FormattedDefinitionItem[] = [];
  let leadIn: string | undefined;

  const prefix = line.slice(0, markers[0].termStart).trim();
  if (prefix) {
    leadIn = prefix;
  }

  for (let i = 0; i < markers.length; i += 1) {
    const current = markers[i];
    const nextStart = i + 1 < markers.length ? markers[i + 1].termStart : line.length;
    const body = line.slice(current.colonIdx + 1, nextStart).trim();
    if (!body) {
      if (i === 0 && !leadIn) {
        leadIn = `${current.term}:`;
        continue;
      }
    }
    items.push({
      term: current.term,
      separator: ':',
      body,
    });
  }

  if (items.length < 2) return null;
  return { leadIn, items };
}

function parseSingleTermExplanation(line: string): FormattedDefinitionItem | null {
  const colonIdx = line.indexOf(':');
  if (colonIdx <= 0 || colonIdx > 60) return null;
  if (line[colonIdx + 1] === '/' || line[colonIdx + 1] === '\\') return null;

  const rawTerm = line.slice(0, colonIdx).trim();
  let body = line.slice(colonIdx + 1).trim();
  // Handle `**Term:** body` where closing `**` sits right after `:`
  let cleanedTerm = rawTerm;
  if (cleanedTerm.startsWith('**') && !cleanedTerm.endsWith('**') && body.startsWith('**')) {
    cleanedTerm = cleanedTerm.slice(2).trim();
    body = body.slice(2).trim();
  } else {
    cleanedTerm = stripOuterBoldMarkers(cleanedTerm);
  }

  if (!body) return null;
  if (!isTitleLikeTerm(cleanedTerm)) return null;
  if (/^\d+$/.test(stripInlineFormattingForChecks(cleanedTerm)) && /^\d/.test(body)) return null;

  return { term: cleanedTerm, separator: ':', body };
}

function splitLineIntoItemsOrText(rawLine: string): {
  leadIn?: string;
  items?: FormattedDefinitionItem[];
  singleDefinition?: FormattedDefinitionItem;
} {
  const parenSplit = splitParentheticalDefinitions(rawLine);
  if (parenSplit) {
    return { leadIn: parenSplit.leadIn, items: parenSplit.items };
  }

  const colonSplit = splitColonDefinitions(rawLine);
  if (colonSplit) {
    return { leadIn: colonSplit.leadIn, items: colonSplit.items };
  }

  const singleDef = parseSingleTermExplanation(rawLine);
  if (singleDef) {
    return { singleDefinition: singleDef };
  }

  return {};
}

function splitPipeTableRow(line: string): string[] {
  let work = line.trim();
  if (work.startsWith('|')) work = work.slice(1);
  if (work.endsWith('|') && !work.endsWith('\\|')) work = work.slice(0, -1);

  const cells: string[] = [];
  let current = '';
  for (let i = 0; i < work.length; i += 1) {
    if (work[i] === '\\' && work[i + 1] === '|') {
      current += '|';
      i += 1;
    } else if (work[i] === '|') {
      cells.push(current.trim());
      current = '';
    } else {
      current += work[i];
    }
  }
  cells.push(current.trim());
  return cells;
}

function parseTableSeparatorRow(line: string): Array<'left' | 'center' | 'right'> | null {
  if (!line.includes('-') || !line.includes('|')) return null;
  const cells = splitPipeTableRow(line);
  if (cells.length === 0) return null;
  const alignments: Array<'left' | 'center' | 'right'> = [];
  for (const cell of cells) {
    const trimmed = cell.trim();
    if (!/^:?-{2,}:?$/.test(trimmed)) {
      return null;
    }
    if (trimmed.startsWith(':') && trimmed.endsWith(':')) {
      alignments.push('center');
    } else if (trimmed.endsWith(':')) {
      alignments.push('right');
    } else {
      alignments.push('left');
    }
  }
  return alignments;
}

function tryConsumeMarkdownTable(lines: string[], startIndex: number): {
  nextIndex: number;
  block: Extract<FormattedLectureBlock, { type: 'table' }>;
} | null {
  if (startIndex + 1 >= lines.length) return null;
  const headerLine = lines[startIndex].trim();
  const sepLine = lines[startIndex + 1].trim();
  if (!headerLine.includes('|')) return null;

  const alignments = parseTableSeparatorRow(sepLine);
  if (!alignments) return null;

  const headers = splitPipeTableRow(headerLine);
  const colCount = Math.max(headers.length, alignments.length);
  if (colCount < 1) return null;

  const normalizedHeaders = Array.from({ length: colCount }, (_, idx) => headers[idx] ?? '');
  const normalizedAlignments = Array.from(
    { length: colCount },
    (_, idx) => alignments[idx] ?? 'left'
  );

  const rows: string[][] = [];
  let cursor = startIndex + 2;
  while (cursor < lines.length) {
    const rowLine = lines[cursor].trim();
    if (!rowLine || !rowLine.includes('|')) break;
    if (SECTION_DELIMITER_RE.test(rowLine)) break;
    const rawCells = splitPipeTableRow(rowLine);
    const normalizedRow = Array.from({ length: colCount }, (_, idx) => rawCells[idx] ?? '');
    rows.push(normalizedRow);
    cursor += 1;
  }

  return {
    nextIndex: cursor - 1,
    block: {
      type: 'table',
      headers: normalizedHeaders,
      rows,
      alignments: normalizedAlignments,
    },
  };
}

function tryConsumeTabTable(lines: string[], startIndex: number): {
  nextIndex: number;
  block: Extract<FormattedLectureBlock, { type: 'table' }>;
} | null {
  const first = lines[startIndex];
  if (!first || !first.includes('\t')) return null;
  const firstCols = first.split('\t').map((c) => c.trim());
  if (firstCols.length < 2) return null;

  const collected: string[][] = [firstCols];
  let cursor = startIndex + 1;
  while (cursor < lines.length) {
    const raw = lines[cursor];
    if (!raw || !raw.includes('\t')) break;
    const cols = raw.split('\t').map((c) => c.trim());
    if (Math.abs(cols.length - firstCols.length) > 1) break;
    collected.push(cols);
    cursor += 1;
  }

  if (collected.length < 2) return null;
  const colCount = Math.max(...collected.map((r) => r.length));
  const padded = collected.map((r) => Array.from({ length: colCount }, (_, i) => r[i] ?? ''));
  return {
    nextIndex: cursor - 1,
    block: {
      type: 'table',
      headers: padded[0],
      rows: padded.slice(1),
    },
  };
}

function parseCsvLineSimple(line: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function isSlideTitleCandidate(line: string, remainingLines: string[]): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 120) return false;
  if (BULLET_PREFIX_RE.test(trimmed) || ORDERED_PREFIX_RE.test(trimmed)) return false;
  if (SPEAKER_NOTES_RE.test(trimmed)) return false;
  if (MARKDOWN_IMAGE_RE.test(trimmed)) return false;
  if (trimmed.includes('|') && remainingLines[0] && parseTableSeparatorRow(remainingLines[0].trim())) {
    return false;
  }
  if (CODE_FENCE_OPEN_RE.test(trimmed)) return false;

  if (MARKDOWN_HEADING_RE.test(trimmed)) return true;

  const splitCheck = splitLineIntoItemsOrText(trimmed);
  if (splitCheck.items && splitCheck.items.length >= 2) return false;

  if (splitCheck.singleDefinition) {
    const { term = '', body } = splitCheck.singleDefinition;
    const isExplicitHeaderTerm = /^(?:Slide|Lecture|Module|Week|Unit|Chapter|Topic|Part|Section)\b/i.test(
      stripInlineFormattingForChecks(term)
    );
    if (isExplicitHeaderTerm) return true;

    const nextNonEmpty = remainingLines.find((l) => l.trim().length > 0)?.trim() || '';
    const nextIsDef = Boolean(parseSingleTermExplanation(nextNonEmpty));
    if (nextIsDef) return false;

    const bodyWords = body.split(/\s+/).filter(Boolean).length;
    return bodyWords <= 7 && !/[.!?]\s+\S/.test(body);
  }

  return true;
}

export function formatLectureBodyLines(lines: string[]): FormattedLectureBlock[] {
  const blocks: FormattedLectureBlock[] = [];
  let pendingBullets: FormattedDefinitionItem[] = [];
  let pendingOrdered: FormattedDefinitionItem[] = [];

  const flushBullets = () => {
    if (pendingBullets.length > 0) {
      blocks.push({ type: 'bullet_list', items: pendingBullets });
      pendingBullets = [];
    }
  };

  const flushOrdered = () => {
    if (pendingOrdered.length > 0) {
      blocks.push({ type: 'ordered_list', items: pendingOrdered });
      pendingOrdered = [];
    }
  };

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // 1. Fenced code block
    const fenceOpen = CODE_FENCE_OPEN_RE.exec(trimmed);
    if (fenceOpen) {
      flushBullets();
      flushOrdered();
      const codeLines: string[] = [];
      let cursor = i + 1;
      while (cursor < lines.length && !CODE_FENCE_CLOSE_RE.test(lines[cursor].trim())) {
        codeLines.push(lines[cursor]);
        cursor += 1;
      }
      blocks.push({
        type: 'code',
        language: fenceOpen[1] || undefined,
        code: codeLines.join('\n').trimEnd(),
      });
      i = cursor;
      continue;
    }

    // 2. Markdown GFM Table
    const mdTable = tryConsumeMarkdownTable(lines, i);
    if (mdTable) {
      flushBullets();
      flushOrdered();
      blocks.push(mdTable.block);
      i = mdTable.nextIndex;
      continue;
    }

    // 3. Tab-delimited table
    const tabTable = tryConsumeTabTable(lines, i);
    if (tabTable) {
      flushBullets();
      flushOrdered();
      blocks.push(tabTable.block);
      i = tabTable.nextIndex;
      continue;
    }

    // 4. Image
    const imageMatch = MARKDOWN_IMAGE_RE.exec(trimmed);
    if (imageMatch) {
      flushBullets();
      flushOrdered();
      blocks.push({
        type: 'image',
        caption: imageMatch[1].trim(),
        url: imageMatch[2].trim(),
      });
      continue;
    }

    // 5. Markdown heading (# .. ######)
    const headingMatch = MARKDOWN_HEADING_RE.exec(trimmed);
    if (headingMatch) {
      flushBullets();
      flushOrdered();
      blocks.push({
        type: 'subheading',
        text: headingMatch[1].trim(),
      });
      continue;
    }

    // 6. Speaker Notes
    const speakerMatch = SPEAKER_NOTES_RE.exec(trimmed);
    if (speakerMatch) {
      flushBullets();
      flushOrdered();
      blocks.push({ type: 'speaker_notes', text: speakerMatch[1].trim() });
      continue;
    }

    // 7. Ordered List
    const orderedMatch = ORDERED_PREFIX_RE.exec(trimmed);
    if (orderedMatch) {
      flushBullets();
      const prefix = orderedMatch[1];
      const content = orderedMatch[2].trim();
      const splitResult = splitLineIntoItemsOrText(content);
      if (splitResult.items) {
        if (splitResult.leadIn) {
          pendingOrdered.push({ body: splitResult.leadIn, orderedPrefix: prefix });
        }
        flushOrdered();
        pendingBullets.push(...splitResult.items);
      } else if (splitResult.singleDefinition) {
        pendingOrdered.push({
          ...splitResult.singleDefinition,
          orderedPrefix: prefix,
        });
      } else {
        pendingOrdered.push({ body: content, orderedPrefix: prefix });
      }
      continue;
    }

    // 8. Bullet List
    const bulletMatch = BULLET_PREFIX_RE.exec(trimmed);
    if (bulletMatch) {
      flushOrdered();
      const content = bulletMatch[1].trim();
      const splitResult = splitLineIntoItemsOrText(content);
      if (splitResult.items) {
        if (splitResult.leadIn) {
          flushBullets();
          blocks.push({ type: 'subheading', text: splitResult.leadIn });
        }
        pendingBullets.push(...splitResult.items);
      } else if (splitResult.singleDefinition) {
        pendingBullets.push(splitResult.singleDefinition);
      } else {
        pendingBullets.push({ body: content });
      }
      continue;
    }

    // 9. Plain line: run-on Term (desc) or Term: desc
    flushOrdered();
    const splitResult = splitLineIntoItemsOrText(trimmed);
    if (splitResult.items) {
      if (splitResult.leadIn) {
        flushBullets();
        blocks.push({ type: 'subheading', text: splitResult.leadIn });
      }
      pendingBullets.push(...splitResult.items);
      continue;
    }

    if (splitResult.singleDefinition) {
      pendingBullets.push(splitResult.singleDefinition);
      continue;
    }

    flushBullets();
    blocks.push({ type: 'paragraph', text: trimmed });
  }

  flushBullets();
  flushOrdered();
  return blocks;
}

export function parseInlineRichText(input: string, depth = 0): RichTextSegment[] {
  if (!input) return [];
  if (depth >= 4) return [{ type: 'text', text: input }];

  const segments: RichTextSegment[] = [];
  let cursor = 0;

  const pushPlain = (str: string) => {
    if (!str) return;
    const prev = segments[segments.length - 1];
    if (prev && prev.type === 'text') {
      prev.text += str;
    } else {
      segments.push({ type: 'text', text: str });
    }
  };

  while (cursor < input.length) {
    // 1. Inline code: `code`
    if (input[cursor] === '`') {
      const endTick = input.indexOf('`', cursor + 1);
      if (endTick > cursor + 1) {
        segments.push({ type: 'code', text: input.slice(cursor + 1, endTick) });
        cursor = endTick + 1;
        continue;
      }
    }

    // 2. HTML underline / inline tags: <u>...</u>, <b>...</b>, <strong>...</strong>, <i>...</i>, <em>...</em>
    if (input[cursor] === '<') {
      const tagMatch = /^<(u|b|strong|i|em|s|del)\b[^>]*>/i.exec(input.slice(cursor));
      if (tagMatch) {
        const tagName = tagMatch[1].toLowerCase();
        const closeRe = new RegExp(`</${tagName}\\s*>`, 'i');
        const restAfterOpen = input.slice(cursor + tagMatch[0].length);
        const closeMatch = closeRe.exec(restAfterOpen);
        if (closeMatch) {
          const inner = restAfterOpen.slice(0, closeMatch.index);
          const children = parseInlineRichText(inner, depth + 1);
          if (tagName === 'u') {
            segments.push({ type: 'underline', children });
          } else if (tagName === 'b' || tagName === 'strong') {
            segments.push({ type: 'bold', children });
          } else if (tagName === 'i' || tagName === 'em') {
            segments.push({ type: 'italic', children });
          } else {
            segments.push({ type: 'strike', children });
          }
          cursor += tagMatch[0].length + closeMatch.index + closeMatch[0].length;
          continue;
        }
      }
    }

    // 3. Markdown link: [label](url)
    if (input[cursor] === '[') {
      const linkMatch = /^\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/i.exec(input.slice(cursor));
      if (linkMatch) {
        segments.push({
          type: 'link',
          label: linkMatch[1],
          href: linkMatch[2],
        });
        cursor += linkMatch[0].length;
        continue;
      }
    }

    // 4. Strikethrough: ~~text~~
    if (input.startsWith('~~', cursor) && input[cursor + 2] && !/\s/.test(input[cursor + 2])) {
      const closeIdx = input.indexOf('~~', cursor + 2);
      if (closeIdx > cursor + 2 && !/\s/.test(input[closeIdx - 1])) {
        segments.push({
          type: 'strike',
          children: parseInlineRichText(input.slice(cursor + 2, closeIdx), depth + 1),
        });
        cursor = closeIdx + 2;
        continue;
      }
    }

    // 5. Bold + Italic: ***text***
    if (input.startsWith('***', cursor) && input[cursor + 3] && !/\s/.test(input[cursor + 3])) {
      const closeIdx = input.indexOf('***', cursor + 3);
      if (closeIdx > cursor + 3 && !/\s/.test(input[closeIdx - 1])) {
        segments.push({
          type: 'bold',
          children: [
            {
              type: 'italic',
              children: parseInlineRichText(input.slice(cursor + 3, closeIdx), depth + 1),
            },
          ],
        });
        cursor = closeIdx + 3;
        continue;
      }
    }

    // 6. Bold: **text**
    if (input.startsWith('**', cursor) && input[cursor + 2] && !/\s/.test(input[cursor + 2])) {
      const closeIdx = input.indexOf('**', cursor + 2);
      if (closeIdx > cursor + 2 && !/\s/.test(input[closeIdx - 1])) {
        segments.push({
          type: 'bold',
          children: parseInlineRichText(input.slice(cursor + 2, closeIdx), depth + 1),
        });
        cursor = closeIdx + 2;
        continue;
      }
    }

    // 7. Italic: *text*
    if (
      input[cursor] === '*' &&
      input[cursor + 1] !== '*' &&
      input[cursor + 1] &&
      !/\s/.test(input[cursor + 1])
    ) {
      let searchFrom = cursor + 1;
      let closeIdx = -1;
      while (searchFrom < input.length) {
        const idx = input.indexOf('*', searchFrom);
        if (idx === -1) break;
        if (input[idx + 1] === '*') {
          searchFrom = idx + 2;
          continue;
        }
        if (idx > cursor + 1 && !/\s/.test(input[idx - 1])) {
          closeIdx = idx;
          break;
        }
        searchFrom = idx + 1;
      }
      if (closeIdx !== -1) {
        segments.push({
          type: 'italic',
          children: parseInlineRichText(input.slice(cursor + 1, closeIdx), depth + 1),
        });
        cursor = closeIdx + 1;
        continue;
      }
    }

    // 8. Word-boundary _italic_ (ignore identifiers like snake_case_var)
    if (
      input[cursor] === '_' &&
      (cursor === 0 || !/[A-Za-z0-9]/.test(input[cursor - 1])) &&
      input[cursor + 1] &&
      !/\s|_/.test(input[cursor + 1])
    ) {
      const rest = input.slice(cursor + 1);
      const endMatch = /^([^_\n]+?)_(?![A-Za-z0-9])/.exec(rest);
      if (endMatch && !/\s$/.test(endMatch[1])) {
        segments.push({
          type: 'italic',
          children: parseInlineRichText(endMatch[1], depth + 1),
        });
        cursor += 1 + endMatch[0].length;
        continue;
      }
    }

    pushPlain(input[cursor]);
    cursor += 1;
  }

  return segments;
}

export function parseLectureSections(contentText?: string | null): ParsedLectureSection[] {
  if (typeof contentText !== 'string' || !contentText.trim()) return [];

  const rawLines = contentText.replace(/\r\n?/g, '\n').split('\n');
  const rawSections: Array<{
    kind: ParsedLectureSection['kind'];
    badgeLabel?: string;
    slideNumber?: number;
    pageNumber?: number;
    lines: string[];
  }> = [];

  let currentSection: (typeof rawSections)[number] = {
    kind: 'document',
    lines: [],
  };

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    const delimMatch = SECTION_DELIMITER_RE.exec(trimmed);
    if (delimMatch) {
      if (currentSection.lines.some((l) => l.trim().length > 0) || currentSection.kind !== 'document') {
        rawSections.push(currentSection);
      }
      if (delimMatch[1]) {
        const slideNum = Number.parseInt(delimMatch[2], 10);
        currentSection = {
          kind: 'slide',
          badgeLabel: `Slide ${slideNum}`,
          slideNumber: slideNum,
          lines: [],
        };
      } else if (delimMatch[3]) {
        const pageNum = Number.parseInt(delimMatch[4], 10);
        currentSection = {
          kind: 'page',
          badgeLabel: `Page ${pageNum}`,
          pageNumber: pageNum,
          lines: [],
        };
      } else if (delimMatch[5]) {
        const sheetName = delimMatch[6].trim();
        currentSection = {
          kind: 'sheet',
          badgeLabel: `Sheet · ${sheetName}`,
          lines: [],
        };
      } else {
        currentSection = {
          kind: 'diagrams',
          badgeLabel: 'Diagrams & Charts',
          lines: [],
        };
      }
      continue;
    }

    currentSection.lines.push(rawLine);
  }

  if (currentSection.lines.some((l) => l.trim().length > 0) || currentSection.kind !== 'document') {
    rawSections.push(currentSection);
  }

  return rawSections
    .map((sec) => {
      const preservedLines = sec.lines.map((l) => l.replace(/\s+$/g, ''));
      const nonEmptyLines = preservedLines.filter((l) => l.trim().length > 0);
      let title: string | undefined;
      let bodySourceLines = preservedLines;

      // Support legacy raw CSV lines inside `--- Sheet: ... ---` sections
      if (
        sec.kind === 'sheet' &&
        nonEmptyLines.length >= 2 &&
        !nonEmptyLines[0].includes('|') &&
        nonEmptyLines.every((l) => l.includes(','))
      ) {
        const csvRows = nonEmptyLines.map(parseCsvLineSimple);
        const colCount = Math.max(...csvRows.map((r) => r.length));
        if (colCount >= 2) {
          const padded = csvRows.map((r) => Array.from({ length: colCount }, (_, i) => r[i] ?? ''));
          return {
            kind: sec.kind,
            badgeLabel: sec.badgeLabel,
            slideNumber: sec.slideNumber,
            pageNumber: sec.pageNumber,
            title: undefined,
            blocks: [
              {
                type: 'table',
                headers: padded[0],
                rows: padded.slice(1),
              } as FormattedLectureBlock,
            ],
          };
        }
      }

      if ((sec.kind === 'slide' || sec.kind === 'page') && nonEmptyLines.length > 0) {
        const firstIdx = preservedLines.findIndex((l) => l.trim().length > 0);
        const firstLine = preservedLines[firstIdx].trim();
        const rest = preservedLines.slice(firstIdx + 1).map((l) => l.trim()).filter(Boolean);
        if (isSlideTitleCandidate(firstLine, rest)) {
          const headingMatch = MARKDOWN_HEADING_RE.exec(firstLine);
          title = headingMatch ? headingMatch[1].trim() : firstLine;
          bodySourceLines = preservedLines.slice(firstIdx + 1);
        }
      }

      const blocks = formatLectureBodyLines(bodySourceLines);
      return {
        kind: sec.kind,
        badgeLabel: sec.badgeLabel,
        slideNumber: sec.slideNumber,
        pageNumber: sec.pageNumber,
        title,
        blocks,
      };
    })
    .filter((sec) => Boolean(sec.title) || sec.blocks.length > 0);
}
