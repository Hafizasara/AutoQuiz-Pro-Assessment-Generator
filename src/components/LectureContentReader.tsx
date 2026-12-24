import React, { useState } from 'react';
import { X, ZoomIn } from 'lucide-react';
import type { LectureMaterialFigure } from '../types';
import { sanitizeSafeUrl } from '../utils/xssProtection';
import {
  type FormattedLectureBlock,
  type RichTextSegment,
  parseInlineRichText,
  parseLectureSections,
} from '../utils/lectureContentFormatter';

const SAFE_BASE64_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$/i;

export function resolveSafeFigureImageSrc(rawSrc?: string | null): string | null {
  if (typeof rawSrc !== 'string') return null;
  const trimmed = rawSrc.trim();
  if (!trimmed) return null;
  if (SAFE_BASE64_IMAGE_RE.test(trimmed)) return trimmed;
  const safeUrl = sanitizeSafeUrl(trimmed);
  return safeUrl === '#' ? null : safeUrl;
}

function renderRichSegments(segments: RichTextSegment[], keyPrefix = 'seg'): React.ReactNode {
  return segments.map((seg, idx) => {
    const key = `${keyPrefix}_${idx}`;
    switch (seg.type) {
      case 'text':
        return <React.Fragment key={key}>{seg.text}</React.Fragment>;
      case 'bold':
        return (
          <strong key={key} className="font-semibold text-[#0F172A] dark:text-slate-100">
            {renderRichSegments(seg.children, key)}
          </strong>
        );
      case 'italic':
        return (
          <em key={key} className="italic">
            {renderRichSegments(seg.children, key)}
          </em>
        );
      case 'underline':
        return (
          <u key={key} className="underline decoration-slate-500/80 dark:decoration-slate-400 underline-offset-2">
            {renderRichSegments(seg.children, key)}
          </u>
        );
      case 'strike':
        return (
          <del key={key} className="line-through text-[#64748B] dark:text-slate-400">
            {renderRichSegments(seg.children, key)}
          </del>
        );
      case 'code':
        return (
          <code
            key={key}
            className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 font-mono text-[13px] text-emerald-800 dark:text-emerald-300"
          >
            {seg.text}
          </code>
        );
      case 'link': {
        const safeHref = sanitizeSafeUrl(seg.href);
        if (safeHref === '#') {
          return <React.Fragment key={key}>{seg.label}</React.Fragment>;
        }
        return (
          <a
            key={key}
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className="text-emerald-700 dark:text-emerald-400 underline underline-offset-2 hover:text-emerald-800 dark:hover:text-emerald-300"
          >
            {seg.label}
          </a>
        );
      }
      default:
        return null;
    }
  });
}

export function LectureInlineText({ text }: { text: string }) {
  if (!text) return null;
  const segments = parseInlineRichText(text);
  return <>{renderRichSegments(segments)}</>;
}

function LectureFigureBox({
  src,
  caption,
  onZoom,
}: {
  src: string;
  caption: string;
  onZoom?: (src: string, caption: string) => void;
}) {
  return (
    <figure className="my-2 rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3 space-y-2">
      <div className="relative group">
        <img
          src={src}
          alt={caption || 'Lecture figure'}
          referrerPolicy="no-referrer"
          onClick={() => onZoom?.(src, caption || 'Lecture figure')}
          className={`max-h-[420px] w-auto mx-auto rounded object-contain bg-white ${
            onZoom ? 'cursor-zoom-in' : ''
          }`}
        />
        {onZoom && (
          <button
            type="button"
            onClick={() => onZoom(src, caption || 'Lecture figure')}
            aria-label="Enlarge figure"
            className="opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-2 right-2 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-900/80 text-white text-[11px] font-medium cursor-pointer"
          >
            <ZoomIn className="w-3 h-3" />
            <span>Zoom</span>
          </button>
        )}
      </div>
      {caption && (
        <figcaption className="text-xs text-[#64748B] dark:text-slate-400 text-center">
          {caption}
        </figcaption>
      )}
    </figure>
  );
}

