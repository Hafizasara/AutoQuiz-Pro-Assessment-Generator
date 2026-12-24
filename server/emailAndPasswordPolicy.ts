import type { AnyRecord } from './workspaceStore.js';

export function validateAccountPassword(
  value: unknown
): { ok: true; password: string } | { ok: false; error: string } {
  if (typeof value !== 'string') {
    return {
      ok: false,
      error: 'Password must be 8-128 characters and include at least one letter and one number.',
    };
  }
  if (value.length < 8 || value.length > 128 || !/[A-Za-z]/.test(value) || !/[0-9]/.test(value)) {
    return {
      ok: false,
      error: 'Password must be 8-128 characters and include at least one letter and one number.',
    };
  }
  return { ok: true, password: value };
}

export interface SmtpSendResultLike {
  messageId?: string;
  accepted?: unknown[];
  rejected?: unknown[];
  response?: string;
}

export function isSmtpSendAccepted(info: SmtpSendResultLike | null | undefined): boolean {
  if (!info || typeof info !== 'object') return false;
  if (Array.isArray(info.rejected) && info.rejected.length > 0) return false;
  if (Array.isArray(info.accepted) && info.accepted.length === 0) return false;
  return Boolean(info.messageId || (Array.isArray(info.accepted) && info.accepted.length > 0));
}

function escapeHtmlBasic(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildTransactionalEmailHtml(subject: string, textBody: string): string {
  const lines = String(textBody || '').split(/\r?\n/);
  const rendered = lines
    .map((rawLine) => {
      const trimmed = rawLine.trim();
      if (!trimmed) {
        return '<div style="height:12px;"></div>';
      }
      const codeMatch = trimmed.match(/^(.*:\s*)(\d{6}|[A-Z0-9]{4}-[A-Z0-9]{4}|ACT-[A-Z0-9-]+)$/);
      if (codeMatch) {
        return `<p style="margin:6px 0;font-size:14px;line-height:1.5;color:#0f172a;">${escapeHtmlBasic(codeMatch[1])}<strong style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:16px;letter-spacing:0.08em;background:#f1f5f9;padding:2px 8px;border-radius:4px;border:1px solid #cbd5e1;">${escapeHtmlBasic(codeMatch[2])}</strong></p>`;
      }
      return `<p style="margin:6px 0;font-size:14px;line-height:1.5;color:#0f172a;">${escapeHtmlBasic(rawLine)}</p>`;
    })
    .join('');

  return [
    '<!DOCTYPE html>',
    '<html lang="en"><head><meta charset="utf-8" /></head>',
    '<body style="margin:0;padding:20px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;">',
    '<div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;padding:24px;">',
    `<h2 style="margin:0 0 14px 0;font-size:17px;line-height:1.35;color:#0f172a;">${escapeHtmlBasic(subject)}</h2>`,
    rendered,
    '</div>',
    '</body></html>',
  ].join('');
}

export function appendWorkspaceEmailLog(
  logs: AnyRecord[],
  entry: {
    sender: string;
    recipient: string;
    subject: string;
    status: 'sent' | 'queued' | 'failed';
    detail: string;
    createdAt?: string;
  }
): void {
  const createdAt = (entry.createdAt || new Date().toISOString()).slice(0, 16).replace('T', ' ');
  logs.unshift({
    id: `em_srv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    sender: entry.sender,
    recipient: entry.recipient,
    subject: entry.subject,
    status: entry.status,
    detail: entry.detail,
    createdAt,
  });
  if (logs.length > 250) {
    logs.length = 250;
  }
}
