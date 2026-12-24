import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { jsPDF } from 'jspdf';
import type { LectureMaterialFigure, QuestionItem } from '../types';
import {
  parseInlineRichText,
  parseLectureSections,
  type RichTextSegment,
} from './lectureContentFormatter';

export interface AssessmentExportMeta {
  universityName?: string;
  assessmentType?: string;
  timeLimitMinutes?: number;
  totalMarks?: number;
  dueDate?: string;
  instructions?: string;
  groupByTypeSections?: boolean;
}

const QUESTION_TYPE_ORDER: Record<string, number> = {
  mcq: 0,
  short_answer: 1,
  coding: 2,
};

const QUESTION_TYPE_SECTION_TITLE: Record<string, string> = {
  mcq: 'Section A: Multiple Choice Questions (MCQ)',
  short_answer: 'Section B: Short Answer Questions',
  coding: 'Section C: Coding Questions',
};

function formatQuestionTypeLabel(type: string): string {
  if (type === 'mcq') return 'MCQ';
  if (type === 'short_answer') return 'SHORT ANSWER';
  if (type === 'coding') return 'CODING';
  return type.toUpperCase();
}

export function sortQuestionsCleanOrder(questions: QuestionItem[]): QuestionItem[] {
  return questions
    .map((q, index) => ({ q, index }))
    .sort((a, b) => {
      const rankA = QUESTION_TYPE_ORDER[a.q.type] ?? 99;
      const rankB = QUESTION_TYPE_ORDER[b.q.type] ?? 99;
      if (rankA !== rankB) return rankA - rankB;
      return a.index - b.index;
    })
    .map((entry) => entry.q);
}

export function selectRecentBankQuestions(questions: QuestionItem[], limit: number): QuestionItem[] {
  const withIndex = questions.map((q, index) => {
    const parsedTime = q.updatedAt ? Date.parse(q.updatedAt) : NaN;
    return {
      q,
      index,
      timestamp: Number.isFinite(parsedTime) ? parsedTime : -1,
    };
  });

  withIndex.sort((a, b) => {
    if (a.timestamp !== b.timestamp) return b.timestamp - a.timestamp;
    return b.index - a.index;
  });

  return sortQuestionsCleanOrder(withIndex.slice(0, limit).map((entry) => entry.q));
}

export interface CsvExportMeta {
  universityName?: string;
  reportTitle?: string;
  includeStudentFields?: boolean;
}

const THEME_HEX = {
  indigo: '4F46E5',
  indigoDark: '3730A3',
  indigoSoft: 'EEF2FF',
  slate900: '0F172A',
  slate600: '475569',
  slate500: '64748B',
  slate200: 'E2E8F0',
  slate50: 'F8FAFC',
  emerald: '059669',
};

function safePdfVal(val: string | number | undefined | null, fallback = '0'): string {
  if (val === undefined || val === null) return fallback;
  const s = String(val).trim();
  if (!s || s.toLowerCase() === 'undefined' || s.toLowerCase() === 'nan') return fallback;
  return s;
}

