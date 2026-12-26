import crypto from 'crypto';
import dns from 'dns/promises';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';

export type SecurityEventSeverity = 'info' | 'warning' | 'critical';
export type SecurityEventOutcome = 'allowed' | 'blocked' | 'failed';

export interface SecurityEventEntry {
  id: string;
  seq: number;
  timestamp: string;
  severity: SecurityEventSeverity;
  eventType: string;
  actor: string;
  ip: string;
  path: string;
  outcome: SecurityEventOutcome;
  detail: string;
  prevHash: string;
  entryHash: string;
}

export interface AuditChainIntegrityResult {
  intact: boolean;
  verifiedEntries: number;
  brokenAtSeq: number | null;
  headHash: string;
}

export interface CoreIntegritySnapshot {
  checkedAt: string;
  files: Array<{
    file: string;
    exists: boolean;
    sha256Prefix: string;
    sizeBytes: number;
  }>;
}

const EVENTS_PERSIST_PATH = path.join(os.tmpdir(), 'autoquiz-pro-security-events.json');
const MAX_SECURITY_EVENTS = 500;
const GENESIS_HASH = '0'.repeat(64);

let securityEvents: SecurityEventEntry[] = [];
let nextEventSeq = 1;

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function redactSensitiveText(input: string): string {
  return String(input ?? '')
    .replace(/[\r\n\u0000]+/g, ' ')
    .replace(/AIza[0-9A-Za-z\-_]{10,}/g, '[REDACTED_API_KEY]')
    .replace(/sk_(?:live|test)_[0-9A-Za-z]{8,}/g, '[REDACTED_STRIPE_KEY]')
    .replace(/whsec_[0-9A-Za-z_-]{8,}/g, '[REDACTED_WEBHOOK_SECRET]')
    .replace(/sb_secret_[0-9A-Za-z_-]{8,}/g, '[REDACTED_SUPABASE_SECRET]')
    .replace(/ghp_[0-9A-Za-z]{8,}/g, '[REDACTED_TOKEN]')
    .replace(/((?:password|secret|token|authorization|apikey)\s*[:=]\s*)[^\s,;]+/gi, '$1[REDACTED]')
    .trim()
    .slice(0, 320);
}

function computeEntryHash(entry: Omit<SecurityEventEntry, 'entryHash'>): string {
  const canonical = JSON.stringify({
    id: entry.id,
    seq: entry.seq,
    timestamp: entry.timestamp,
    severity: entry.severity,
    eventType: entry.eventType,
    actor: entry.actor,
    ip: entry.ip,
    path: entry.path,
    outcome: entry.outcome,
    detail: entry.detail,
    prevHash: entry.prevHash,
  });
  return sha256Hex(canonical);
}

function loadPersistedSecurityEvents() {
  try {
    if (!fs.existsSync(EVENTS_PERSIST_PATH)) return;
    const raw = JSON.parse(fs.readFileSync(EVENTS_PERSIST_PATH, 'utf8'));
    if (Array.isArray(raw)) {
      securityEvents = raw.slice(-MAX_SECURITY_EVENTS).filter(
        (e): e is SecurityEventEntry =>
          Boolean(e && typeof e.seq === 'number' && typeof e.entryHash === 'string' && typeof e.prevHash === 'string')
      );
      if (securityEvents.length > 0) {
        nextEventSeq = Math.max(...securityEvents.map((e) => e.seq)) + 1;
      }
    }
  } catch {
    securityEvents = [];
    nextEventSeq = 1;
  }
}

function savePersistedSecurityEvents() {
  try {
    fs.writeFileSync(EVENTS_PERSIST_PATH, JSON.stringify(securityEvents), {
      encoding: 'utf8',
      mode: 0o600,
    });
    fs.chmodSync(EVENTS_PERSIST_PATH, 0o600);
  } catch {
    // Non-blocking fallback
  }
}

loadPersistedSecurityEvents();

/**
 * Append a tamper-evident, SHA-256 hash-chained security event.
 */
