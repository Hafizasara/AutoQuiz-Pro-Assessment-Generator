import * as XLSX from 'xlsx';
import type { GradeScaleBand } from '../types';
import {
  FORBIDDEN_OBJECT_KEYS,
  MAX_SPREADSHEET_BYTES,
  MAX_SPREADSHEET_COLS,
  MAX_SPREADSHEET_ROWS,
  MAX_SPREADSHEET_SHEETS,
  isSafeObjectKey,
  sanitizeSpreadsheetCellValue,
  scanTextForThreats,
  scanUploadedFileBuffer,
} from './uploadSecurity';

export interface GradeScaleParseResult {
  ok: boolean;
  bands: GradeScaleBand[];
  warnings: string[];
  error?: string;
}

const MAX_GRADE_BANDS = 50;
const FORBIDDEN_KEYS = FORBIDDEN_OBJECT_KEYS;

function stripBom(text: string): string {
  return text.replace(/^\uFEFF/, '');
}

function normalizeHeader(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[%()[\]{}]/g, ' ')
    .replace(/[_/\\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseNumericValue(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/%/g, '').replace(/,/g, '').trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function parseRangeText(raw: unknown): { min: number; max: number } | null {
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim();
  if (!text) return null;

  // Pattern: "85 - 100", "85–100%", "85 to 100"
  const betweenMatch = text.match(/(-?\d+(?:\.\d+)?)\s*%?\s*(?:-|–|—|to)\s*(-?\d+(?:\.\d+)?)\s*%?/i);
  if (betweenMatch) {
    const a = Number(betweenMatch[1]);
    const b = Number(betweenMatch[2]);
    if (Number.isFinite(a) && Number.isFinite(b)) {
      return { min: Math.min(a, b), max: Math.max(a, b) };
    }
  }

  // Pattern: ">= 85", "≥85%", "85+"
  const gteMatch = text.match(/^(?:>=|≥)\s*(-?\d+(?:\.\d+)?)\s*%?$/i) || text.match(/^(-?\d+(?:\.\d+)?)\s*%?\s*\+$/);
  if (gteMatch) {
    const min = Number(gteMatch[1]);
    if (Number.isFinite(min)) return { min, max: 100 };
  }

  // Pattern: "> 85"
  const gtMatch = text.match(/^>\s*(-?\d+(?:\.\d+)?)\s*%?$/);
  if (gtMatch) {
    const min = Number(gtMatch[1]);
    if (Number.isFinite(min)) return { min: Math.min(100, Number((min + 0.01).toFixed(2))), max: 100 };
  }

  // Pattern: "< 50", "below 50", "under 50"
  const ltMatch = text.match(/^(?:<|below|under)\s*(-?\d+(?:\.\d+)?)\s*%?$/i);
  if (ltMatch) {
    const upper = Number(ltMatch[1]);
    if (Number.isFinite(upper)) return { min: 0, max: Math.max(0, Number((upper - 0.01).toFixed(2))) };
  }

  // Pattern: "<= 49", "≤ 49%"
  const lteMatch = text.match(/^(?:<=|≤)\s*(-?\d+(?:\.\d+)?)\s*%?$/i);
  if (lteMatch) {
    const max = Number(lteMatch[1]);
    if (Number.isFinite(max)) return { min: 0, max };
  }

  return null;
}

interface ColumnMap {
  headerRowIdx: number;
  gradeIdx: number;
  minIdx: number;
  maxIdx: number;
  rangeIdx: number;
  gpaIdx: number;
  gradePointIdx: number;
  remarksIdx: number;
}

function detectColumns(matrix: unknown[][]): ColumnMap | null {
  const maxScan = Math.min(matrix.length, 6);
  for (let r = 0; r < maxScan; r += 1) {
    const row = matrix[r];
    if (!Array.isArray(row)) continue;
    const headers = row.map((c) => normalizeHeader(String(c ?? '')));
    if (headers.filter(Boolean).length < 2) continue;

    let gradeIdx = -1;
    let minIdx = -1;
    let maxIdx = -1;
    let rangeIdx = -1;
    let gpaIdx = -1;
    let gradePointIdx = -1;
    let remarksIdx = -1;

    headers.forEach((h, idx) => {
      if (!h || FORBIDDEN_KEYS.has(h.toLowerCase())) return;
      if (
        gradeIdx === -1 &&
        (h === 'grade' ||
          h === 'letter grade' ||
          h === 'letter' ||
          h === 'grade letter' ||
          h === 'grade label' ||
          h === 'symbol' ||
          h.includes('letter grade') ||
          (h.includes('grade') && !h.includes('point') && !h.includes('gpa') && !h.includes('range') && !h.includes('min') && !h.includes('max')))
      ) {
        gradeIdx = idx;
        return;
      }
      if (
        minIdx === -1 &&
        (h.includes('min') ||
          h.includes('from') ||
          h.includes('lower') ||
          h === 'start' ||
          h.includes('minimum'))
      ) {
        minIdx = idx;
        return;
      }
      if (
        maxIdx === -1 &&
        (h.includes('max') ||
          h.includes('upper') ||
          h === 'to' ||
          h === 'end' ||
          h.includes('maximum') ||
          h.includes('ceiling'))
      ) {
        maxIdx = idx;
        return;
      }
      if (
        rangeIdx === -1 &&
        (h.includes('range') ||
          h.includes('marks') ||
          h.includes('score') ||
          h.includes('percent') ||
          h.includes('band') ||
          h.includes('interval'))
      ) {
        rangeIdx = idx;
        return;
      }
      if (
        gpaIdx === -1 &&
        (h === 'gpa' || h === 'cgpa' || h === 'sgpa' || h.includes('gpa'))
      ) {
        gpaIdx = idx;
        return;
      }
      if (
        gradePointIdx === -1 &&
        (h.includes('grade point') || h === 'gp' || h === 'points' || h === 'point' || h.includes('quality point'))
      ) {
        gradePointIdx = idx;
        return;
      }
      if (
        remarksIdx === -1 &&
        (h.includes('remark') ||
          h.includes('desc') ||
          h.includes('standing') ||
          h.includes('status') ||
          h.includes('comment') ||
          h.includes('label') ||
          h.includes('meaning') ||
          h.includes('performance'))
      ) {
        remarksIdx = idx;
      }
    });

    const hasBounds = (minIdx !== -1 && maxIdx !== -1) || rangeIdx !== -1;
    if (gradeIdx !== -1 && hasBounds) {
      return { headerRowIdx: r, gradeIdx, minIdx, maxIdx, rangeIdx, gpaIdx, gradePointIdx, remarksIdx };
    }
  }
  return null;
}

export function sortGradeBands(bands: GradeScaleBand[]): GradeScaleBand[] {
  return [...bands].sort((a, b) => {
    if (b.minPercent !== a.minPercent) return b.minPercent - a.minPercent;
    return b.maxPercent - a.maxPercent;
  });
}

export function parseGradeScaleMatrix(matrix: unknown[][]): GradeScaleParseResult {
  const cleanedRows = matrix.filter(
    (row) => Array.isArray(row) && row.some((cell) => String(cell ?? '').trim().length > 0)
  );
  if (cleanedRows.length < 2) {
    return {
      ok: false,
      bands: [],
      warnings: [],
      error: 'The uploaded file needs a header row and at least one grade row (e.g., Grade, Min Marks, Max Marks).',
    };
  }

  const colMap = detectColumns(cleanedRows);
  if (!colMap) {
    return {
      ok: false,
      bands: [],
      warnings: [],
      error:
        'Could not detect grade columns. Please include a "Grade" column plus either "Min Marks" & "Max Marks" columns or a "Marks Range" column (e.g. 85-100).',
    };
  }

  const warnings: string[] = [];
  const bands: GradeScaleBand[] = [];
  const seenExactRows = new Set<string>();
  const seenLabels = new Set<string>();

  for (let r = colMap.headerRowIdx + 1; r < cleanedRows.length; r += 1) {
    const row = cleanedRows[r];
    if (!Array.isArray(row)) continue;
    const gradeRaw = String(row[colMap.gradeIdx] ?? '').trim();
    if (!gradeRaw) continue;

    if (gradeRaw.length > 20) {
      warnings.push(`Row ${r + 1}: Grade label "${gradeRaw.slice(0, 24)}..." was truncated to 20 characters.`);
    }
    const grade = gradeRaw.slice(0, 20);

    let minPercent: number | null = null;
    let maxPercent: number | null = null;

    if (colMap.minIdx !== -1 && colMap.maxIdx !== -1) {
      minPercent = parseNumericValue(row[colMap.minIdx]);
      maxPercent = parseNumericValue(row[colMap.maxIdx]);
    }
    if ((minPercent === null || maxPercent === null) && colMap.rangeIdx !== -1) {
      const range = parseRangeText(row[colMap.rangeIdx]);
      if (range) {
        minPercent = range.min;
        maxPercent = range.max;
      }
    }

    if (minPercent === null || maxPercent === null) {
      warnings.push(`Row ${r + 1} (${grade}): skipped because percentage range could not be parsed.`);
      continue;
    }

    if (minPercent < 0 || maxPercent > 100 || minPercent > maxPercent) {
      warnings.push(
        `Row ${r + 1} (${grade}): skipped because range ${minPercent}–${maxPercent} must be within 0–100 with Min ≤ Max.`
      );
      continue;
    }

    const normMin = Number(minPercent.toFixed(2));
    const normMax = Number(maxPercent.toFixed(2));
    const exactKey = `${grade.toUpperCase()}|${normMin}|${normMax}`;
    if (seenExactRows.has(exactKey)) {
      warnings.push(`Row ${r + 1}: identical duplicate band "${grade}" (${normMin}–${normMax}%) ignored.`);
      continue;
    }
    seenExactRows.add(exactKey);

    if (seenLabels.has(grade.toUpperCase())) {
      warnings.push(`Row ${r + 1}: grade label "${grade}" appears on another marks range (${normMin}–${normMax}% kept).`);
    }
    seenLabels.add(grade.toUpperCase());

    const band: GradeScaleBand = {
      grade,
      minPercent: normMin,
      maxPercent: normMax,
    };

    if (colMap.gpaIdx !== -1) {
      const gpaNum = parseNumericValue(row[colMap.gpaIdx]);
      if (gpaNum !== null && gpaNum >= 0 && gpaNum <= 10) {
        band.gpa = Number(gpaNum.toFixed(2));
      }
    }

    if (colMap.gradePointIdx !== -1) {
      const gpNum = parseNumericValue(row[colMap.gradePointIdx]);
      if (gpNum !== null && gpNum >= 0 && gpNum <= 100) {
        band.gradePoint = Number(gpNum.toFixed(2));
      }
    }

    if (colMap.remarksIdx !== -1) {
      const remark = String(row[colMap.remarksIdx] ?? '').trim().slice(0, 80);
      if (remark) band.remarks = remark;
    }

    bands.push(band);
    if (bands.length >= MAX_GRADE_BANDS) {
      warnings.push(`Only the first ${MAX_GRADE_BANDS} grade bands were imported.`);
      break;
    }
  }

  if (bands.length === 0) {
    return {
      ok: false,
      bands: [],
      warnings,
      error: 'No valid grade rows were found. Ensure marks ranges are numeric between 0 and 100.',
    };
  }

  const sorted = sortGradeBands(bands);

  for (let i = 0; i < sorted.length - 1; i += 1) {
    const higher = sorted[i];
    const lower = sorted[i + 1];
    if (lower.maxPercent > higher.minPercent) {
      warnings.push(
        `Overlap detected between "${higher.grade}" (${higher.minPercent}–${higher.maxPercent}%) and "${lower.grade}" (${lower.minPercent}–${lower.maxPercent}%). Higher grade takes precedence.`
      );
    }
  }

  return { ok: true, bands: sorted, warnings };
}

export function parseGradeScaleCsv(rawText: string): GradeScaleParseResult {
  const threatFindings = scanTextForThreats(rawText || '', 'csv');
  if (threatFindings.length > 0) {
    return {
      ok: false,
      bands: [],
      warnings: [],
      error: `Upload blocked for security: ${threatFindings[0].message}`,
    };
  }
  const cleaned = stripBom(rawText || '');
  const lines = cleaned.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length > MAX_SPREADSHEET_ROWS + 1) {
    return {
      ok: false,
      bands: [],
      warnings: [],
      error: `Spreadsheet exceeds the ${MAX_SPREADSHEET_ROWS}-row limit. Please trim extra rows and retry.`,
    };
  }
  const matrix = lines.map((line) => splitCsvLine(line).slice(0, MAX_SPREADSHEET_COLS));
  return parseGradeScaleMatrix(matrix);
}

export async function parseGradeScaleFile(file: File): Promise<GradeScaleParseResult> {
  if (file.size > MAX_SPREADSHEET_BYTES) {
    return {
      ok: false,
      bands: [],
      warnings: [],
      error: `Spreadsheet exceeds the ${Math.round(MAX_SPREADSHEET_BYTES / (1024 * 1024))} MB maximum size limit.`,
    };
  }
  const name = (file.name || '').toLowerCase();
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const preScan = scanUploadedFileBuffer({
    fileName: file.name || 'grade-scale',
    mimeType: file.type || '',
    bytes,
    kind: 'spreadsheet',
  });
  if (!preScan.ok) {
    return {
      ok: false,
      bands: [],
      warnings: [],
      error: preScan.summary,
    };
  }
  if (name.endsWith('.csv') || file.type === 'text/csv') {
    const text = new TextDecoder('utf-8').decode(bytes);
    return parseGradeScaleCsv(text);
  }
  if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
    try {
      const workbook = XLSX.read(buffer, {
        type: 'array',
        cellFormula: false,
        cellHTML: false,
        cellNF: false,
        cellStyles: false,
        sheetRows: MAX_SPREADSHEET_ROWS + 2,
      });
      if (workbook.SheetNames.length > MAX_SPREADSHEET_SHEETS) {
        return {
          ok: false,
          bands: [],
          warnings: [],
          error: `Workbook exceeds the ${MAX_SPREADSHEET_SHEETS}-sheet limit.`,
        };
      }
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        return {
          ok: false,
          bands: [],
          warnings: [],
          error: 'The Excel workbook has no sheets.',
        };
      }
      const sheet = workbook.Sheets[firstSheetName];
      for (const key of Object.keys(sheet)) {
        if (!isSafeObjectKey(key) || key.startsWith('!')) continue;
        const cell = sheet[key] as { f?: unknown } | undefined;
        if (cell && typeof cell === 'object' && 'f' in cell) {
          delete cell.f;
        }
      }
      const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        defval: '',
        raw: false,
      });
      const nonEmpty = rawMatrix.filter(
        (row) => Array.isArray(row) && row.some((c) => sanitizeSpreadsheetCellValue(c).length > 0)
      );
      if (nonEmpty.length > MAX_SPREADSHEET_ROWS + 1) {
        return {
          ok: false,
          bands: [],
          warnings: [],
          error: `Spreadsheet exceeds the ${MAX_SPREADSHEET_ROWS}-row limit. Please trim extra rows and retry.`,
        };
      }
      const matrix = nonEmpty.map((row) =>
        (Array.isArray(row) ? row.slice(0, MAX_SPREADSHEET_COLS) : []).map((cell) =>
          sanitizeSpreadsheetCellValue(cell)
        )
      );
      const cellFindings = scanTextForThreats(
        matrix.map((r) => r.join('\t')).join('\n'),
        'spreadsheet'
      );
      if (cellFindings.length > 0) {
        return {
          ok: false,
          bands: [],
          warnings: [],
          error: `Upload blocked for security: ${cellFindings[0].message}`,
        };
      }
      return parseGradeScaleMatrix(matrix);
    } catch (err) {
      return {
        ok: false,
        bands: [],
        warnings: [],
        error: err instanceof Error ? `Failed to read Excel file: ${err.message}` : 'Failed to read Excel file.',
      };
    }
  }
  return {
    ok: false,
    bands: [],
    warnings: [],
    error: 'Unsupported file format. Please upload a .csv, .xlsx, or .xls file.',
  };
}