export async function exportAssessmentToWord(
  title: string,
  courseLabel: string,
  questions: QuestionItem[],
  includeAnswerKey = true,
  meta?: AssessmentExportMeta
): Promise<string> {
  const universityName = safePdfVal(meta?.universityName, 'AutoQuiz Pro Partner University');
  const totalMarks =
    meta?.totalMarks ?? questions.reduce((sum, q) => sum + (q.marks ?? 5), 0);
  const timeLimitLabel = meta?.timeLimitMinutes ? `${meta.timeLimitMinutes} mins` : 'Standard Duration';
  const typeLabel = meta?.assessmentType
    ? meta.assessmentType.charAt(0).toUpperCase() + meta.assessmentType.slice(1)
    : 'Assessment';

  const makeHeaderCell = (label: string, fill = THEME_HEX.slate50) =>
    new TableCell({
      shading: { type: ShadingType.CLEAR, fill },
      margins: { top: 100, bottom: 100, left: 140, right: 140 },
      borders: {
        top: { style: BorderStyle.SINGLE, size: 6, color: THEME_HEX.slate200 },
        bottom: { style: BorderStyle.SINGLE, size: 6, color: THEME_HEX.slate200 },
        left: { style: BorderStyle.SINGLE, size: 6, color: THEME_HEX.slate200 },
        right: { style: BorderStyle.SINGLE, size: 6, color: THEME_HEX.slate200 },
      },
      children: [
        new Paragraph({
          children: [
            new TextRun({
              text: label,
              size: 20,
              color: THEME_HEX.slate900,
              bold: true,
            }),
          ],
        }),
      ],
    });

  const bannerTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            shading: { type: ShadingType.CLEAR, fill: THEME_HEX.indigoSoft },
            margins: { top: 160, bottom: 160, left: 200, right: 200 },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 24, color: THEME_HEX.indigo },
              bottom: { style: BorderStyle.SINGLE, size: 12, color: THEME_HEX.indigo },
              left: { style: BorderStyle.SINGLE, size: 6, color: THEME_HEX.slate200 },
              right: { style: BorderStyle.SINGLE, size: 6, color: THEME_HEX.slate200 },
            },
            children: [
              new Paragraph({
                children: [
                  new TextRun({
                    text: `${universityName.toUpperCase()}  ·  AUTOQUIZ PRO`,
                    bold: true,
                    size: 18,
                    color: THEME_HEX.indigo,
                  }),
                ],
                spacing: { after: 60 },
              }),
              new Paragraph({
                text: title,
                heading: HeadingLevel.HEADING_1,
                spacing: { after: 60 },
              }),
              new Paragraph({
                children: [
                  new TextRun({
                    text: `${courseLabel}  |  ${typeLabel}  |  Duration: ${timeLimitLabel}  |  Total Marks: ${totalMarks}`,
                    size: 20,
                    color: THEME_HEX.slate600,
                  }),
                  ...(meta?.dueDate
                    ? [
                        new TextRun({
                          text: `  |  Date: ${meta.dueDate}`,
                          size: 20,
                          color: THEME_HEX.slate600,
                        }),
                      ]
                    : []),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  const studentInfoTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          makeHeaderCell('Student Name: ____________________________________'),
          makeHeaderCell('Roll No / Reg ID: __________________________'),
        ],
      }),
      new TableRow({
        children: [
          makeHeaderCell('Department / Section: _____________________________'),
          makeHeaderCell(`Marks Obtained: _______ / ${totalMarks}`),
        ],
      }),
    ],
  });

  const children: (Paragraph | Table)[] = [
    bannerTable,
    new Paragraph({ text: '', spacing: { after: 120 } }),
    studentInfoTable,
    new Paragraph({ text: '', spacing: { after: 140 } }),
  ];

  if (meta?.instructions) {
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            children: [
              new TableCell({
                shading: { type: ShadingType.CLEAR, fill: THEME_HEX.slate50 },
                margins: { top: 100, bottom: 100, left: 160, right: 160 },
                borders: {
                  top: { style: BorderStyle.SINGLE, size: 4, color: THEME_HEX.slate200 },
                  bottom: { style: BorderStyle.SINGLE, size: 4, color: THEME_HEX.slate200 },
                  left: { style: BorderStyle.SINGLE, size: 18, color: THEME_HEX.indigo },
                  right: { style: BorderStyle.SINGLE, size: 4, color: THEME_HEX.slate200 },
                },
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({ text: 'Instructions: ', bold: true, size: 19, color: THEME_HEX.indigoDark }),
                      new TextRun({ text: meta.instructions, size: 19, color: THEME_HEX.slate600 }),
                    ],
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
      new Paragraph({ text: '', spacing: { after: 140 } })
    );
  }

  let lastSectionType: string | null = null;
  questions.forEach((q, idx) => {
    if (meta?.groupByTypeSections && q.type !== lastSectionType) {
      lastSectionType = q.type;
      const sectionHeading =
        QUESTION_TYPE_SECTION_TITLE[q.type] || `Section: ${formatQuestionTypeLabel(q.type)} Questions`;
      children.push(
        new Paragraph({
          children: [
            new TextRun({
              text: sectionHeading,
              bold: true,
              size: 24,
              color: THEME_HEX.indigoDark,
            }),
          ],
          spacing: { before: idx === 0 ? 120 : 280, after: 100 },
          border: {
            bottom: { style: BorderStyle.SINGLE, size: 12, color: THEME_HEX.indigo },
          },
        })
      );
    }

    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: `Q${idx + 1}. `,
            bold: true,
            size: 22,
            color: THEME_HEX.indigo,
          }),
          new TextRun({
            text: `[${formatQuestionTypeLabel(q.type)} · ${q.bloomLevel} · ${q.difficulty.toUpperCase()} · ${q.marks ?? 5} pts] `,
            bold: true,
            size: 19,
            color: THEME_HEX.slate500,
          }),
          new TextRun({
            text: q.prompt,
            bold: true,
            size: 21,
            color: THEME_HEX.slate900,
          }),
        ],
        spacing: { before: 200, after: 100 },
      })
    );

    if (q.options && q.options.length > 0) {
      q.options.forEach((opt, optIdx) => {
        const letter = String.fromCharCode(65 + optIdx);
        children.push(
          new Paragraph({
            children: [
              new TextRun({ text: `   (  )  ${letter}) `, bold: true, size: 20, color: THEME_HEX.slate600 }),
              new TextRun({ text: opt, size: 20, color: THEME_HEX.slate900 }),
            ],
            spacing: { after: 60 },
          })
        );
      });
    } else if (!includeAnswerKey) {
      children.push(
        new Paragraph({
          children: [
            new TextRun({
              text: '   Answer: ______________________________________________________________________________',
              size: 20,
              color: THEME_HEX.slate500,
            }),
          ],
          spacing: { before: 80, after: 60 },
        }),
        new Paragraph({
          children: [
            new TextRun({
              text: '           ______________________________________________________________________________',
              size: 20,
              color: THEME_HEX.slate500,
            }),
          ],
          spacing: { after: 120 },
        })
      );
    }

    if (includeAnswerKey) {
      children.push(
        new Paragraph({
          children: [
            new TextRun({ text: 'Answer Key: ', bold: true, size: 19, color: THEME_HEX.emerald }),
            new TextRun({ text: q.correctAnswer, size: 19, color: THEME_HEX.slate900 }),
          ],
          spacing: { before: 80, after: 40 },
        })
      );

      if (q.explanation) {
        children.push(
          new Paragraph({
            children: [
              new TextRun({ text: 'Explanation: ', italics: true, bold: true, size: 18, color: THEME_HEX.slate500 }),
              new TextRun({ text: q.explanation, italics: true, size: 18, color: THEME_HEX.slate600 }),
            ],
            spacing: { after: 160 },
          })
        );
      }
    }
  });

  const doc = new Document({
    sections: [
      {
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    text: `${universityName} · Powered by AutoQuiz Pro · Page `,
                    size: 16,
                    color: THEME_HEX.slate500,
                  }),
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    size: 16,
                    color: THEME_HEX.slate500,
                  }),
                  new TextRun({
                    text: ' of ',
                    size: 16,
                    color: THEME_HEX.slate500,
                  }),
                  new TextRun({
                    children: [PageNumber.TOTAL_PAGES],
                    size: 16,
                    color: THEME_HEX.slate500,
                  }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  const fileName = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.docx`;
  const blob = await Packer.toBlob(doc);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
  return fileName;
}

interface PdfFlatLeaf {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  code: boolean;
}

interface PdfStyledToken {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  code: boolean;
  isSpace: boolean;
}

function flattenRichSegmentsForPdf(
  segments: RichTextSegment[],
  inherited: { bold: boolean; italic: boolean; underline: boolean; strike: boolean } = {
    bold: false,
    italic: false,
    underline: false,
    strike: false,
  }
): PdfFlatLeaf[] {
  const leaves: PdfFlatLeaf[] = [];
  for (const seg of segments) {
    if (seg.type === 'text') {
      if (seg.text) leaves.push({ text: seg.text, ...inherited, code: false });
    } else if (seg.type === 'code') {
      if (seg.text) leaves.push({ text: seg.text, ...inherited, code: true });
    } else if (seg.type === 'link') {
      if (seg.label) {
        leaves.push({ text: seg.label, ...inherited, underline: true, code: false });
      }
    } else if (seg.type === 'bold') {
      leaves.push(...flattenRichSegmentsForPdf(seg.children, { ...inherited, bold: true }));
    } else if (seg.type === 'italic') {
      leaves.push(...flattenRichSegmentsForPdf(seg.children, { ...inherited, italic: true }));
    } else if (seg.type === 'underline') {
      leaves.push(...flattenRichSegmentsForPdf(seg.children, { ...inherited, underline: true }));
    } else if (seg.type === 'strike') {
      leaves.push(...flattenRichSegmentsForPdf(seg.children, { ...inherited, strike: true }));
    }
  }
  return leaves;
}

function cleanRichLeafTextForPdf(text: string): string {
  return text.replace(/\bundefined%?/gi, '—');
}

function layoutRichLinesForPdf(
  pdf: jsPDF,
  rawText: string,
  maxWidth: number,
  fontSize: number,
  defaultBold = false,
  defaultItalic = false
): PdfStyledToken[][] {
  const segments = parseInlineRichText(cleanRichLeafTextForPdf(rawText));
  const leaves = flattenRichSegmentsForPdf(segments, {
    bold: defaultBold,
    italic: defaultItalic,
    underline: false,
    strike: false,
  });

  const tokens: PdfStyledToken[] = [];
  for (const leaf of leaves) {
    const parts = leaf.text.split(/(\s+)/);
    for (const part of parts) {
      if (!part) continue;
      tokens.push({
        text: part.replace(/\r?\n+/g, ' '),
        bold: leaf.bold,
        italic: leaf.italic,
        underline: leaf.underline,
        strike: leaf.strike,
        code: leaf.code,
        isSpace: /^\s+$/.test(part),
      });
    }
  }

  const measureToken = (tok: PdfStyledToken): number => {
    const fontFamily = tok.code ? 'courier' : 'helvetica';
    const fontStyle =
      tok.bold && tok.italic
        ? 'bolditalic'
        : tok.bold
        ? 'bold'
        : tok.italic
        ? 'italic'
        : 'normal';
    pdf.setFont(fontFamily, fontStyle);
    pdf.setFontSize(tok.code ? Math.max(7.5, fontSize - 0.8) : fontSize);
    return pdf.getTextWidth(tok.text);
  };

  const lines: PdfStyledToken[][] = [];
  let currentLine: PdfStyledToken[] = [];
  let currentW = 0;

  for (const tok of tokens) {
    if (tok.isSpace && currentLine.length === 0) {
      continue;
    }
    const w = measureToken(tok);
    if (!tok.isSpace && w > maxWidth && maxWidth > 20) {
      if (currentLine.length > 0) {
        lines.push(currentLine);
        currentLine = [];
        currentW = 0;
      }
      pdf.setFont(tok.code ? 'courier' : 'helvetica', tok.bold ? 'bold' : 'normal');
      pdf.setFontSize(tok.code ? Math.max(7.5, fontSize - 0.8) : fontSize);
      const chunks = pdf.splitTextToSize(tok.text, maxWidth) as string[];
      for (const ch of chunks) {
        lines.push([{ ...tok, text: ch }]);
      }
      continue;
    }

    if (currentW + w > maxWidth && currentLine.length > 0) {
      // Drop trailing space on completed line
      while (currentLine.length > 0 && currentLine[currentLine.length - 1].isSpace) {
        currentLine.pop();
      }
      if (currentLine.length > 0) {
        lines.push(currentLine);
      }
      currentLine = [];
      currentW = 0;
      if (tok.isSpace) continue;
    }

    currentLine.push(tok);
    currentW += w;
  }

  while (currentLine.length > 0 && currentLine[currentLine.length - 1].isSpace) {
    currentLine.pop();
  }
  if (currentLine.length > 0) {
    lines.push(currentLine);
  }

  return lines.length > 0 ? lines : [[{ text: '', bold: false, italic: false, underline: false, strike: false, code: false, isSpace: false }]];
}

function drawStyledPdfLine(
  pdf: jsPDF,
  line: PdfStyledToken[],
  x: number,
  y: number,
  fontSize: number,
  textColor: [number, number, number] = [15, 23, 42]
) {
  let cursorX = x;
  for (const tok of line) {
    if (!tok.text) continue;
    const fontFamily = tok.code ? 'courier' : 'helvetica';
    const fontStyle =
      tok.bold && tok.italic
        ? 'bolditalic'
        : tok.bold
        ? 'bold'
        : tok.italic
        ? 'italic'
        : 'normal';
    const activeSize = tok.code ? Math.max(7.5, fontSize - 0.8) : fontSize;
    pdf.setFont(fontFamily, fontStyle);
    pdf.setFontSize(activeSize);
    const w = pdf.getTextWidth(tok.text);

    if (tok.code && !tok.isSpace) {
      pdf.setFillColor(241, 245, 249);
      pdf.roundedRect(cursorX - 1.5, y - activeSize + 1.5, w + 3, activeSize + 2.5, 2, 2, 'F');
    }

    pdf.setTextColor(textColor[0], textColor[1], textColor[2]);
    pdf.text(tok.text, cursorX, y);

    if (tok.underline && !tok.isSpace) {
      pdf.setDrawColor(textColor[0], textColor[1], textColor[2]);
      pdf.setLineWidth(0.6);
      pdf.line(cursorX, y + 1.8, cursorX + w, y + 1.8);
    }
    if (tok.strike && !tok.isSpace) {
      pdf.setDrawColor(textColor[0], textColor[1], textColor[2]);
      pdf.setLineWidth(0.6);
      pdf.line(cursorX, y - activeSize * 0.28, cursorX + w, y - activeSize * 0.28);
    }

    cursorX += w;
  }
}

function estimatePlainCellWidth(raw: string): number {
  return raw.replace(/<\/?u>/gi, '').replace(/\*\*\*|\*\*|\*|~~|`/g, '').trim().length;
}