export function logSecurityEvent(params: {
  severity: SecurityEventSeverity;
  eventType: string;
  actor?: string;
  ip?: string;
  path?: string;
  outcome: SecurityEventOutcome;
  detail: string;
}): SecurityEventEntry {
  const prevHash = securityEvents.length > 0 ? securityEvents[securityEvents.length - 1].entryHash : GENESIS_HASH;
  const seq = nextEventSeq++;
  const base: Omit<SecurityEventEntry, 'entryHash'> = {
    id: `sec_${seq}_${crypto.randomBytes(3).toString('hex')}`,
    seq,
    timestamp: new Date().toISOString(),
    severity: params.severity,
    eventType: params.eventType.replace(/[^A-Z0-9_]/gi, '_').toUpperCase().slice(0, 64),
    actor: redactSensitiveText(params.actor || 'anonymous').slice(0, 120),
    ip: redactSensitiveText(params.ip || 'unknown').slice(0, 64),
    path: redactSensitiveText(params.path || '/api').slice(0, 120),
    outcome: params.outcome,
    detail: redactSensitiveText(params.detail),
    prevHash,
  };
  const entry: SecurityEventEntry = {
    ...base,
    entryHash: computeEntryHash(base),
  };

  securityEvents.push(entry);
  if (securityEvents.length > MAX_SECURITY_EVENTS) {
    securityEvents = securityEvents.slice(-MAX_SECURITY_EVENTS);
  }
  savePersistedSecurityEvents();
  return entry;
}

/**
 * Recompute SHA-256 links across the stored security event log to verify tamper resistance.
 */
export function verifyAuditChainIntegrity(): AuditChainIntegrityResult {
  if (securityEvents.length === 0) {
    return {
      intact: true,
      verifiedEntries: 0,
      brokenAtSeq: null,
      headHash: GENESIS_HASH,
    };
  }

  let expectedPrev = securityEvents[0].prevHash;
  for (let i = 0; i < securityEvents.length; i++) {
    const entry = securityEvents[i];
    if (i > 0 && entry.prevHash !== expectedPrev) {
      return {
        intact: false,
        verifiedEntries: i,
        brokenAtSeq: entry.seq,
        headHash: securityEvents[securityEvents.length - 1].entryHash,
      };
    }
    const { entryHash, ...rest } = entry;
    const recomputed = computeEntryHash(rest);
    if (recomputed !== entryHash) {
      return {
        intact: false,
        verifiedEntries: i,
        brokenAtSeq: entry.seq,
        headHash: securityEvents[securityEvents.length - 1].entryHash,
      };
    }
    expectedPrev = entryHash;
  }

  return {
    intact: true,
    verifiedEntries: securityEvents.length,
    brokenAtSeq: null,
    headHash: securityEvents[securityEvents.length - 1].entryHash,
  };
}

export function getSecurityEventsSnapshot(limit = 100) {
  const safeLimit = Math.max(1, Math.min(250, Math.round(limit)));
  const recent = securityEvents.slice(-safeLimit).reverse();
  const countsBySeverity = {
    critical: securityEvents.filter((e) => e.severity === 'critical').length,
    warning: securityEvents.filter((e) => e.severity === 'warning').length,
    info: securityEvents.filter((e) => e.severity === 'info').length,
  };
  const countsByOutcome = {
    blocked: securityEvents.filter((e) => e.outcome === 'blocked').length,
    failed: securityEvents.filter((e) => e.outcome === 'failed').length,
    allowed: securityEvents.filter((e) => e.outcome === 'allowed').length,
  };
  const countsByType: Record<string, number> = {};
  for (const e of securityEvents) {
    countsByType[e.eventType] = (countsByType[e.eventType] || 0) + 1;
  }

  return {
    totalStored: securityEvents.length,
    countsBySeverity,
    countsByOutcome,
    countsByType,
    integrity: verifyAuditChainIntegrity(),
    events: recent,
  };
}

export function computeCoreIntegritySnapshot(rootDir = process.cwd()): CoreIntegritySnapshot {
  const trackedFiles = ['supabase/migrations/001_initial_schema.sql', 'package.json', 'bun.lock', 'server.ts'];
  const files = trackedFiles.map((rel) => {
    const abs = path.join(rootDir, rel);
    try {
      const data = fs.readFileSync(abs);
      const hash = crypto.createHash('sha256').update(data).digest('hex');
      return {
        file: rel,
        exists: true,
        sha256Prefix: hash.slice(0, 16),
        sizeBytes: data.length,
      };
    } catch {
      return {
        file: rel,
        exists: false,
        sha256Prefix: 'missing',
        sizeBytes: 0,
      };
    }
  });
  return {
    checkedAt: new Date().toISOString(),
    files,
  };
}

