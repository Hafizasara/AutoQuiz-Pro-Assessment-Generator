import React, { useId, useState } from 'react';

export interface BarDatum {
  label: string;
  value: number;
  secondary?: string;
}

function toSafeNonNegative(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

function formatCompactAxisValue(value: number): string {
  if (!Number.isFinite(value)) return '0';
  if (value >= 10000) return `${(value / 1000).toFixed(value % 1000 === 0 ? 0 : 1)}k`;
  return Math.round(value).toLocaleString();
}

export function BarChartCard({
  title,
  subtitle,
  data,
  color = '#4F46E5',
  unit = '',
  emptyLabel = 'No chart data available yet.',
}: {
  title: string;
  subtitle?: string;
  data: BarDatum[];
  color?: string;
  unit?: string;
  emptyLabel?: string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const safeData = data.map((item) => ({
    ...item,
    value: toSafeNonNegative(item.value),
  }));
  const maxVal = Math.max(...safeData.map((d) => d.value), 1);
  const isDefaultSlateDark = color.trim().toUpperCase() === '#0F172A';
  const useScrollTrack = safeData.length > 7;

  return (
    <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex items-start justify-between gap-4 mb-3">
        <div>
          <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">{title}</h3>
          {subtitle && <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">{subtitle}</p>}
        </div>
        <div className="h-6 flex items-center shrink-0">
          {hoveredIdx !== null && safeData[hoveredIdx] ? (
            <div className="bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 text-white text-[11px] font-mono tabular-nums px-2.5 py-1 rounded-md whitespace-nowrap shadow-xs">
              {safeData[hoveredIdx].label}: {safeData[hoveredIdx].value.toLocaleString()}
              {unit}
              {safeData[hoveredIdx].secondary ? ` · ${safeData[hoveredIdx].secondary}` : ''}
            </div>
          ) : (
            <span className="text-[11px] text-[#94A3B8] dark:text-slate-500 hidden sm:inline">Hover bar for details</span>
          )}
        </div>
      </div>

      {safeData.length === 0 ? (
        <div className="h-48 flex items-center justify-center text-xs text-[#64748B] dark:text-slate-400 border border-dashed border-[#E2E8F0] dark:border-slate-800 rounded-lg">
          {emptyLabel}
        </div>
      ) : (
        <div className="overflow-x-auto pb-1">
          <div className={useScrollTrack ? 'min-w-[540px]' : 'w-full'}>
            <div className="relative h-48 flex items-end gap-3 pt-4 pb-2 border-b border-[#E2E8F0] dark:border-slate-800">
              {/* Minimal dashed gridlines */}
              <div className="pointer-events-none absolute inset-x-0 top-4 bottom-2 flex flex-col justify-between">
                {[0, 1, 2, 3].map((row) => (
                  <div key={row} className="border-t border-dashed border-[#F1F5F9] dark:border-slate-800/80 w-full" />
                ))}
              </div>

              {safeData.map((item, idx) => {
                const heightPct =
                  item.value === 0 ? 4 : Math.min(100, Math.max(Math.round((item.value / maxVal) * 100), 6));
                const isHovered = hoveredIdx === idx;
                return (
                  <div
                    key={`${item.label}-${idx}`}
                    className="relative z-10 flex-1 min-w-[44px] flex flex-col items-center justify-end h-full group cursor-pointer"
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                  >
                    <div className="text-[10px] font-mono tabular-nums font-semibold text-[#64748B] dark:text-slate-400 mb-1 shrink-0 leading-none">
                      {item.value.toLocaleString()}
                      {unit}
                    </div>
                    <div className="w-full flex-1 min-h-0 flex items-end justify-center">
                      <div
                        style={isDefaultSlateDark ? { height: `${heightPct}%` } : { height: `${heightPct}%`, backgroundColor: color }}
                        className={`w-full max-w-[44px] rounded-t-md transition-[opacity,transform] duration-150 ${
                          isDefaultSlateDark ? 'bg-[#0F172A] dark:bg-indigo-400' : ''
                        } ${isHovered ? 'opacity-100 ring-2 ring-indigo-300/60 dark:ring-indigo-400/50' : 'opacity-90'}`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center gap-3 mt-2">
              {safeData.map((item, idx) => (
                <div
                  key={`${item.label}-lbl-${idx}`}
                  title={item.label}
                  className={`flex-1 min-w-[44px] text-center text-[11px] font-medium truncate ${
                    hoveredIdx === idx
                      ? 'text-[#0F172A] dark:text-slate-100 font-semibold'
                      : 'text-[#64748B] dark:text-slate-400'
                  }`}
                >
                  {item.label}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function AreaTrendChart({
  title,
  subtitle,
  points,
  color = '#4F46E5',
}: {
  title: string;
  subtitle?: string;
  points: { label: string; value: number }[];
  color?: string;
}) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const reactUid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const gradId = `area-grad-${reactUid}`;

  const safePoints = points.map((p) => ({
    label: p.label || '',
    value: toSafeNonNegative(p.value),
  }));

  const width = 460;
  const height = 172;
  const padLeft = 36;
  const padRight = 22;
  const padTop = 16;
  const padBottom = 28;
  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;

  const maxRaw = Math.max(...safePoints.map((p) => p.value), 1);
  const yCeiling = maxRaw <= 1 ? 1 : Math.ceil(maxRaw * 1.1);

  const coords = safePoints.map((p, i) => {
    const x =
      safePoints.length <= 1
        ? padLeft + plotWidth / 2
        : padLeft + (i / (safePoints.length - 1)) * plotWidth;
    const y = padTop + plotHeight - (p.value / Math.max(yCeiling, 1)) * plotHeight;
    return { ...p, x, y };
  });

  const baselineY = padTop + plotHeight;
  const linePath =
    coords.length >= 2
      ? coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ')
      : coords.length === 1
        ? `M ${padLeft} ${coords[0].y.toFixed(1)} L ${width - padRight} ${coords[0].y.toFixed(1)}`
        : '';
  const areaPath =
    coords.length >= 2
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${baselineY.toFixed(1)} L ${coords[0].x.toFixed(1)} ${baselineY.toFixed(1)} Z`
      : coords.length === 1
        ? `M ${padLeft} ${coords[0].y.toFixed(1)} L ${width - padRight} ${coords[0].y.toFixed(1)} L ${width - padRight} ${baselineY.toFixed(1)} L ${padLeft} ${baselineY.toFixed(1)} Z`
        : '';

  const labelStep = coords.length > 8 ? Math.ceil(coords.length / 6) : 1;
  const activePoint = activeIdx !== null ? coords[activeIdx] : null;

  return (
    <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex items-start justify-between gap-3 mb-2">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">{title}</h3>
          {subtitle && <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">{subtitle}</p>}
        </div>
        <div className="h-7 flex items-center shrink-0">
          {activePoint ? (
            <div className="bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 text-white text-xs font-mono tabular-nums px-2.5 py-1 rounded-md whitespace-nowrap">
              {activePoint.label}: {activePoint.value.toLocaleString()}
            </div>
          ) : (
            <span className="text-[11px] text-[#94A3B8] dark:text-slate-500 whitespace-nowrap hidden sm:inline">
              Hover point
            </span>
          )}
        </div>
      </div>

      {coords.length === 0 ? (
        <div className="h-44 flex items-center justify-center text-xs text-[#64748B] dark:text-slate-400 border border-dashed border-[#E2E8F0] dark:border-slate-800 rounded-lg">
          No trend data recorded yet.
        </div>
      ) : (
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-44 select-none">
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.22" />
              <stop offset="100%" stopColor={color} stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
            const y = padTop + ratio * plotHeight;
            const tickVal = (1 - ratio) * yCeiling;
            return (
              <g key={ratio}>
                <line
                  x1={padLeft}
                  x2={width - padRight}
                  y1={y}
                  y2={y}
                  className={ratio === 1 ? 'stroke-[#E2E8F0] dark:stroke-slate-700' : 'stroke-[#F1F5F9] dark:stroke-slate-800'}
                  strokeDasharray={ratio === 1 ? undefined : '4 4'}
                />
                <text
                  x={padLeft - 6}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="9"
                  fill="#94A3B8"
                  fontFamily="monospace"
                >
                  {formatCompactAxisValue(tickVal)}
                </text>
              </g>
            );
          })}

          {activePoint && (
            <line
              x1={activePoint.x}
              x2={activePoint.x}
              y1={padTop}
              y2={baselineY}
              stroke={color}
              strokeOpacity="0.3"
              strokeDasharray="3 3"
            />
          )}

          {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke={color}
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={coords.length === 1 ? '4 4' : undefined}
            />
          )}

          {coords.map((c, i) => {
            const showLabel = i % labelStep === 0 || i === coords.length - 1;
            const truncatedLabel = c.label.length > 10 ? `${c.label.slice(0, 9)}…` : c.label;
            return (
              <g
                key={`${c.label}-${i}`}
                onMouseEnter={() => setActiveIdx(i)}
                onMouseLeave={() => setActiveIdx(null)}
                className="cursor-pointer"
              >
                <circle cx={c.x} cy={c.y} r="13" fill="transparent" />
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={activeIdx === i ? 5.2 : 3.6}
                  className="fill-white dark:fill-slate-900"
                  stroke={color}
                  strokeWidth="2.3"
                />
                {showLabel && (
                  <text
                    x={c.x}
                    y={height - 8}
                    textAnchor={
                      coords.length === 1
                        ? 'middle'
                        : i === 0
                          ? 'start'
                          : i === coords.length - 1
                            ? 'end'
                            : 'middle'
                    }
                    fontSize="10"
                    fill={activeIdx === i ? color : '#64748B'}
                    fontWeight={activeIdx === i ? '600' : '500'}
                    fontFamily="system-ui, sans-serif"
                  >
                    {truncatedLabel}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

export function MasteryRing({
  percent,
  label,
  color = '#10B981',
  size = 84,
}: {
  percent: number;
  label: string;
  color?: string;
  size?: number;
}) {
  const stroke = 7;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const safePercent = Number.isFinite(percent) ? percent : 0;
  const clamped = Math.min(Math.max(Math.round(safePercent), 0), 100);
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div className="inline-flex items-center gap-3">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            className="stroke-[#E2E8F0] dark:stroke-slate-800"
            strokeWidth={stroke}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth={stroke}
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            strokeLinecap="round"
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center font-mono text-sm font-bold tabular-nums text-[#0F172A] dark:text-slate-100">
          {clamped}%
        </div>
      </div>
      <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">{label}</div>
    </div>
  );
}

export function TopicMasteryHeatmap({
  items,
}: {
  items: { topic: string; score: number }[];
}) {
  const getStepStyle = (score: number) => {
    if (score >= 85) return 'bg-emerald-600 text-white border-emerald-700';
    if (score >= 75) return 'bg-emerald-100 text-emerald-900 border-emerald-200';
    if (score >= 50) return 'bg-indigo-100 text-indigo-900 border-indigo-200';
    return 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800';
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex items-center justify-between gap-4 mb-4">
        <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Topic Mastery Heatmap</h3>
        <span className="text-xs text-[#64748B] dark:text-slate-400">75% unlock threshold</span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {items.map((item, idx) => {
          const safeScore = Math.round(toSafeNonNegative(item.score));
          return (
            <div
              key={`${item.topic}-${idx}`}
              className={`flex items-center justify-between px-3.5 py-2.5 rounded-lg border text-xs font-semibold ${getStepStyle(
                safeScore
              )}`}
            >
              <span className="truncate pr-2">{item.topic}</span>
              <span className="font-mono tabular-nums shrink-0">{safeScore}%</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface DonutSegment {
  label: string;
  value: number;
  color: string;
}

export function DonutChartCard({
  title,
  subtitle,
  segments,
  centerValue,
  centerLabel,
  emptyLabel = 'No assessment attempts recorded yet.',
}: {
  title: string;
  subtitle?: string;
  segments: DonutSegment[];
  centerValue?: string;
  centerLabel?: string;
  emptyLabel?: string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const size = 168;
  const stroke = 22;
  const hoverExtra = 4;
  const radius = (size - stroke - hoverExtra * 2) / 2;
  const circumference = 2 * Math.PI * radius;
  const total = segments.reduce((sum, s) => sum + toSafeNonNegative(s.value), 0);

  let cumulativeFraction = 0;
  const computedSegments = segments.map((seg, idx) => {
    const safeVal = toSafeNonNegative(seg.value);
    const fraction = total > 0 ? safeVal / total : 0;
    const pct = total > 0 ? Math.round(fraction * 100) : 0;
    const dashLength = fraction * circumference;
    const dashOffset = -cumulativeFraction * circumference;
    cumulativeFraction += fraction;
    return {
      ...seg,
      idx,
      safeVal,
      pct,
      dashLength,
      dashOffset,
    };
  });

  const activeSeg = hoveredIdx !== null ? computedSegments[hoveredIdx] : null;
  const displayCenterVal = activeSeg ? `${activeSeg.pct}%` : centerValue ?? `${total}`;
  const displayCenterLabel = activeSeg ? activeSeg.label : centerLabel ?? 'Total';

  return (
    <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between">
      <div className="mb-4">
        <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">{title}</h3>
        {subtitle && <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">{subtitle}</p>}
      </div>

      {total === 0 ? (
        <div className="h-44 flex flex-col items-center justify-center gap-2 border border-dashed border-[#E2E8F0] dark:border-slate-800 rounded-lg text-center px-4">
          <div className="w-12 h-12 rounded-full border-4 border-slate-200 dark:border-slate-800 flex items-center justify-center text-xs font-mono font-bold text-[#64748B] dark:text-slate-400">
            0%
          </div>
          <p className="text-xs text-[#64748B] dark:text-slate-400">{emptyLabel}</p>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row items-center gap-6">
          <div className="relative shrink-0" style={{ width: size, height: size }}>
            <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90 overflow-visible">
              <circle
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                className="stroke-[#F1F5F9] dark:stroke-slate-800"
                strokeWidth={stroke}
              />
              {computedSegments.map((seg) => {
                if (seg.dashLength <= 0) return null;
                const isHovered = hoveredIdx === seg.idx;
                return (
                  <circle
                    key={`${seg.label}-${seg.idx}`}
                    cx={size / 2}
                    cy={size / 2}
                    r={radius}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth={isHovered ? stroke + hoverExtra : stroke}
                    strokeDasharray={`${seg.dashLength} ${circumference}`}
                    strokeDashoffset={seg.dashOffset}
                    className="transition-[stroke-width] duration-150 cursor-pointer"
                    onMouseEnter={() => setHoveredIdx(seg.idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                  />
                );
              })}
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-3">
              <div className="text-2xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 leading-tight">
                {displayCenterVal}
              </div>
              <div className="text-[11px] font-medium text-[#64748B] dark:text-slate-400 mt-0.5 truncate max-w-[96px]">
                {displayCenterLabel}
              </div>
            </div>
          </div>

          <div className="flex-1 w-full space-y-2.5">
            {computedSegments.map((seg) => {
              const isHovered = hoveredIdx === seg.idx;
              return (
                <div
                  key={`${seg.label}-legend-${seg.idx}`}
                  onMouseEnter={() => setHoveredIdx(seg.idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  className={`flex items-center justify-between px-3 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                    isHovered
                      ? 'bg-slate-50 dark:bg-slate-800/70 border-[#CBD5E1] dark:border-slate-700'
                      : 'bg-white dark:bg-slate-900 border-[#E2E8F0] dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: seg.color }}
                    />
                    <span className="text-xs font-semibold text-[#0F172A] dark:text-slate-100">{seg.label}</span>
                  </div>
                  <div className="text-right font-mono tabular-nums text-xs">
                    <span className="font-bold text-[#0F172A] dark:text-slate-100">{seg.safeVal.toLocaleString()}</span>
                    <span className="text-[#64748B] dark:text-slate-400 ml-1.5">({seg.pct}%)</span>
                  </div>
                </div>
              );
            })}
            <div className="pt-1 flex items-center justify-between text-[11px] text-[#64748B] dark:text-slate-400 px-1">
              <span>Total Graded Attempts</span>
              <span className="font-mono font-semibold text-[#0F172A] dark:text-slate-100">{total.toLocaleString()}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export interface DualLinePoint {
  label: string;
  total: number;
  used: number;
}

export function DualLineChartCard({
  title,
  subtitle,
  points,
  totalLabel = 'Total Runs Limit',
  usedLabel = 'Used Runs',
  totalColor = '#4F46E5',
  usedColor = '#D97706',
  unit = ' runs',
}: {
  title: string;
  subtitle?: string;
  points: DualLinePoint[];
  totalLabel?: string;
  usedLabel?: string;
  totalColor?: string;
  usedColor?: string;
  unit?: string;
}) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const reactUid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const gradId = `dual-used-grad-${reactUid}`;

  const safePoints = points.map((p) => ({
    label: p.label || '',
    total: toSafeNonNegative(p.total),
    used: toSafeNonNegative(p.used),
  }));

  const width = 480;
  const height = 182;
  const padLeft = 42;
  const padRight = 22;
  const padTop = 16;
  const padBottom = 28;
  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;

  const maxVal = Math.max(...safePoints.flatMap((p) => [p.total, p.used]), 1);
  const yCeiling = Math.ceil(maxVal * 1.15);
  const baselineY = padTop + plotHeight;

  const coords = safePoints.map((p, i) => {
    const x =
      safePoints.length <= 1
        ? padLeft + plotWidth / 2
        : padLeft + (i / (safePoints.length - 1)) * plotWidth;
    const totalY = padTop + plotHeight - (p.total / Math.max(yCeiling, 1)) * plotHeight;
    const usedY = padTop + plotHeight - (p.used / Math.max(yCeiling, 1)) * plotHeight;
    return { ...p, x, totalY, usedY };
  });

  const totalLinePath =
    coords.length >= 2
      ? coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.totalY.toFixed(1)}`).join(' ')
      : coords.length === 1
        ? `M ${padLeft} ${coords[0].totalY.toFixed(1)} L ${width - padRight} ${coords[0].totalY.toFixed(1)}`
        : '';
  const usedLinePath =
    coords.length >= 2
      ? coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.usedY.toFixed(1)}`).join(' ')
      : coords.length === 1
        ? `M ${padLeft} ${coords[0].usedY.toFixed(1)} L ${width - padRight} ${coords[0].usedY.toFixed(1)}`
        : '';
  const usedAreaPath =
    coords.length >= 2
      ? `${usedLinePath} L ${coords[coords.length - 1].x.toFixed(1)} ${baselineY.toFixed(1)} L ${coords[0].x.toFixed(1)} ${baselineY.toFixed(1)} Z`
      : coords.length === 1
        ? `M ${padLeft} ${coords[0].usedY.toFixed(1)} L ${width - padRight} ${coords[0].usedY.toFixed(1)} L ${width - padRight} ${baselineY.toFixed(1)} L ${padLeft} ${baselineY.toFixed(1)} Z`
        : '';

  const labelStep = coords.length > 8 ? Math.ceil(coords.length / 6) : 1;
  const hovered = activeIdx !== null ? coords[activeIdx] : null;

  return (
    <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 mb-2">
        <div>
          <h4 className="text-xs font-bold text-[#0F172A] dark:text-slate-100">{title}</h4>
          {subtitle && <p className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-3 text-[11px] shrink-0">
          <span className="inline-flex items-center gap-1.5 text-[#475569] dark:text-slate-300 font-medium">
            <span className="w-3 h-0.5 border-t-2 border-dashed inline-block" style={{ borderColor: totalColor }} />
            <span>{totalLabel}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-[#0F172A] dark:text-slate-100 font-semibold">
            <span className="w-3 h-0.5 inline-block rounded-full" style={{ backgroundColor: usedColor }} />
            <span>{usedLabel}</span>
          </span>
        </div>
      </div>

      {/* Fixed-height inspection bar prevents vertical SVG jump / hover flicker */}
      <div className="h-7 mb-1.5 flex items-center">
        {hovered ? (
          <div className="px-2.5 py-1 rounded-md bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 text-white text-[11px] font-mono tabular-nums inline-flex items-center gap-3 whitespace-nowrap">
            <span>{hovered.label}</span>
            <span>
              {usedLabel}: {hovered.used.toLocaleString()}
              {unit}
            </span>
            <span>
              {totalLabel}: {hovered.total.toLocaleString()}
              {unit}
            </span>
          </div>
        ) : (
          <span className="text-[11px] text-[#94A3B8] dark:text-slate-500">
            Hover chart points to compare allowance vs used runs
          </span>
        )}
      </div>

      {coords.length === 0 ? (
        <div className="h-40 flex items-center justify-center text-xs text-[#64748B] dark:text-slate-400 border border-dashed border-[#E2E8F0] dark:border-slate-800 rounded-lg">
          No AI usage timeline recorded yet.
        </div>
      ) : (
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-44 select-none">
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={usedColor} stopOpacity="0.2" />
              <stop offset="100%" stopColor={usedColor} stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
            const y = padTop + ratio * plotHeight;
            const val = Math.round((1 - ratio) * yCeiling);
            return (
              <g key={ratio}>
                <line
                  x1={padLeft}
                  x2={width - padRight}
                  y1={y}
                  y2={y}
                  className={ratio === 1 ? 'stroke-[#E2E8F0] dark:stroke-slate-700' : 'stroke-[#F1F5F9] dark:stroke-slate-800'}
                  strokeDasharray={ratio === 1 ? undefined : '4 4'}
                />
                <text
                  x={padLeft - 6}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="9"
                  fill="#94A3B8"
                  fontFamily="monospace"
                >
                  {formatCompactAxisValue(val)}
                </text>
              </g>
            );
          })}

          {hovered && (
            <line
              x1={hovered.x}
              x2={hovered.x}
              y1={padTop}
              y2={baselineY}
              stroke={usedColor}
              strokeOpacity="0.35"
              strokeDasharray="3 3"
            />
          )}

          {usedAreaPath && <path d={usedAreaPath} fill={`url(#${gradId})`} />}

          {totalLinePath && (
            <path
              d={totalLinePath}
              fill="none"
              stroke={totalColor}
              strokeWidth="2"
              strokeDasharray="5 4"
              strokeLinecap="round"
            />
          )}

          {usedLinePath && (
            <path
              d={usedLinePath}
              fill="none"
              stroke={usedColor}
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {coords.map((c, i) => {
            const showLabel = i % labelStep === 0 || i === coords.length - 1;
            const truncatedLabel = c.label.length > 10 ? `${c.label.slice(0, 9)}…` : c.label;
            return (
              <g
                key={`${c.label}-${i}`}
                onMouseEnter={() => setActiveIdx(i)}
                onMouseLeave={() => setActiveIdx(null)}
                className="cursor-pointer"
              >
                <rect x={c.x - 14} y={padTop} width="28" height={plotHeight} fill="transparent" />
                <circle
                  cx={c.x}
                  cy={c.totalY}
                  r={activeIdx === i ? 4.2 : 2.8}
                  className="fill-white dark:fill-slate-900"
                  stroke={totalColor}
                  strokeWidth="2"
                />
                <circle
                  cx={c.x}
                  cy={c.usedY}
                  r={activeIdx === i ? 5.2 : 3.6}
                  className="fill-white dark:fill-slate-900"
                  stroke={usedColor}
                  strokeWidth="2.3"
                />
                {showLabel && (
                  <text
                    x={c.x}
                    y={height - 8}
                    textAnchor={
                      coords.length === 1
                        ? 'middle'
                        : i === 0
                          ? 'start'
                          : i === coords.length - 1
                            ? 'end'
                            : 'middle'
                    }
                    fontSize="10"
                    fill={activeIdx === i ? usedColor : '#64748B'}
                    fontWeight={activeIdx === i ? '600' : '500'}
                    fontFamily="monospace"
                  >
                    {truncatedLabel}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}