export function LectureBlockRenderer({
  block,
  figureMap,
  onZoomImage,
}: {
  block: FormattedLectureBlock;
  figureMap?: Map<string, LectureMaterialFigure>;
  onZoomImage?: (src: string, caption: string) => void;
}) {
  if (block.type === 'bullet_list') {
    return (
      <ul className="space-y-2">
        {block.items.map((item, idx) => (
          <li key={idx} className="flex items-start gap-2.5 text-[15px] leading-7">
            <span
              className="mt-2.5 w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400 shrink-0"
              aria-hidden="true"
            />
            <span className="min-w-0">
              {item.term ? (
                <>
                  <strong className="font-semibold text-[#0F172A] dark:text-slate-100">
                    <LectureInlineText text={item.term} />
                    {item.separator}
                  </strong>{' '}
                  <LectureInlineText text={item.body} />
                </>
              ) : (
                <LectureInlineText text={item.body} />
              )}
            </span>
          </li>
        ))}
      </ul>
    );
  }

  if (block.type === 'ordered_list') {
    return (
      <ol className="space-y-2">
        {block.items.map((item, idx) => (
          <li key={idx} className="flex items-start gap-2.5 text-[15px] leading-7">
            <span className="font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums shrink-0">
              {item.orderedPrefix || `${idx + 1}.`}
            </span>
            <span className="min-w-0">
              {item.term ? (
                <>
                  <strong className="font-semibold text-[#0F172A] dark:text-slate-100">
                    <LectureInlineText text={item.term} />
                    {item.separator}
                  </strong>{' '}
                  <LectureInlineText text={item.body} />
                </>
              ) : (
                <LectureInlineText text={item.body} />
              )}
            </span>
          </li>
        ))}
      </ol>
    );
  }

  if (block.type === 'table') {
    return (
      <div className="my-2 overflow-x-auto rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900/80 shadow-2xs">
        <table className="w-full border-collapse text-left text-[13.5px] leading-6">
          <thead>
            <tr className="bg-slate-100/90 dark:bg-slate-800/90 border-b border-[#E2E8F0] dark:border-slate-700">
              {block.headers.map((header, hIdx) => {
                const align = block.alignments?.[hIdx] || 'left';
                const alignCls =
                  align === 'center' ? 'text-center' : align === 'right' ? 'text-right' : 'text-left';
                return (
                  <th
                    key={hIdx}
                    className={`px-3.5 py-2.5 font-semibold text-[#0F172A] dark:text-slate-100 border-r last:border-r-0 border-[#E2E8F0] dark:border-slate-700 ${alignCls}`}
                  >
                    <LectureInlineText text={header} />
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
            {block.rows.map((row, rIdx) => (
              <tr
                key={rIdx}
                className="odd:bg-white even:bg-slate-50/50 dark:odd:bg-slate-900/40 dark:even:bg-slate-800/30 hover:bg-emerald-50/30 dark:hover:bg-emerald-950/20 transition-colors"
              >
                {block.headers.map((_, cIdx) => {
                  const align = block.alignments?.[cIdx] || 'left';
                  const alignCls =
                    align === 'center' ? 'text-center' : align === 'right' ? 'text-right' : 'text-left';
                  return (
                    <td
                      key={cIdx}
                      className={`px-3.5 py-2.5 text-[#1E293B] dark:text-slate-200 border-r last:border-r-0 border-[#E2E8F0] dark:border-slate-800 align-top ${alignCls}`}
                    >
                      <LectureInlineText text={row[cIdx] ?? ''} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (block.type === 'code') {
    return (
      <div className="my-2 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-slate-950 text-slate-100 overflow-hidden">
        {block.language && (
          <div className="px-3.5 py-1.5 text-[11px] font-mono uppercase tracking-wide text-slate-400 bg-slate-900 border-b border-slate-800">
            {block.language}
          </div>
        )}
        <pre className="p-3.5 text-[13px] leading-6 font-mono overflow-x-auto whitespace-pre">
          <code>{block.code}</code>
        </pre>
      </div>
    );
  }

  if (block.type === 'subheading') {
    return (
      <h5 className="text-[15.5px] font-semibold text-[#0F172A] dark:text-slate-100 leading-7 pt-1">
        <LectureInlineText text={block.text} />
      </h5>
    );
  }

  if (block.type === 'speaker_notes') {
    return (
      <div className="pt-2.5 mt-2 border-t border-[#E2E8F0] dark:border-slate-800 text-[14px] leading-6 text-[#475569] dark:text-slate-400">
        <strong className="font-semibold text-[#0F172A] dark:text-slate-200">Speaker Notes:</strong>{' '}
        <LectureInlineText text={block.text} />
      </div>
    );
  }

  if (block.type === 'image') {
    let rawSrc = block.url;
    let caption = block.caption;
    if (block.url.startsWith('fig:')) {
      const figId = block.url.slice(4);
      const fig = figureMap?.get(figId);
      if (!fig) return null;
      rawSrc = fig.dataUrl;
      if (!caption) caption = fig.caption;
    }
    const safeSrc = resolveSafeFigureImageSrc(rawSrc);
    if (!safeSrc) return null;
    return <LectureFigureBox src={safeSrc} caption={caption || 'Lecture figure'} onZoom={onZoomImage} />;
  }

  return (
    <p className="text-[15px] leading-7">
      <LectureInlineText text={block.text} />
    </p>
  );
}

export function LectureContentReader({
  contentText,
  figures,
  fallbackFileDataUrl,
  materialTitle,
  compact = false,
}: {
  contentText?: string | null;
  figures?: LectureMaterialFigure[];
  fallbackFileDataUrl?: string | null;
  materialTitle?: string;
  compact?: boolean;
}) {
  const [zoomedFigure, setZoomedFigure] = useState<{ src: string; caption: string } | null>(null);

  const sections = parseLectureSections(contentText);
  const validFigures = (figures || []).filter((f) => Boolean(resolveSafeFigureImageSrc(f.dataUrl)));
  const figureMap = new Map<string, LectureMaterialFigure>(validFigures.map((f) => [f.id, f]));
  const fallbackFileImg = resolveSafeFigureImageSrc(fallbackFileDataUrl);

  // Track any figures already placed inline inside text via `![...](fig:<id>)` so we don't duplicate them
  const inlineRenderedFigIds = new Set<string>();
  for (const sec of sections) {
    for (const blk of sec.blocks) {
      if (blk.type === 'image' && blk.url.startsWith('fig:')) {
        const figId = blk.url.slice(4);
        if (figureMap.has(figId)) {
          inlineRenderedFigIds.add(figId);
        }
      }
    }
  }

  const mappedSlideNumbers = new Set(
    sections.map((s) => s.slideNumber).filter((n): n is number => typeof n === 'number')
  );
  const mappedPageNumbers = new Set(
    sections.map((s) => s.pageNumber).filter((n): n is number => typeof n === 'number')
  );

  const unmappedFigures = validFigures.filter((f) => {
    if (inlineRenderedFigIds.has(f.id)) return false;
    const mappedToSlide = typeof f.slideNumber === 'number' && mappedSlideNumbers.has(f.slideNumber);
    const mappedToPage = typeof f.pageNumber === 'number' && mappedPageNumbers.has(f.pageNumber);
    return !mappedToSlide && !mappedToPage;
  });

  if (sections.length === 0 && unmappedFigures.length === 0 && !fallbackFileImg) {
    return (
      <div className="p-4 rounded-xl border border-dashed border-[#E2E8F0] dark:border-slate-800 text-xs text-[#64748B] dark:text-slate-400">
        No readable text or visual figures available in this material.
      </div>
    );
  }

  const openZoom = (src: string, caption: string) => setZoomedFigure({ src, caption });

  return (
    <>
      <div className={compact ? 'space-y-3' : 'space-y-4'}>
        {sections.length > 0 && (
          <div className={compact ? 'space-y-3' : 'space-y-4'}>
            {sections.map((section, sIdx) => {
              const sectionFigures = validFigures.filter((f) => {
                if (inlineRenderedFigIds.has(f.id)) return false;
                if (typeof section.slideNumber === 'number' && f.slideNumber === section.slideNumber) {
                  return true;
                }
                if (typeof section.pageNumber === 'number' && f.pageNumber === section.pageNumber) {
                  return true;
                }
                return false;
              });

              const hasTables = section.blocks.some((b) => b.type === 'table');

              return (
                <article
                  key={`sec_${sIdx}`}
                  className={`${
                    compact ? 'p-4' : 'p-5 sm:p-6'
                  } rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3`}
                >
                  {(section.badgeLabel || section.title) && (
                    <header className="space-y-2 pb-2 border-b border-[#F1F5F9] dark:border-slate-800/80">
                      {section.badgeLabel && (
                        <div>
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/70 tabular-nums">
                            {section.badgeLabel}
                          </span>
                        </div>
                      )}
                      {section.title && (
                        <h4 className="text-[18px] font-bold leading-snug text-[#0F172A] dark:text-slate-100">
                          <LectureInlineText text={section.title} />
                        </h4>
                      )}
                    </header>
                  )}

                  {section.blocks.length > 0 && (
                    <div
                      className={`${
                        hasTables ? 'max-w-full' : 'max-w-[68ch]'
                      } text-[15px] leading-7 text-[#1E293B] dark:text-slate-200 space-y-3`}
                    >
                      {section.blocks.map((block, bIdx) => (
                        <LectureBlockRenderer
                          key={bIdx}
                          block={block}
                          figureMap={figureMap}
                          onZoomImage={openZoom}
                        />
                      ))}
                    </div>
                  )}

                  {sectionFigures.length > 0 && (
                    <div className="pt-2 grid grid-cols-1 gap-3 max-w-[68ch]">
                      {sectionFigures.map((fig) => {
                        const safeSrc = resolveSafeFigureImageSrc(fig.dataUrl);
                        if (!safeSrc) return null;
                        return (
                          <LectureFigureBox
                            key={fig.id}
                            src={safeSrc}
                            caption={fig.caption}
                            onZoom={openZoom}
                          />
                        );
                      })}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}

        {(unmappedFigures.length > 0 || fallbackFileImg) && (
          <div className="p-5 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
            <div className="text-[11px] font-mono font-bold text-[#64748B] dark:text-slate-400">
              MATERIAL FIGURES
            </div>
            <div className="grid grid-cols-1 gap-3 max-w-[68ch]">
              {unmappedFigures.map((fig) => {
                const safeSrc = resolveSafeFigureImageSrc(fig.dataUrl);
                if (!safeSrc) return null;
                return (
                  <LectureFigureBox
                    key={fig.id}
                    src={safeSrc}
                    caption={fig.caption}
                    onZoom={openZoom}
                  />
                );
              })}
              {fallbackFileImg && (
                <LectureFigureBox
                  src={fallbackFileImg}
                  caption={materialTitle || 'Material Figure'}
                  onZoom={openZoom}
                />
              )}
            </div>
          </div>
        )}
      </div>

      {zoomedFigure && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setZoomedFigure(null)}
        >
          <div
            className="relative max-w-4xl w-full max-h-[90vh] bg-white dark:bg-slate-900 rounded-2xl border border-[#E2E8F0] dark:border-slate-700 p-4 flex flex-col items-center gap-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setZoomedFigure(null)}
              aria-label="Close figure preview"
              className="self-end p-1.5 rounded-lg text-[#64748B] hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={zoomedFigure.src}
              alt={zoomedFigure.caption}
              className="max-h-[75vh] w-auto object-contain rounded bg-white"
            />
            {zoomedFigure.caption && (
              <div className="text-xs font-medium text-[#475569] dark:text-slate-300 text-center">
                {zoomedFigure.caption}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
