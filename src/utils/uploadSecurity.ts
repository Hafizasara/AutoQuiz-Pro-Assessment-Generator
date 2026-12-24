export const MAX_SPREADSHEET_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_SPREADSHEET_ROWS = 500;
export const MAX_SPREADSHEET_COLS = 50;
export const MAX_SPREADSHEET_SHEETS = 10;
export const MAX_LECTURE_FILE_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_IMAGE_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_CHARTER_PDF_BYTES = 20 * 1024 * 1024; // 20 MB

export const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export type UploadScanKind = 'spreadsheet' | 'lecture' | 'image' | 'pdf';
export type TextScanContext = 'spreadsheet' | 'csv' | 'document' | 'code' | 'pdf';

export interface UploadScanFinding {
  code: string;
  severity: 'high' | 'critical';
  message: string;
}

export interface UploadSecurityScanResult {
  ok: boolean;
  summary: string;
  findings: UploadScanFinding[];
}

const BLOCKED_EXTENSIONS = new Set([
  'exe',
  'bat',
  'cmd',
  'com',
  'ps1',
  'psm1',
  'psd1',
  'sh',
  'bash',
  'zsh',
  'msi',
  'msp',
  'vbs',
  'vbe',
  'jse',
  'wsf',
  'wsh',
  'hta',
  'jar',
  'scr',
  'dll',
  'sys',
  'reg',
  'lnk',
  'pif',
  'cpl',
  'gadget',
  'xlsm',
  'xlsb',
  'xltm',
  'xlam',
  'docm',
  'dotm',
  'pptm',
  'potm',
  'ppam',
  'apk',
  'deb',
  'rpm',
  'dmg',
  'pkg',
  'php',
  'phtml',
  'asp',
  'aspx',
  'jsp',
]);

const CODE_LECTURE_EXTENSIONS = new Set([
  'py',
  'java',
  'c',
  'cpp',
  'cc',
  'h',
  'hpp',
  'ts',
  'tsx',
  'js',
  'jsx',
  'sql',
  'json',
]);

const TEXT_EXTENSIONS = new Set([
  'csv',
  'txt',
  'md',
  'html',
  'htm',
  'xml',
  'svg',
  'json',
  'py',
  'java',
  'c',
  'cpp',
  'cc',
  'h',
  'hpp',
  'ts',
  'tsx',
  'js',
  'jsx',
  'sql',
]);

const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
]);

const MACRO_MARKERS = [
  'vbaproject.bin',
  'vbadata.xml',
  'xl/macrosheets/',
  'xl/excel4macros/',
  'word/vbadata',
  'ppt/vbadata',
  'xl/activex/',
  'word/activex/',
  'ppt/activex/',
  'embeddings/oleobject',
];

export function isSafeObjectKey(rawKey: string): boolean {
  const key = String(rawKey ?? '').trim();
  if (!key) return false;
  return !FORBIDDEN_OBJECT_KEYS.has(key.toLowerCase());
}

export function safeMapRowFromHeaders(
  headers: string[],
  values: unknown[]
): Record<string, string> {
  const row: Record<string, string> = Object.create(null);
  for (let i = 0; i < headers.length; i += 1) {
    const rawHeader = String(headers[i] ?? '').trim().replace(/^"|"$/g, '');
    if (!isSafeObjectKey(rawHeader)) continue;
    row[rawHeader] = sanitizeSpreadsheetCellValue(values[i]);
  }
  return row;
}

export function sanitizeSpreadsheetCellValue(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number' || typeof raw === 'boolean') return String(raw);
  return String(raw).replace(/\0/g, '').trim();
}

export function getMaxBytesForKind(kind: UploadScanKind): number {
  if (kind === 'spreadsheet') return MAX_SPREADSHEET_BYTES;
  if (kind === 'image') return MAX_IMAGE_FILE_BYTES;
  if (kind === 'pdf') return MAX_CHARTER_PDF_BYTES;
  return MAX_LECTURE_FILE_BYTES;
}

function getFileExtension(fileName: string): string {
  const clean = String(fileName || '').trim();
  const lastDot = clean.lastIndexOf('.');
  if (lastDot === -1 || lastDot === clean.length - 1) return '';
  return clean.slice(lastDot + 1).toLowerCase();
}