export function hasUniversityGradeScale(scale?: GradeScaleBand[] | null): boolean {
  return Array.isArray(scale) && scale.length > 0;
}

export function resolveGradeForScore(
  scorePercent: number,
  scale?: GradeScaleBand[] | null
): GradeScaleBand | null {
  if (!hasUniversityGradeScale(scale) || !Number.isFinite(scorePercent)) return null;
  const clamped = Math.max(0, Math.min(100, scorePercent));
  const sorted = sortGradeBands(scale!);

  // Exact inclusive match first (highest minPercent wins on overlaps)
  const exact = sorted.find((b) => clamped >= b.minPercent && clamped <= b.maxPercent);
  if (exact) return exact;

  // Handle decimal gaps (e.g., 84.6% between 84% and 85% bands) by rounding to nearest integer
  const rounded = Math.round(clamped);
  const roundedMatch = sorted.find((b) => rounded >= b.minPercent && rounded <= b.maxPercent);
  if (roundedMatch) return roundedMatch;

  // Fallback to the highest band whose minPercent is <= clamped
  const floorMatch = sorted.find((b) => clamped >= b.minPercent);
  if (floorMatch) return floorMatch;

  return null;
}

export function resolveGradeLabel(
  scorePercent: number,
  scale?: GradeScaleBand[] | null
): string | null {
  return resolveGradeForScore(scorePercent, scale)?.grade ?? null;
}