// =========================================================================
// SSRF Protection (strict URL parsing + private/metadata IP blocking)
// =========================================================================

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
]);

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 127) return true; // Loopback
  if (a === 169 && b === 254) return true; // Link-local & cloud metadata (169.254.169.254)
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isPrivateOrReservedIp(ip: string): boolean {
  const lower = ip.toLowerCase();
  const version = net.isIP(lower);
  if (version === 4) {
    return isPrivateOrReservedIpv4(lower);
  }
  if (version === 6) {
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // Unique local
    if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
      return true; // Link-local
    }
    if (lower.startsWith('::ffff:')) {
      const mapped = lower.slice(7);
      if (net.isIP(mapped) === 4) {
        return isPrivateOrReservedIpv4(mapped);
      }
    }
    if (lower.startsWith('ff')) return true; // Multicast
    return false;
  }
  return true;
}

export function isBlockedHostnameLiteral(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith('.internal') || host.endsWith('.local')) {
    return true;
  }
  if (net.isIP(host) !== 0 && isPrivateOrReservedIp(host)) {
    return true;
  }
  return false;
}

export async function assertSafeOutboundUrl(
  rawUrl: string,
  options?: { allowHttp?: boolean; allowedPorts?: number[] }
): Promise<{ ok: true; url: URL } | { ok: false; reason: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, reason: 'Invalid outbound URL syntax.' };
  }

  const allowHttp = Boolean(options?.allowHttp);
  if (parsed.protocol !== 'https:' && !(allowHttp && parsed.protocol === 'http:')) {
    return { ok: false, reason: `Blocked outbound protocol "${parsed.protocol}" (HTTPS required).` };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'Embedded URL credentials are not allowed for outbound requests.' };
  }

  const port = parsed.port ? Number(parsed.port) : parsed.protocol === 'https:' ? 443 : 80;
  const allowedPorts = options?.allowedPorts ?? [80, 443];
  if (!allowedPorts.includes(port)) {
    return { ok: false, reason: `Blocked outbound port ${port}.` };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (isBlockedHostnameLiteral(host)) {
    return { ok: false, reason: 'Outbound requests to loopback, private, or metadata hosts are blocked.' };
  }

  if (net.isIP(host) === 0) {
    try {
      const addresses = await dns.lookup(host, { all: true, verbatim: true });
      if (addresses.length === 0) {
        return { ok: false, reason: 'Outbound host could not be resolved.' };
      }
      for (const addr of addresses) {
        if (isPrivateOrReservedIp(addr.address)) {
          return { ok: false, reason: 'Outbound host resolved to a private or reserved IP address.' };
        }
      }
    } catch {
      return { ok: false, reason: 'DNS resolution failed for outbound host.' };
    }
  }

  return { ok: true, url: parsed };
}

// =========================================================================
// Signed Server Session Tokens (HMAC-SHA256) & Firebase ID Token Verification
// =========================================================================

export interface ServerSessionClaims {
  uid: string;
  email: string;
  role: 'super_admin' | 'university_admin' | 'teacher' | 'student';
  universityId: string;
  exp: number;
  iat: number;
}

function loadOrCreateSigningSecret(): string {
  const fromEnv = process.env.SESSION_SECRET?.trim();
  if (fromEnv) return fromEnv;
  const candidates = [
    path.join(process.cwd(), '.autoquiz-data', 'session-secret.key'),
    path.join(os.tmpdir(), 'autoquiz-pro-session-secret.key'),
  ];
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        const stored = fs.readFileSync(filePath, 'utf8').trim();
        if (/^[a-f0-9]{64}$/i.test(stored)) {
          return stored;
        }
      }
    } catch {
      // Try next candidate
    }
  }
  const generated = crypto.randomBytes(32).toString('hex');
  for (const filePath of candidates) {
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
      fs.writeFileSync(filePath, generated, { encoding: 'utf8', mode: 0o600 });
      fs.chmodSync(filePath, 0o600);
      break;
    } catch {
      // Try next candidate
    }
  }
  return generated;
}

const SESSION_SIGNING_SECRET = loadOrCreateSigningSecret();

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(input.length / 4) * 4, '=');
  return Buffer.from(padded, 'base64').toString('utf8');
}