function imageFormatFromDataUrl(dataUrl: string): 'PNG' | 'JPEG' | 'WEBP' {
  if (/^data:image\/png/i.test(dataUrl)) return 'PNG';
  if (/^data:image\/webp/i.test(dataUrl)) return 'WEBP';
  return 'JPEG';
}

export function buildTextPdfDocument(
  title: string,
  subtitle: string,
  bodyText: string,
  universityName?: string,
  figures?: LectureMaterialFigure[]
): jsPDF {
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 44;
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const maxWidth = pageWidth - margin * 2;
  const bottomLimit = pageHeight - 54;
  const uniLabel = safePdfVal(universityName, 'AUTOQUIZ PRO PARTNER UNIVERSITY').toUpperCase();

  // Website indigo top accent bar
  pdf.setFillColor(79, 70, 229);
  pdf.rect(0, 0, pageWidth, 8, 'F');

  let y = 38;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(79, 70, 229);
  pdf.text(`${uniLabel} · AUTOQUIZ PRO`, margin, y);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(100, 116, 139);
  pdf.text(
    `Generated: ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`,
    pageWidth - margin,
    y,
    { align: 'right' }
  );

  y += 20;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(17);
  pdf.setTextColor(15, 23, 42);
  const titleLines = pdf.splitTextToSize(safePdfVal(title, 'Academic Report'), maxWidth) as string[];
  for (const tl of titleLines) {
    pdf.text(tl, margin, y);
    y += 20;
  }

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.setTextColor(100, 116, 139);
  const subtitleLines = pdf.splitTextToSize(safePdfVal(subtitle, 'Official Summary'), maxWidth) as string[];
  for (const sl of subtitleLines) {
    pdf.text(sl, margin, y);
    y += 14;
  }
  y += 2;

  // Indigo divider
  pdf.setDrawColor(79, 70, 229);
  pdf.setLineWidth(1.5);
  pdf.line(margin, y, pageWidth - margin, y);
  y += 20;

  const ensureSpace = (neededHeight: number) => {
    if (y + neededHeight > bottomLimit) {
      pdf.addPage();
      y = 48;
    }
  };

  const renderWrappedRichBlock = (
    raw: string,
    x: number,
    width: number,
    fontSize: number,
    lineHeight: number,
    opts?: { defaultBold?: boolean; defaultItalic?: boolean; color?: [number, number, number] }
  ) => {
    const wrapped = layoutRichLinesForPdf(
      pdf,
      raw,
      width,
      fontSize,
      Boolean(opts?.defaultBold),
      Boolean(opts?.defaultItalic)
    );
    for (const line of wrapped) {
      ensureSpace(lineHeight);
      drawStyledPdfLine(pdf, line, x, y, fontSize, opts?.color || [15, 23, 42]);
      y += lineHeight;
    }
  };

  // Index material figures for inline ![caption](fig:id) references
  const figuresById = new Map<string, LectureMaterialFigure>();
  for (const fig of figures || []) {
    if (fig.id) figuresById.set(fig.id, fig);
  }
  const renderedFigIds = new Set<string>();

  const renderFigureInPdf = (dataUrl: string, caption: string, matchedId?: string) => {
    if (matchedId) renderedFigIds.add(matchedId);
    let rendered = false;
    if (dataUrl && dataUrl.startsWith('data:image/')) {
      try {
        const props = pdf.getImageProperties(dataUrl);
        if (props.width > 0 && props.height > 0) {
          const maxImgW = maxWidth - 20;
          const maxImgH = 250;
          const ratio = Math.min(maxImgW / props.width, maxImgH / props.height, 1);
          const drawW = Math.max(40, props.width * ratio);
          const drawH = Math.max(30, props.height * ratio);

          ensureSpace(drawH + 34);
          const imgX = margin + (maxWidth - drawW) / 2;
          pdf.setDrawColor(226, 232, 240);
          pdf.setFillColor(248, 250, 252);
          pdf.roundedRect(imgX - 6, y - 6, drawW + 12, drawH + 12, 4, 4, 'FD');
          pdf.addImage(dataUrl, imageFormatFromDataUrl(dataUrl), imgX, y, drawW, drawH);
          y += drawH + 16;

          if (caption) {
            pdf.setFont('helvetica', 'italic');
            pdf.setFontSize(8.5);
            pdf.setTextColor(100, 116, 139);
            pdf.text(caption, pageWidth / 2, y, { align: 'center' });
            y += 14;
          }
          rendered = true;
        }
      } catch {
        rendered = false;
      }
    }
    if (!rendered) {
      ensureSpace(22);
      pdf.setFont('helvetica', 'italic');
      pdf.setFontSize(9.5);
      pdf.setTextColor(71, 85, 105);
      pdf.text(`[Figure: ${caption || 'Diagram'}]`, margin, y);
      y += 16;
    }
  };

  const sections = parseLectureSections(bodyText || '');

  for (const section of sections) {
    if (section.badgeLabel || section.title) {
      ensureSpace(34);
      if (section.badgeLabel) {
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8.5);
        const badgeW = pdf.getTextWidth(section.badgeLabel) + 14;
        pdf.setFillColor(238, 242, 255);
        pdf.roundedRect(margin, y - 10, badgeW, 15, 3, 3, 'F');
        pdf.setTextColor(79, 70, 229);
        pdf.text(section.badgeLabel, margin + 7, y + 0.5);
        y += 16;
      }
      if (section.title) {
        renderWrappedRichBlock(section.title, margin, maxWidth, 13, 17, {
          defaultBold: true,
          color: [15, 23, 42],
        });
        y += 4;
      }
    }

    for (const block of section.blocks) {
      if (block.type === 'subheading') {
        y += 4;
        renderWrappedRichBlock(block.text, margin, maxWidth, 12, 16, {
          defaultBold: true,
          color: [15, 23, 42],
        });
        y += 4;
      } else if (block.type === 'paragraph') {
        renderWrappedRichBlock(block.text, margin, maxWidth, 10.5, 15, {
          color: [30, 41, 59],
        });
        y += 5;
      } else if (block.type === 'bullet_list') {
        for (const item of block.items) {
          const itemLine = item.term
            ? `**${item.term}${item.separator || ''}** ${item.body}`.trim()
            : item.body;
          const wrapped = layoutRichLinesForPdf(pdf, itemLine, maxWidth - 18, 10.5, false, false);
          ensureSpace(15);
          pdf.setFillColor(16, 185, 129);
          pdf.circle(margin + 7, y - 3.2, 1.9, 'F');
          for (let li = 0; li < wrapped.length; li += 1) {
            if (li > 0) ensureSpace(15);
            drawStyledPdfLine(pdf, wrapped[li], margin + 18, y, 10.5, [30, 41, 59]);
            y += 15;
          }
          y += 2;
        }
        y += 4;
      } else if (block.type === 'ordered_list') {
        for (let idx = 0; idx < block.items.length; idx += 1) {
          const item = block.items[idx];
          const prefix = item.orderedPrefix || `${idx + 1}.`;
          const itemLine = item.term
            ? `**${item.term}${item.separator || ''}** ${item.body}`.trim()
            : item.body;
          const wrapped = layoutRichLinesForPdf(pdf, itemLine, maxWidth - 24, 10.5, false, false);
          ensureSpace(15);
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(10.5);
          pdf.setTextColor(5, 150, 105);
          pdf.text(prefix, margin + 2, y);
          for (let li = 0; li < wrapped.length; li += 1) {
            if (li > 0) ensureSpace(15);
            drawStyledPdfLine(pdf, wrapped[li], margin + 24, y, 10.5, [30, 41, 59]);
            y += 15;
          }
          y += 2;
        }
        y += 4;
      } else if (block.type === 'table') {
        const colCount = Math.max(
          block.headers.length,
          ...block.rows.map((r) => r.length),
          1
        );
        const colScores = Array.from({ length: colCount }, (_, colIdx) => {
          const headerLen = estimatePlainCellWidth(block.headers[colIdx] || '');
          const cellLens = block.rows.map((r) => estimatePlainCellWidth(r[colIdx] || ''));
          return Math.max(10, Math.min(48, Math.max(headerLen, ...cellLens)));
        });
        const totalScore = colScores.reduce((acc, v) => acc + v, 0) || colCount;
        const minColW = Math.min(68, maxWidth / colCount);
        const rawWidths = colScores.map((s) => Math.max(minColW, (s / totalScore) * maxWidth));
        const widthSum = rawWidths.reduce((a, b) => a + b, 0);
        const colWidths = rawWidths.map((w) => (w / widthSum) * maxWidth);

        const drawTableRow = (cells: string[], isHeader: boolean, rowIdx: number) => {
          const cellFontSize = 9;
          const cellLineHeight = 12.5;
          const cellPadX = 7;
          const cellPadY = 6;
          const wrappedCells = Array.from({ length: colCount }, (_, colIdx) =>
            layoutRichLinesForPdf(
              pdf,
              cells[colIdx] || '',
              Math.max(24, colWidths[colIdx] - cellPadX * 2),
              cellFontSize,
              isHeader,
              false
            )
          );
          const maxLineCount = Math.max(1, ...wrappedCells.map((lines) => lines.length));
          const rowHeight = maxLineCount * cellLineHeight + cellPadY * 2;

          if (y + rowHeight > bottomLimit) {
            pdf.addPage();
            y = 48;
            if (!isHeader) {
              drawTableRow(block.headers, true, -1);
            }
          }

          let cellX = margin;
          for (let c = 0; c < colCount; c += 1) {
            const cw = colWidths[c];
            if (isHeader) {
              pdf.setFillColor(241, 245, 249);
            } else if (rowIdx % 2 === 1) {
              pdf.setFillColor(248, 250, 252);
            } else {
              pdf.setFillColor(255, 255, 255);
            }
            pdf.setDrawColor(203, 213, 225);
            pdf.setLineWidth(0.6);
            pdf.rect(cellX, y, cw, rowHeight, 'FD');

            let lineY = y + cellPadY + cellFontSize - 1;
            for (const line of wrappedCells[c]) {
              drawStyledPdfLine(
                pdf,
                line,
                cellX + cellPadX,
                lineY,
                cellFontSize,
                isHeader ? [15, 23, 42] : [30, 41, 59]
              );
              lineY += cellLineHeight;
            }
            cellX += cw;
          }
          y += rowHeight;
        };

        y += 3;
        drawTableRow(block.headers, true, -1);
        for (let r = 0; r < block.rows.length; r += 1) {
          drawTableRow(block.rows[r], false, r);
        }
        y += 10;
      } else if (block.type === 'code') {
        const codeLines = block.code.split(/\r?\n/);
        pdf.setFont('courier', 'normal');
        pdf.setFontSize(8.8);
        for (const cl of codeLines) {
          const splitCl = pdf.splitTextToSize(cl || ' ', maxWidth - 20) as string[];
          for (const sl of splitCl) {
            ensureSpace(14);
            pdf.setFillColor(248, 250, 252);
            pdf.rect(margin, y - 9.5, maxWidth, 13.5, 'F');
            pdf.setFont('courier', 'normal');
            pdf.setFontSize(8.8);
            pdf.setTextColor(15, 23, 42);
            pdf.text(sl, margin + 8, y);
            y += 13.5;
          }
        }
        y += 8;
      } else if (block.type === 'speaker_notes') {
        const noteText = `**Speaker Notes:** ${block.text}`;
        const wrapped = layoutRichLinesForPdf(pdf, noteText, maxWidth - 20, 9.5, false, true);
        const boxH = wrapped.length * 14 + 10;
        ensureSpace(boxH);
        pdf.setFillColor(255, 251, 235);
        pdf.rect(margin, y - 9, maxWidth, boxH, 'F');
        pdf.setFillColor(245, 158, 11);
        pdf.rect(margin, y - 9, 3, boxH, 'F');
        y += 2;
        for (const line of wrapped) {
          drawStyledPdfLine(pdf, line, margin + 10, y, 9.5, [120, 53, 15]);
          y += 14;
        }
        y += 8;
      } else if (block.type === 'image') {
        const figKey = block.url.startsWith('fig:') ? block.url.slice(4) : '';
        const matchedFig = figKey ? figuresById.get(figKey) : undefined;
        const resolvedUrl = matchedFig?.dataUrl || (block.url.startsWith('data:image/') ? block.url : '');
        renderFigureInPdf(resolvedUrl, matchedFig?.caption || block.caption, matchedFig?.id);
      }
    }
  }

  // Append any unreferenced figures at the end
  const remainingFigs = (figures || []).filter((f) => f.id && !renderedFigIds.has(f.id));
  if (remainingFigs.length > 0) {
    ensureSpace(32);
    y += 4;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12);
    pdf.setTextColor(15, 23, 42);
    pdf.text('Figures & Visual Diagrams', margin, y);
    y += 16;
    for (const fig of remainingFigs) {
      renderFigureInPdf(fig.dataUrl, fig.caption, fig.id);
    }
  }

  const pageCount = pdf.getNumberOfPages();
  const footerUni = safePdfVal(universityName, 'AutoQuiz Pro');
  for (let i = 1; i <= pageCount; i++) {
    pdf.setPage(i);
    pdf.setDrawColor(226, 232, 240);
    pdf.setLineWidth(0.75);
    pdf.line(margin, 805, pageWidth - margin, 805);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(148, 163, 184);
    pdf.text(`${footerUni} · AutoQuiz Pro Academic Document`, margin, 820);
    pdf.text(`Page ${i} of ${pageCount} · Verified Official Document`, pageWidth - margin, 820, { align: 'right' });
  }

  return pdf;
}