export function scanFileNameForThreats(fileName: string): UploadScanFinding[] {
  const findings: UploadScanFinding[] = [];
  const raw = String(fileName || '');
  if (!raw.trim()) {
    findings.push({
      code: 'MISSING_FILENAME',
      severity: 'high',
      message: 'File name is missing or empty.',
    });
    return findings;
  }
  if (/[\0\r\n]/.test(raw) || raw.includes('..') || /[\\/]/.test(raw)) {
    findings.push({
      code: 'UNSAFE_FILENAME',
      severity: 'high',
      message: 'File name contains invalid path or control characters.',
    });
  }

  const base = raw.split(/[\\/]/).pop() || raw;
  const parts = base.toLowerCase().split('.').filter(Boolean);
  if (parts.length >= 2) {
    const finalExt = parts[parts.length - 1];
    if (BLOCKED_EXTENSIONS.has(finalExt)) {
      findings.push({
        code: 'BLOCKED_EXTENSION',
        severity: 'critical',
        message: `Files with the ".${finalExt}" extension are blocked because they can contain executables, scripts, or macros.`,
      });
    } else if (parts.length >= 3) {
      const hiddenExec = parts.slice(1, -1).find((p) => BLOCKED_EXTENSIONS.has(p));
      if (hiddenExec) {
        findings.push({
          code: 'DOUBLE_EXTENSION',
          severity: 'critical',
          message: `File name uses a suspicious double extension containing ".${hiddenExec}".`,
        });
      }
    }
  }
  return findings;
}

function decodeAsciiWindow(bytes: Uint8Array, maxBytes = 512 * 1024): string {
  const limit = Math.min(bytes.length, maxBytes);
  let out = '';
  const chunk = 8192;
  for (let i = 0; i < limit; i += chunk) {
    const end = Math.min(i + chunk, limit);
    const slice = bytes.subarray(i, end);
    let part = '';
    for (let j = 0; j < slice.length; j += 1) {
      part += String.fromCharCode(slice[j]);
    }
    out += part;
  }
  return out;
}

function detectBinaryExecutableMagic(bytes: Uint8Array): UploadScanFinding | null {
  if (bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a) {
    return {
      code: 'EXEC_MAGIC_PE',
      severity: 'critical',
      message: 'File contents match a Windows executable (MZ/PE) disguised under another extension.',
    };
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x7f &&
    bytes[1] === 0x45 &&
    bytes[2] === 0x4c &&
    bytes[3] === 0x46
  ) {
    return {
      code: 'EXEC_MAGIC_ELF',
      severity: 'critical',
      message: 'File contents match a Linux executable (ELF) disguised under another extension.',
    };
  }
  if (
    bytes.length >= 4 &&
    ((bytes[0] === 0xfe && bytes[1] === 0xed && bytes[2] === 0xfa && (bytes[3] === 0xce || bytes[3] === 0xcf)) ||
      (bytes[0] === 0xcf && bytes[1] === 0xfa && bytes[2] === 0xed && bytes[3] === 0xfe) ||
      (bytes[0] === 0xce && bytes[1] === 0xfa && bytes[2] === 0xed && bytes[3] === 0xfe))
  ) {
    return {
      code: 'EXEC_MAGIC_MACHO',
      severity: 'critical',
      message: 'File contents match a macOS executable binary disguised under another extension.',
    };
  }
  return null;
}

function detectZipMacroMarkers(bytes: Uint8Array): UploadScanFinding | null {
  const isZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  if (!isZip) return null;
  const ascii = decodeAsciiWindow(bytes, Math.min(bytes.length, 2 * 1024 * 1024)).toLowerCase();
  for (const marker of MACRO_MARKERS) {
    if (ascii.includes(marker)) {
      return {
        code: 'OFFICE_MACRO_DETECTED',
        severity: 'critical',
        message: 'Document contains embedded macros or ActiveX/OLE objects, which are blocked for security.',
      };
    }
  }
  return null;
}

function matchesAllowedImageMagic(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  // PNG
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return true;
  // JPEG
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return true;
  // GIF
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return true;
  // WEBP (RIFF....WEBP)
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return true;
  }
  return false;
}