export function issueServerSessionToken(user: {
  uid: string;
  email: string;
  role: ServerSessionClaims['role'];
  universityId: string;
}): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const headerB64 = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'AQS' }));
  const payload: ServerSessionClaims = {
    uid: user.uid,
    email: user.email.trim().toLowerCase(),
    role: user.role,
    universityId: user.universityId,
    iat: nowSec,
    exp: nowSec + Math.floor(SESSION_TTL_MS / 1000),
  };
  const payloadB64 = base64UrlEncode(JSON.stringify(payload));
  const data = `${headerB64}.${payloadB64}`;
  const sig = crypto.createHmac('sha256', SESSION_SIGNING_SECRET).update(data).digest();
  return `${data}.${base64UrlEncode(sig)}`;
}

export function verifyServerSessionToken(token: string): ServerSessionClaims | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(base64UrlDecode(headerB64)) as { alg?: string; typ?: string };
    if (header.alg !== 'HS256' || header.typ !== 'AQS') return null;

    const data = `${headerB64}.${payloadB64}`;
    const expectedSigB64 = base64UrlEncode(
      crypto.createHmac('sha256', SESSION_SIGNING_SECRET).update(data).digest()
    );
    const actualBuf = Buffer.from(sigB64, 'utf8');
    const expectedBuf = Buffer.from(expectedSigB64, 'utf8');
    if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
      return null;
    }

    const payload = JSON.parse(base64UrlDecode(payloadB64)) as Partial<ServerSessionClaims>;
    const validRoles = ['super_admin', 'university_admin', 'teacher', 'student'];
    if (
      typeof payload.uid !== 'string' ||
      typeof payload.email !== 'string' ||
      typeof payload.universityId !== 'string' ||
      typeof payload.role !== 'string' ||
      !validRoles.includes(payload.role) ||
      typeof payload.exp !== 'number'
    ) {
      return null;
    }
    if (payload.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload as ServerSessionClaims;
  } catch {
    return null;
  }
}

export interface PracticeQuizQuestionSnapshot {
  id: string;
  type: 'mcq' | 'short_answer';
  prompt: string;
  options: string[];
  correctAnswer: string;
  marks: number;
}

export interface PracticeQuizTokenClaims {
  uid: string;
  universityId: string;
  questions: PracticeQuizQuestionSnapshot[];
  iat: number;
  exp: number;
}

const PRACTICE_TOKEN_TTL_MS = 4 * 60 * 60 * 1000;

export function signPracticeQuizToken(params: {
  uid: string;
  universityId: string;
  questions: PracticeQuizQuestionSnapshot[];
}): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const headerB64 = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'AQP' }));
  const payload: PracticeQuizTokenClaims = {
    uid: params.uid,
    universityId: params.universityId,
    questions: params.questions.slice(0, 30),
    iat: nowSec,
    exp: nowSec + Math.floor(PRACTICE_TOKEN_TTL_MS / 1000),
  };
  const payloadB64 = base64UrlEncode(JSON.stringify(payload));
  const data = `${headerB64}.${payloadB64}`;
  const sig = crypto.createHmac('sha256', SESSION_SIGNING_SECRET).update(data).digest();
  return `${data}.${base64UrlEncode(sig)}`;
}

export function verifyPracticeQuizToken(token: string): PracticeQuizTokenClaims | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(base64UrlDecode(headerB64)) as { alg?: string; typ?: string };
    if (header.alg !== 'HS256' || header.typ !== 'AQP') return null;

    const data = `${headerB64}.${payloadB64}`;
    const expectedSigB64 = base64UrlEncode(
      crypto.createHmac('sha256', SESSION_SIGNING_SECRET).update(data).digest()
    );
    const actualBuf = Buffer.from(sigB64, 'utf8');
    const expectedBuf = Buffer.from(expectedSigB64, 'utf8');
    if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
      return null;
    }

    const payload = JSON.parse(base64UrlDecode(payloadB64)) as Partial<PracticeQuizTokenClaims>;
    if (
      typeof payload.uid !== 'string' ||
      typeof payload.universityId !== 'string' ||
      !Array.isArray(payload.questions) ||
      typeof payload.exp !== 'number'
    ) {
      return null;
    }
    if (payload.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload as PracticeQuizTokenClaims;
  } catch {
    return null;
  }
}