export function formatScoreWithOptionalGrade(
  scorePercent: number,
  scale?: GradeScaleBand[] | null
): string {
  const grade = resolveGradeLabel(scorePercent, scale);
  return grade ? `${scorePercent}% (${grade})` : `${scorePercent}%`;
}

export function downloadGradeScaleTemplateCsv(universityCode: string): void {
  const csvContent = 'Grade,Min Marks,Max Marks\n';
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(universityCode || 'university').toLowerCase()}-grade-scale-template.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadGradeScaleTemplateXlsx(universityCode: string): void {
  // Clean 3-column blank template so no fixed grades (e.g. A-, A+) or unwanted columns (Remarks, CGPA) conflict.
  const mainSheetRows: unknown[][] = [
    ['Grade', 'Min Marks', 'Max Marks'],
    ['', '', ''],
    ['', '', ''],
    ['', '', ''],
    ['', '', ''],
    ['', '', ''],
    ['', '', ''],
    ['', '', ''],
    ['', '', ''],
    ['', '', ''],
    ['', '', ''],
  ];
  const ws = XLSX.utils.aoa_to_sheet(mainSheetRows);
  ws['!cols'] = [{ wch: 16 }, { wch: 14 }, { wch: 14 }];

  const guideRows: unknown[][] = [
    ['Column Name', 'Required?', 'Notes'],
    ['Grade', 'Required', 'Any custom grade label used by your university (e.g., A, A-, B+, Pass, Distinction, etc.).'],
    ['Min Marks', 'Required', 'Minimum percentage for this grade (0 to 100, decimals such as 49.99 or 54.99 supported).'],
    ['Max Marks', 'Required', 'Maximum percentage for this grade (0 to 100, decimals such as 89.99 or 100.00 supported).'],
    ['GPA / CGPA', 'Optional', 'Add this column ONLY if your grading scheme includes GPA or CGPA values.'],
    ['Grade point', 'Optional', 'Add this column ONLY if your scheme tracks numeric grade points.'],
    ['Remarks', 'Optional', 'Add this column ONLY if your scheme uses remarks or academic standing text.'],
  ];
  const guideWs = XLSX.utils.aoa_to_sheet(guideRows);
  guideWs['!cols'] = [{ wch: 18 }, { wch: 12 }, { wch: 76 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Grade Scale');
  XLSX.utils.book_append_sheet(wb, guideWs, 'Optional Columns Guide');
  XLSX.writeFile(wb, `${(universityCode || 'university').toLowerCase()}-grade-scale-template.xlsx`);
}
