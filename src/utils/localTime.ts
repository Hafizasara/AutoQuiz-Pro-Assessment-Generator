export interface FormatLocalTimeOptions {
  includeZone?: boolean;
  includeSeconds?: boolean;
  timeZone?: string;
}

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
const BARE_UTC_RE = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)(?:\.\d+)?(?:\s*UTC)?$/i;
const OFFSET_OR_Z_RE = /(Z|[+-]\d{2}:\d{2})$/i;

export function parseUtcTimestamp(value?: string | null): Date | null {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || DATE_ONLY_RE.test(trimmed)) return null;

  let normalized = trimmed;
  const bareMatch = BARE_UTC_RE.exec(trimmed);
  if (bareMatch) {
    normalized = `${bareMatch[1]}T${bareMatch[2]}Z`;
  } else if (trimmed.includes(' ') && OFFSET_OR_Z_RE.test(trimmed)) {
    normalized = trimmed.replace(' ', 'T');
  } else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?$/.test(trimmed)) {
    normalized = `${trimmed}Z`;
  }

  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatUtcToLocal(
  value?: string | null,
  options: FormatLocalTimeOptions = {}
): string {
  if (!value || typeof value !== 'string') return '—';
  const trimmed = value.trim();
  if (!trimmed) return '—';
  if (DATE_ONLY_RE.test(trimmed)) return trimmed;

  const parsed = parseUtcTimestamp(trimmed);
  if (!parsed) return trimmed;

  const { includeZone = true, includeSeconds = false, timeZone } = options;
  try {
    const formatter = new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: 'numeric',
      minute: '2-digit',
      ...(includeSeconds ? { second: '2-digit' } : {}),
      ...(includeZone ? { timeZoneName: 'short' } : {}),
      ...(timeZone ? { timeZone } : {}),
    });
    return formatter.format(parsed);
  } catch {
    return parsed.toLocaleString();
  }
}

export function getBrowserTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}