export function exportTextToPdf(
  title: string,
  subtitle: string,
  bodyText: string,
  universityName?: string,
  figures?: LectureMaterialFigure[]
): string {
  const pdf = buildTextPdfDocument(title, subtitle, bodyText, universityName, figures);
  const fileName = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`;
  pdf.save(fileName);
  return fileName;
}

export interface StructuredReportMetricCard {
  label: string;
  value: string;
  sublabel: string;
}

export interface StructuredReportPdfPayload {
  institutionName: string;
  reportTitle: string;
  subtitle: string;
  metaRight: string[];
  summaryCards: StructuredReportMetricCard[];
  sectionTitle: string;
  columns: string[];
  rows: (string | number | undefined | null)[][];
  calloutTitle?: string;
  calloutText?: string;
  filename: string;
}

export function exportStructuredReportPdf(payload: StructuredReportPdfPayload): string {
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 36;
  const contentWidth = pageWidth - margin * 2;

  // Website indigo top ribbon
  pdf.setFillColor(79, 70, 229);
  pdf.rect(0, 0, pageWidth, 6, 'F');

  let y = 32;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(79, 70, 229);
  pdf.text(`${safePdfVal(payload.institutionName, 'INSTITUTION').toUpperCase()} · AUTOQUIZ PRO`, margin, y);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(100, 116, 139);
  payload.metaRight.forEach((line, idx) => {
    pdf.text(safePdfVal(line, ''), pageWidth - margin, y + idx * 12, { align: 'right' });
  });

  y += 18;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(17);
  pdf.setTextColor(15, 23, 42);
  pdf.text(safePdfVal(payload.reportTitle, 'Academic Report'), margin, y);

  y += 15;
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9.5);
  pdf.setTextColor(100, 116, 139);
  pdf.text(safePdfVal(payload.subtitle, ''), margin, y);

  y += 14;
  pdf.setDrawColor(79, 70, 229);
  pdf.setLineWidth(1.5);
  pdf.line(margin, y, pageWidth - margin, y);
  y += 16;

  // Summary KPI Cards
  const cards = payload.summaryCards.slice(0, 4);
  const gap = 12;
  const cardW = (contentWidth - gap * (cards.length - 1)) / Math.max(cards.length, 1);
  cards.forEach((card, i) => {
    const cx = margin + i * (cardW + gap);
    pdf.setFillColor(255, 255, 255);
    pdf.setDrawColor(226, 232, 240);
    pdf.setLineWidth(0.9);
    pdf.roundedRect(cx, y, cardW, 58, 6, 6, 'FD');

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.5);
    pdf.setTextColor(100, 116, 139);
    pdf.text(safePdfVal(card.label, '').toUpperCase(), cx + cardW / 2, y + 16, { align: 'center' });

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(16);
    pdf.setTextColor(79, 70, 229);
    pdf.text(safePdfVal(card.value, '0'), cx + cardW / 2, y + 36, { align: 'center' });

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.5);
    pdf.setTextColor(148, 163, 184);
    pdf.text(safePdfVal(card.sublabel, ''), cx + cardW / 2, y + 50, { align: 'center' });
  });
  y += 74;

  // Section header with indigo left bar
  pdf.setFillColor(79, 70, 229);
  pdf.rect(margin, y - 10, 3, 13, 'F');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.setTextColor(15, 23, 42);
  pdf.text(safePdfVal(payload.sectionTitle, 'Statistics Breakdown'), margin + 9, y);
  y += 12;

  // Table dimensions
  const colCount = Math.max(payload.columns.length, 1);
  const colWidths = payload.columns.map((_, idx) => {
    if (colCount === 7) {
      return [110, contentWidth - 110 - 74 * 5, 74, 74, 74, 74, 74][idx];
    }
    if (colCount === 8) {
      return [contentWidth - 70 * 7, 70, 70, 70, 70, 70, 70, 70][idx];
    }
    return contentWidth / colCount;
  });

  const drawTableHeader = (curY: number) => {
    pdf.setFillColor(248, 250, 252);
    pdf.setDrawColor(226, 232, 240);
    pdf.rect(margin, curY, contentWidth, 22, 'FD');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.5);
    pdf.setTextColor(51, 65, 85);
    let x = margin;
    payload.columns.forEach((col, i) => {
      pdf.text(safePdfVal(col, '').slice(0, 24), x + 8, curY + 14);
      x += colWidths[i];
    });
    return curY + 22;
  };

  y = drawTableHeader(y);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  payload.rows.forEach((row) => {
    if (y > pageHeight - 95) {
      pdf.addPage();
      y = 36;
      y = drawTableHeader(y);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8.5);
    }

    pdf.setDrawColor(226, 232, 240);
    pdf.rect(margin, y, contentWidth, 20, 'S');
    let x = margin;
    row.forEach((cell, i) => {
      const textVal = safePdfVal(cell, '0');
      const maxChars = Math.max(10, Math.floor((colWidths[i] - 12) / 4.6));
      pdf.setTextColor(i === 0 ? 79 : 51, i === 0 ? 70 : 65, i === 0 ? 229 : 85);
      pdf.text(textVal.slice(0, maxChars), x + 8, y + 13);
      x += colWidths[i];
    });
    y += 20;
  });

  if (payload.calloutText) {
    y += 14;
    if (y > pageHeight - 85) {
      pdf.addPage();
      y = 40;
    }
    pdf.setFillColor(238, 242, 255);
    pdf.setDrawColor(199, 210, 254);
    pdf.roundedRect(margin, y, contentWidth, 42, 6, 6, 'FD');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.5);
    pdf.setTextColor(49, 46, 129);
    pdf.text(safePdfVal(payload.calloutTitle, 'Academic Evaluation & Accreditation Attainment:'), margin + 12, y + 16);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(67, 56, 202);
    pdf.text(safePdfVal(payload.calloutText, ''), margin + 12, y + 30);
  }

  const pageCount = pdf.getNumberOfPages();
  const instName = safePdfVal(payload.institutionName, 'AutoQuiz Pro');
  for (let i = 1; i <= pageCount; i++) {
    pdf.setPage(i);
    pdf.setDrawColor(226, 232, 240);
    pdf.line(margin, pageHeight - 28, pageWidth - margin, pageHeight - 28);
    pdf.setFontSize(7.5);
    pdf.setTextColor(148, 163, 184);
    pdf.text(`${instName} · AutoQuiz Pro Automated Academic Evaluation`, margin, pageHeight - 14);
    pdf.text(`Page ${i} of ${pageCount} · Verified Official Report`, pageWidth - margin, pageHeight - 14, { align: 'right' });
  }

  const outName = payload.filename.endsWith('.pdf') ? payload.filename : `${payload.filename}.pdf`;
  pdf.save(outName);
  return outName;
}

export function exportQuestionsToPdf(
  title: string,
  courseLabel: string,
  questions: QuestionItem[],
  includeAnswerKey = true,
  meta?: AssessmentExportMeta
): string {
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 40;
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const maxWidth = pageWidth - margin * 2;
  const universityName = safePdfVal(meta?.universityName, 'AutoQuiz Pro Partner University');
  const totalMarks =
    meta?.totalMarks ?? questions.reduce((sum, q) => sum + (q.marks ?? 5), 0);
  const durationLabel = meta?.timeLimitMinutes ? `${meta.timeLimitMinutes} mins` : 'Standard';
  const typeLabel = meta?.assessmentType
    ? meta.assessmentType.charAt(0).toUpperCase() + meta.assessmentType.slice(1)
    : 'Assessment';

  const drawTopRibbon = () => {
    pdf.setFillColor(79, 70, 229);
    pdf.rect(0, 0, pageWidth, 8, 'F');
  };

  drawTopRibbon();

  let y = 34;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(79, 70, 229);
  pdf.text(`${universityName.toUpperCase()}  ·  AUTOQUIZ PRO`, margin, y);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(100, 116, 139);
  pdf.text(
    `${includeAnswerKey ? 'Faculty Paper & Answer Key' : 'Student Examination Paper'} · ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`,
    pageWidth - margin,
    y,
    { align: 'right' }
  );

  y += 20;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(17);
  pdf.setTextColor(15, 23, 42);
  const titleLines = pdf.splitTextToSize(safePdfVal(title, 'Course Assessment'), maxWidth);
  titleLines.forEach((tl: string) => {
    pdf.text(tl, margin, y);
    y += 20;
  });

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9.5);
  pdf.setTextColor(100, 116, 139);
  const subtitleParts = [
    safePdfVal(courseLabel, 'Course'),
    typeLabel,
    `Duration: ${durationLabel}`,
    `Total Marks: ${totalMarks}`,
    ...(meta?.dueDate ? [`Date: ${meta.dueDate}`] : []),
  ];
  pdf.text(subtitleParts.join('  ·  '), margin, y);
  y += 12;

  // Indigo divider
  pdf.setDrawColor(79, 70, 229);
  pdf.setLineWidth(1.5);
  pdf.line(margin, y, pageWidth - margin, y);
  y += 14;

  // Student Name & Roll No Fields Box (Website theme surface)
  pdf.setFillColor(248, 250, 252);
  pdf.setDrawColor(203, 213, 225);
  pdf.setLineWidth(0.9);
  pdf.roundedRect(margin, y, maxWidth, 54, 6, 6, 'FD');

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9);
  pdf.setTextColor(15, 23, 42);
  pdf.text('Student Name:', margin + 12, y + 20);
  pdf.setDrawColor(148, 163, 184);
  pdf.line(margin + 82, y + 22, margin + 280, y + 22);

  pdf.text('Roll No. / Reg ID:', margin + 296, y + 20);
  pdf.line(margin + 382, y + 22, margin + maxWidth - 12, y + 22);

  pdf.text('Section / Term:', margin + 12, y + 42);
  pdf.line(margin + 86, y + 44, margin + 280, y + 44);

  pdf.text(`Obtained Marks:  _______ / ${totalMarks}`, margin + 296, y + 42);
  y += 68;

  if (meta?.instructions) {
    const instLines = pdf.splitTextToSize(`Instructions: ${meta.instructions}`, maxWidth - 24);
    const boxH = Math.max(30, instLines.length * 13 + 14);
    pdf.setFillColor(238, 242, 255);
    pdf.setDrawColor(199, 210, 254);
    pdf.roundedRect(margin, y, maxWidth, boxH, 5, 5, 'FD');
    pdf.setFillColor(79, 70, 229);
    pdf.rect(margin, y, 3, boxH, 'F');
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(49, 46, 129);
    instLines.forEach((il: string, i: number) => {
      pdf.text(il, margin + 12, y + 16 + i * 13);
    });
    y += boxH + 16;
  }

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 52) {
      pdf.addPage();
      y = 42;
    }
  };

  let lastSectionType: string | null = null;
  questions.forEach((q, idx) => {
    if (meta?.groupByTypeSections && q.type !== lastSectionType) {
      lastSectionType = q.type;
      const sectionHeading =
        QUESTION_TYPE_SECTION_TITLE[q.type] || `Section: ${formatQuestionTypeLabel(q.type)} Questions`;
      ensureSpace(44);
      y += idx === 0 ? 4 : 14;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(11);
      pdf.setTextColor(55, 48, 163);
      pdf.text(sectionHeading, margin, y);
      y += 6;
      pdf.setDrawColor(79, 70, 229);
      pdf.setLineWidth(1.2);
      pdf.line(margin, y, pageWidth - margin, y);
      y += 14;
    }

    const promptLines = pdf.splitTextToSize(q.prompt, maxWidth - 16);
    ensureSpace(44 + promptLines.length * 14);

    // Question Tag Header
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9.5);
    pdf.setTextColor(79, 70, 229);
    pdf.text(`Q${idx + 1}.`, margin, y);

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.5);
    pdf.setTextColor(100, 116, 139);
    pdf.text(
      `[${formatQuestionTypeLabel(q.type)} · ${q.bloomLevel} · ${q.difficulty.toUpperCase()} · ${q.marks ?? 5} Marks]`,
      margin + 24,
      y
    );
    y += 14;

    // Question Prompt
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.setTextColor(15, 23, 42);
    promptLines.forEach((pl: string) => {
      ensureSpace(16);
      pdf.text(pl, margin + 8, y);
      y += 14;
    });
    y += 4;

    if (q.options && q.options.length > 0) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9.5);
      pdf.setTextColor(51, 65, 85);
      q.options.forEach((opt, optIdx) => {
        const letter = String.fromCharCode(65 + optIdx);
        const optLines = pdf.splitTextToSize(`(  )  ${letter}) ${opt}`, maxWidth - 28);
        optLines.forEach((ol: string) => {
          ensureSpace(15);
          pdf.text(ol, margin + 16, y);
          y += 14;
        });
      });
    } else if (!includeAnswerKey) {
      ensureSpace(44);
      pdf.setDrawColor(203, 213, 225);
      pdf.setLineWidth(0.75);
      pdf.line(margin + 12, y + 14, pageWidth - margin, y + 14);
      pdf.line(margin + 12, y + 32, pageWidth - margin, y + 32);
      y += 42;
    }

    if (includeAnswerKey) {
      const ansLines = pdf.splitTextToSize(`Answer Key: ${q.correctAnswer}`, maxWidth - 24);
      const expLines = q.explanation
        ? pdf.splitTextToSize(`Explanation: ${q.explanation}`, maxWidth - 24)
        : [];
      const keyBoxH = ansLines.length * 13 + expLines.length * 12 + 14;
      ensureSpace(keyBoxH + 8);
      pdf.setFillColor(248, 250, 252);
      pdf.setDrawColor(226, 232, 240);
      pdf.roundedRect(margin + 8, y, maxWidth - 8, keyBoxH, 4, 4, 'FD');

      let ky = y + 13;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8.5);
      pdf.setTextColor(5, 150, 105);
      ansLines.forEach((al: string) => {
        pdf.text(al, margin + 16, ky);
        ky += 13;
      });
      if (expLines.length > 0) {
        pdf.setFont('helvetica', 'italic');
        pdf.setFontSize(8.5);
        pdf.setTextColor(71, 85, 105);
        expLines.forEach((el: string) => {
          pdf.text(el, margin + 16, ky);
          ky += 12;
        });
      }
      y += keyBoxH + 8;
    }

    y += 8;
  });

  const pageCount = pdf.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    pdf.setPage(i);
    pdf.setDrawColor(226, 232, 240);
    pdf.setLineWidth(0.75);
    pdf.line(margin, pageHeight - 36, pageWidth - margin, pageHeight - 36);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(148, 163, 184);
    pdf.text(`${universityName} · Powered by AutoQuiz Pro`, margin, pageHeight - 22);
    pdf.text(`Page ${i} of ${pageCount} · Official Assessment`, pageWidth - margin, pageHeight - 22, { align: 'right' });
  }

  const fileName = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`;
  pdf.save(fileName);
  return fileName;
}

