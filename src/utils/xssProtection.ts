/**
 * Client-side XSS defense helpers for dynamic URLs, image sources, and user-generated text.
 * Always paired with server-side validation and escaping.
 */

const SAFE_IMAGE_DATA_URI_REGEX = /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$/i;

const DANGEROUS_XSS_REGEX =
  /<\s*\/?\s*(?:script|iframe|object|embed|applet|base|meta|link)\b|<\s*svg[^>]*\bon[a-z]+\s*=|\bon(?:error|load|click|dblclick|mouseover|mouseenter|mouseleave|focus|blur|change|submit|input|keydown|keyup)\s*=|(?:javascript|vbscript)\s*:|data\s*:\s*(?:text\/html|image\/svg\+xml)|expression\s*\(/i;

/**
 * Allows only http://, https://, or same-origin relative paths starting with "/".
 * Rejects javascript:, vbscript:, data:, and protocol-relative "//" URLs.
 */
export function sanitizeSafeUrl(raw: string | undefined | null, fallback = '#'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (!trimmed) return fallback;

  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return fallback;
  } catch {
    return fallback;
  }
}

/**
 * Allows safe http(s) URLs, relative "/..." paths, or non-SVG base64 image data URIs.
 * Blocks SVG data URIs (which can embed scripts) and javascript:/text/html URIs.
 */
export function sanitizeSafeImageSrc(raw: string | undefined | null): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (!trimmed) return '';

  if (SAFE_IMAGE_DATA_URI_REGEX.test(trimmed)) {
    return trimmed;
  }

  return sanitizeSafeUrl(trimmed, '');
}

const SAFE_PDF_DATA_URI_REGEX = /^data:application\/pdf;base64,[A-Za-z0-9+/=\s]+$/i;

/**
 * Allows safe http(s) URLs, relative "/..." paths, or base64 application/pdf data URIs.
 * Blocks javascript:, vbscript:, data:text/html, and data:image/svg+xml URIs.
 */
export function sanitizeSafePdfSrc(raw: string | undefined | null): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (!trimmed) return '';

  if (SAFE_PDF_DATA_URI_REGEX.test(trimmed)) {
    return trimmed;
  }

  return sanitizeSafeUrl(trimmed, '');
}

export function containsXssPattern(value: string): boolean {
  return DANGEROUS_XSS_REGEX.test(value);
}

export function stripDangerousMarkup(value: string): string {
  return String(value ?? '')
    .replace(/\u0000/g, '')
    .replace(/<\s*script[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, '')
    .replace(/<\s*\/?\s*(?:script|iframe|object|embed|applet|base|meta)\b[^>]*>/gi, '')
    .replace(/\bon[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:javascript|vbscript)\s*:/gi, '');
}

export function escapeHtmlEntities(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