export function scanTextForThreats(
  rawText: string,
  context: TextScanContext = 'document'
): UploadScanFinding[] {
  const findings: UploadScanFinding[] = [];
  if (!rawText) return findings;
  const sample = rawText.length > 512 * 1024 ? rawText.slice(0, 512 * 1024) : rawText;

  const add = (code: string, severity: 'high' | 'critical', message: string) => {
    if (!findings.some((f) => f.code === code)) {
      findings.push({ code, severity, message });
    }
  };

  // 1. Unsafe URI schemes
  if (/\b(?:javascript|vbscript)\s*:/i.test(sample) || /data\s*:\s*text\/html\b/i.test(sample) || /data\s*:\s*application\/javascript\b/i.test(sample)) {
    add(
      'UNSAFE_URI_SCHEME',
      'critical',
      'File contains an unsafe script link (such as javascript:, vbscript:, or embedded HTML data URI).'
    );
  }

  // 2. Suspicious URLs (raw IP, loopback/cloud metadata, .onion, credentialed URLs, or executable downloads)
  const urlMatches = sample.match(/https?:\/\/[^\s"'<>)\]]+/gi) || [];
  for (const rawUrl of urlMatches) {
    let parsed: URL | null = null;
    try {
      parsed = new URL(rawUrl);
    } catch {
      continue;
    }
    const host = parsed.hostname.toLowerCase();
    const pathLower = parsed.pathname.toLowerCase();

    if (parsed.username || parsed.password) {
      add(
        'SUSPICIOUS_URL_CREDS',
        'high',
        'File contains a suspicious link with embedded login credentials.'
      );
      break;
    }
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '169.254.169.254' ||
      host.endsWith('.onion') ||
      /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)
    ) {
      add(
        'SUSPICIOUS_URL_HOST',
        'high',
        `File contains a suspicious link pointing to "${host}".`
      );
      break;
    }
    if (/\.(?:exe|bat|cmd|ps1|sh|msi|vbs|hta|scr|dll|apk|jar)$/i.test(pathLower)) {
      add(
        'SUSPICIOUS_DOWNLOAD_LINK',
        'critical',
        `File contains a link pointing directly to an executable or installer download (${parsed.pathname.split('/').pop()}).`
      );
      break;
    }
  }

  // 3. Dangerous shell / OS command payloads
  const commandPatterns: Array<{ regex: RegExp; code: string; message: string }> = [
    {
      regex: /\bpowershell(?:\.exe)?\s+(?:[^\n]{0,80}\s)?(?:-enc|-encodedcommand|-nop|-noprofile|-w\s+hidden|downloadstring|iex\s*\()/i,
      code: 'DANGEROUS_POWERSHELL',
      message: 'File contains suspicious PowerShell execution commands.',
    },
    {
      regex: /\bcmd(?:\.exe)?\s+\/c\s+/i,
      code: 'DANGEROUS_CMD',
      message: 'File contains Windows command-shell execution syntax (cmd.exe /c).',
    },
    {
      regex: /\b(?:curl|wget)\s+[^\n|]{1,200}\|\s*(?:sh|bash|zsh)\b/i,
      code: 'DANGEROUS_PIPE_EXEC',
      message: 'File contains a dangerous remote script execution command (downloading and piping directly to shell).',
    },
    {
      regex: /\bbash\s+-i\s+>&\s*\/dev\/tcp\//i,
      code: 'REVERSE_SHELL',
      message: 'File contains a reverse-shell network command.',
    },
    {
      regex: /\bnc\s+(?:-[a-z]*e\s+\/bin\/|[^\n]{0,40}-e\s+cmd)/i,
      code: 'REVERSE_SHELL',
      message: 'File contains a reverse-shell netcat command.',
    },
    {
      regex: /\b(?:certutil\s+-urlcache|mshta\s+https?:|regsvr32\s+\/s\s+\/u\s+\/i:https?:|bitsadmin\s+\/transfer)/i,
      code: 'LOLBIN_COMMAND',
      message: 'File contains a suspicious system downloader command.',
    },
    {
      regex: /\brm\s+-rf\s+\/(?:\s|$|\*)/i,
      code: 'DESTRUCTIVE_COMMAND',
      message: 'File contains a destructive shell command (rm -rf /).',
    },
  ];
  for (const pat of commandPatterns) {
    if (pat.regex.test(sample)) {
      add(pat.code, 'critical', pat.message);
    }
  }

  // 4. Dangerous spreadsheet formulas / DDE injection
  if (context === 'spreadsheet' || context === 'csv') {
    const lines = sample.split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim().replace(/^["']/, '');
      if (
        /^[=+\-@]\s*(?:cmd|powershell|mshta|exec|system|dde|webservice|rtd|msexcels?|cscript|wscript)\b/i.test(
          trimmed
        ) ||
        /^[=+\-@]\s*hyperlink\s*\(\s*["']?(?:javascript:|vbscript:|data:|https?:\/\/\d{1,3}\.)/i.test(
          trimmed
        ) ||
        /(?:cmd|powershell)\s*\|\s*['"]?\s*\/c/i.test(trimmed)
      ) {
        add(
          'FORMULA_INJECTION',
          'critical',
          'Spreadsheet contains a dangerous formula or external command expression (DDE/CMD injection).'
        );
        break;
      }
    }
  }

  // 5. Active HTML / XSS payloads (skip strict JS syntax checks for programming lecture code files)
  if (context !== 'code') {
    if (
      /<\s*script\b/i.test(sample) ||
      /<\s*(?:iframe|object|embed|applet)\b/i.test(sample) ||
      /\bon(?:error|load|click|mouseover|focus|mouseenter|animationstart)\s*=/i.test(sample)
    ) {
      add(
        'ACTIVE_SCRIPT_TAG',
        'critical',
        'File contains active script tags or inline event handlers that are blocked for safety.'
      );
    }
    if (/\b(?:eval\s*\(\s*atob\s*\(|document\.cookie\b|window\.location\s*=\s*["']javascript:)/i.test(sample)) {
      add(
        'SUSPICIOUS_JS_PAYLOAD',
        'critical',
        'File contains suspicious JavaScript payload patterns.'
      );
    }
  }

  // 6. PDF active actions
  if (context === 'pdf') {
    if (/\/(?:JavaScript|JS)\b/.test(sample) || /\/Launch\b/.test(sample)) {
      add(
        'PDF_ACTIVE_ACTION',
        'critical',
        'PDF contains embedded JavaScript or launch actions, which are blocked for security.'
      );
    }
  }

  return findings;
}

export function scanUploadedFileBuffer(params: {
  fileName: string;
  mimeType?: string;
  bytes: Uint8Array;
  kind: UploadScanKind;
}): UploadSecurityScanResult {
  const { fileName, mimeType = '', bytes, kind } = params;
  const findings: UploadScanFinding[] = [];
  const maxBytes = getMaxBytesForKind(kind);

  if (bytes.length === 0) {
    findings.push({
      code: 'EMPTY_FILE',
      severity: 'high',
      message: 'The uploaded file is empty.',
    });
  } else if (bytes.length > maxBytes) {
    const mb = (maxBytes / (1024 * 1024)).toFixed(0);
    findings.push({
      code: 'FILE_TOO_LARGE',
      severity: 'high',
      message: `File exceeds the ${mb} MB security limit for this upload type.`,
    });
  }

  findings.push(...scanFileNameForThreats(fileName));

  const execMagic = detectBinaryExecutableMagic(bytes);
  if (execMagic) {
    findings.push(execMagic);
  }

  const macroFinding = detectZipMacroMarkers(bytes);
  if (macroFinding) {
    findings.push(macroFinding);
  }

  const ext = getFileExtension(fileName);
  const lowerMime = String(mimeType || '').toLowerCase();

  if (kind === 'image') {
    if (ext === 'svg' || lowerMime.includes('svg')) {
      findings.push({
        code: 'SVG_BLOCKED',
        severity: 'high',
        message: 'SVG images are blocked for uploads. Please upload a PNG, JPEG, GIF, or WebP image instead.',
      });
    } else if (
      (lowerMime && !ALLOWED_IMAGE_MIMES.has(lowerMime)) ||
      !matchesAllowedImageMagic(bytes)
    ) {
      findings.push({
        code: 'INVALID_IMAGE_FORMAT',
        severity: 'high',
        message: 'Uploaded image must be a valid PNG, JPEG, GIF, or WebP file.',
      });
    }
  } else if (kind === 'pdf' || ext === 'pdf') {
    const isPdfMagic =
      bytes.length >= 5 &&
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46 &&
      bytes[4] === 0x2d;
    if (!isPdfMagic) {
      findings.push({
        code: 'INVALID_PDF_MAGIC',
        severity: 'high',
        message: 'Uploaded file does not have a valid PDF signature (%PDF-).',
      });
    } else {
      const pdfAscii = decodeAsciiWindow(bytes, 512 * 1024);
      findings.push(...scanTextForThreats(pdfAscii, 'pdf'));
    }
  } else if (kind === 'spreadsheet') {
    if (ext !== 'csv' && ext !== 'xlsx' && ext !== 'xls') {
      findings.push({
        code: 'INVALID_SPREADSHEET_EXT',
        severity: 'high',
        message: 'Only .csv, .xlsx, and .xls spreadsheet files are allowed.',
      });
    } else if (ext === 'csv') {
      const csvText = decodeAsciiWindow(bytes, Math.min(bytes.length, MAX_SPREADSHEET_BYTES));
      findings.push(...scanTextForThreats(csvText, 'csv'));
    }
  } else if (TEXT_EXTENSIONS.has(ext) || lowerMime.startsWith('text/')) {
    const textContent = decodeAsciiWindow(bytes, 512 * 1024);
    const ctx: TextScanContext =
      ext === 'csv'
        ? 'csv'
        : CODE_LECTURE_EXTENSIONS.has(ext)
          ? 'code'
          : 'document';
    findings.push(...scanTextForThreats(textContent, ctx));
  }

  if (findings.length === 0) {
    return {
      ok: true,
      summary: 'File passed security checks.',
      findings: [],
    };
  }

  return {
    ok: false,
    summary: `Upload blocked for security: ${findings[0].message}`,
    findings,
  };
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