function escapeXml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtmlInCdata(str: string): string {
  // Neutralize both HTML/script tags and CDATA terminator breakout sequences
  return escapeXml(String(str ?? '')).replace(/\]\]>/g, ']]&gt;');
}

function sanitizeExportFilename(raw: string, fallback: string, ext: string): string {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  const base = cleaned || fallback;
  return base.endsWith(ext) ? base : `${base}${ext}`;
}

export function exportAssessmentToMoodleXml(
  title: string,
  courseCode: string,
  questions: QuestionItem[],
  universityName?: string
): string {
  const blocks = questions.map((q, idx) => {
    const qName = `${courseCode} Q${idx + 1} (${q.bloomLevel})`;
    const marks = q.marks ?? 5;
    if (q.type === 'mcq' && q.options.length > 0) {
      const answersXml = q.options
        .map((opt) => {
          const isCorrect = opt.trim() === q.correctAnswer.trim();
          return `    <answer fraction="${isCorrect ? '100' : '0'}" format="plain_text">
      <text>${escapeXml(opt)}</text>
      <feedback format="plain_text"><text>${isCorrect ? 'Correct.' : 'Review module material.'}</text></feedback>
    </answer>`;
        })
        .join('\n');
      return `  <question type="multichoice">
    <name><text>${escapeXml(qName)}</text></name>
    <questiontext format="html"><text><![CDATA[<p>${escapeHtmlInCdata(q.prompt)}</p>]]></text></questiontext>
    <generalfeedback format="html"><text><![CDATA[<p>${escapeHtmlInCdata(q.explanation || '')}</p>]]></text></generalfeedback>
    <defaultgrade>${marks}.0</defaultgrade>
    <single>true</single>
    <shuffleanswers>true</shuffleanswers>
${answersXml}
  </question>`;
    }

    if (q.type === 'short_answer') {
      return `  <question type="shortanswer">
    <name><text>${escapeXml(qName)}</text></name>
    <questiontext format="html"><text><![CDATA[<p>${escapeHtmlInCdata(q.prompt)}</p>]]></text></questiontext>
    <generalfeedback format="html"><text><![CDATA[<p>${escapeHtmlInCdata(q.explanation || '')}</p>]]></text></generalfeedback>
    <defaultgrade>${marks}.0</defaultgrade>
    <answer fraction="100" format="plain_text">
      <text>${escapeXml(q.correctAnswer)}</text>
    </answer>
  </question>`;
    }

    return `  <question type="essay">
    <name><text>${escapeXml(qName)}</text></name>
    <questiontext format="html"><text><![CDATA[<p>${escapeHtmlInCdata(q.prompt)}</p>]]></text></questiontext>
    <generalfeedback format="html"><text><![CDATA[<p>Reference Answer: ${escapeHtmlInCdata(q.correctAnswer)}</p>]]></text></generalfeedback>
    <defaultgrade>${marks}.0</defaultgrade>
  </question>`;
  });

  const uniBanner = universityName ? ` | University: ${escapeXml(universityName)}` : '';
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<quiz>
  <!-- Exported from AutoQuiz Pro${uniBanner} | Assessment: ${escapeXml(title)} -->
  <question type="category">
    <category><text>$course$/top/${escapeXml(universityName ? `${universityName}/` : '')}${escapeXml(courseCode)}</text></category>
  </question>
${blocks.join('\n')}
</quiz>
`;
  const fileName = sanitizeExportFilename(`${title}-moodle`, 'assessment-moodle', '.xml');
  const blob = new Blob([xml], { type: 'application/xml;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
  return fileName;
}

export function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportRowsToCsv(
  filename: string,
  headers: string[],
  rows: (string | number | boolean | undefined)[][],
  meta?: CsvExportMeta
) {
  const escape = (val: string | number | boolean | undefined) => {
    let str = val === undefined || val === null ? '' : String(val);
    if (/^[\s]*[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const prefixLines: string[] = [];
  if (meta?.universityName || meta?.reportTitle) {
    prefixLines.push(
      ['University', meta.universityName || 'AutoQuiz Pro Partner University', 'Platform', 'AutoQuiz Pro']
        .map(escape)
        .join(',')
    );
    if (meta.reportTitle) {
      prefixLines.push(
        ['Report', meta.reportTitle, 'Generated', new Date().toISOString().slice(0, 10)]
          .map(escape)
          .join(',')
      );
    }
    if (meta.includeStudentFields) {
      prefixLines.push(
        ['Student Name', '________________________', 'Roll No', '________________']
          .map(escape)
          .join(',')
      );
    }
    prefixLines.push('');
  }

  const csvContent = [
    ...prefixLines,
    headers.map(escape).join(','),
    ...rows.map((r) => r.map(escape).join(',')),
  ].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const fileName = sanitizeExportFilename(filename, 'export', '.csv');
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

export function parseCsvText(rawText: string): { headers: string[]; rows: Record<string, string>[] } {
  const forbiddenKeys = new Set(['__proto__', 'constructor', 'prototype']);
  const maxRows = 500;
  const maxCols = 50;
  const lines = rawText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return { headers: [], rows: [] };
  const rawHeaders = lines[0]
    .split(',')
    .slice(0, maxCols)
    .map((h) => h.trim().replace(/^"|"$/g, ''));
  const headers = rawHeaders.filter((h) => Boolean(h) && !forbiddenKeys.has(h.toLowerCase()));
  const rows = lines.slice(1, maxRows + 1).map((line) => {
    const cols = line
      .split(',')
      .slice(0, maxCols)
      .map((c) => c.trim().replace(/^"|"$/g, '').replace(/\0/g, ''));
    const record: Record<string, string> = Object.create(null);
    rawHeaders.forEach((h, i) => {
      if (!h || forbiddenKeys.has(h.toLowerCase())) return;
      record[h] = cols[i] || '';
    });
    return record;
  });
  return { headers, rows };
}
