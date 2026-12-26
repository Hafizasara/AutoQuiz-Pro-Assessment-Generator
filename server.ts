import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import Stripe from 'stripe';
import nodemailer from 'nodemailer';
import * as XLSX from 'xlsx';
import {
  MAX_SPREADSHEET_BYTES,
  MAX_SPREADSHEET_COLS,
  MAX_SPREADSHEET_ROWS,
  MAX_SPREADSHEET_SHEETS,
  isSafeObjectKey,
  safeMapRowFromHeaders,
  sanitizeSpreadsheetCellValue,
  scanTextForThreats,
  scanUploadedFileBuffer,
  type UploadScanKind,
} from './src/utils/uploadSecurity.js';
import { runStaticSecurityAnalysis, type SecurityCategoryId } from './server/securityAnalyzer.js';
import {
  assertSafeOutboundUrl,
  computeCoreIntegritySnapshot,
  getSecurityEventsSnapshot,
  isBlockedHostnameLiteral,
  issueServerSessionToken,
  logSecurityEvent,
  signPracticeQuizToken,
  verifyAuditChainIntegrity,
  verifyServerSessionToken,
  type ServerSessionClaims,
} from './server/securityControls.js';
import { formatSmtpErrorDetail, normalizeSmtpPass, normalizeSmtpUser } from './server/smtpNormalize.js';
import {
  buildSignInConfirmationEmail,
  consumePendingSignOutConfirm,
  markPendingSignOutConfirm,
  parsePersistedDeviceState,
  serializePersistedDeviceState,
  type SignInAlertReason,
} from './server/signOutConfirm.js';
import { evaluateGoogleSignInAccess, type GatePendingInvite } from './server/googleAuthGate.js';
import {
  buildWorkspaceResponseForSession,
  createEmptyWorkspaceData,
  loadWorkspaceDataFromFile,
  mergeWorkspaceSync,
  saveWorkspaceDataToFile,
  type WorkspaceSyncPayload,
} from './server/workspaceStore.js';
import {
  hydrateTenantPlansFromWorkspace,
  resolveTenantEntitlement,
  type CustomPlanLimits,
  type PlanTier,
  type SubStatus,
  type TenantEntitlement,
} from './server/tenantEntitlements.js';
import {
  checkEmailRoleConflict,
  formatRoleLabel,
  isPlatformRole,
  reconcilePrimaryAccountRoles,
  type PlatformRole,
} from './server/roleUniqueness.js';
import { resolveServerBindConfig } from './server/devServerArgs.js';
import {
  hydrateActivatedAccountsFromWorkspace,
  readSecureJsonWithFallback,
  recoverActivatedAccountFromStores,
  saveSecureJsonFile,
  upsertWorkspaceUserActivation,
} from './server/authHydration.js';
import {
  appendWorkspaceEmailLog,
  buildTransactionalEmailHtml,
  isSmtpSendAccepted,
} from './server/emailAndPasswordPolicy.js';
import {
  deleteStaleUserProfileEmailFromDb,
  deleteUserAccountFromDb,
  ensureSupabaseAuthUser,
  getDbBackendMode,
  getPublicAuthConfig,
  loadAuthSnapshotFromDb,
  loadDevicesSnapshotFromDb,
  loadWorkspaceFromDb,
  lookupUserProfileInDb,
  recordUsedHashInDb,
  resetAllDbTables,
  saveAuthSnapshotToDb,
  saveDevicesSnapshotToDb,
  saveWorkspaceToDb,
  verifySupabaseAccessToken,
} from './server/supabaseDb.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SERVER_BIND = resolveServerBindConfig({
  argv: process.argv.slice(2),
  envPort: process.env.PORT,
  envHost: process.env.HOST,
  defaultPort: 3000,
  defaultHost: '0.0.0.0',
});
const PORT = SERVER_BIND.port;
const HOST = SERVER_BIND.host;
const SUPER_ADMIN_EMAIL = (process.env.SUPER_ADMIN_EMAIL || 'autoquizproaigenerator2026@gmail.com').trim().toLowerCase();
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-4-hydrogen';
const FALLBACK_GEMINI_MODEL = 'gemini-3.5-flash-lite';
let hydrogenCooldownUntilMs = 0;

function getGeminiClient(timeoutMs = 30000): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
      timeout: timeoutMs,
    },
  });
}

function stripJsonCodeFences(rawText: string): string {
  const trimmed = rawText.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

const STRICT_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function isValidEmail(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length >= 5 &&
    value.trim().length <= 254 &&
    STRICT_EMAIL_REGEX.test(value.trim())
  );
}

function isCleanText(value: unknown, minLen: number, maxLen: number): value is string {
  if (typeof value !== 'string') return false;
  const len = value.trim().length;
  return len >= minLen && len <= maxLen;
}

function isValidHttpUrl(value: unknown, required = false): boolean {
  if (typeof value !== 'string' || !value.trim()) {
    return !required;
  }
  const trimmed = value.trim();
  if (trimmed.length > 500) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isStrongPassword(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 8 &&
    value.length <= 128 &&
    /[A-Za-z]/.test(value) &&
    /[0-9]/.test(value)
  );
}

const userDailyAiCounters = new Map<string, { date: string; count: number }>();

function getUserDailyAiUsage(userUid: unknown): number {
  if (typeof userUid !== 'string' || !userUid.trim()) return 0;
  const today = new Date().toISOString().slice(0, 10);
  const entry = userDailyAiCounters.get(userUid.trim());
  if (!entry || entry.date !== today) return 0;
  return entry.count;
}

function recordUserAiUsage(userUid: unknown) {
  if (typeof userUid !== 'string' || !userUid.trim()) return;
  const cleanUid = userUid.trim();
  const today = new Date().toISOString().slice(0, 10);
  const current = getUserDailyAiUsage(cleanUid);
  userDailyAiCounters.set(cleanUid, { date: today, count: current + 1 });
}

async function runGeminiInteractionWithFallback(params: {
  preferredModel?: string;
  input: string;
  systemInstruction?: string;
  responseSchema?: Record<string, unknown>;
  maxOutputTokens?: number;
  primaryTimeoutMs?: number;
  fallbackTimeoutMs?: number;
}): Promise<{ text: string; model: string }> {
  const {
    preferredModel = GEMINI_MODEL,
    input,
    systemInstruction,
    responseSchema,
    maxOutputTokens,
    primaryTimeoutMs = 12000,
    fallbackTimeoutMs = 45000,
  } = params;

  const attemptOrder: string[] = [];
  if (preferredModel === FALLBACK_GEMINI_MODEL) {
    attemptOrder.push(FALLBACK_GEMINI_MODEL);
  } else {
    if (Date.now() >= hydrogenCooldownUntilMs) {
      attemptOrder.push(preferredModel);
    }
    attemptOrder.push(FALLBACK_GEMINI_MODEL);
  }

  let lastError: unknown;

  for (let i = 0; i < attemptOrder.length; i++) {
    const model = attemptOrder[i];
    const hasNextFallback = i < attemptOrder.length - 1;
    const timeoutMs = model === FALLBACK_GEMINI_MODEL ? fallbackTimeoutMs : primaryTimeoutMs;
    const ai = getGeminiClient(timeoutMs);

    const generationConfig: { thinking_level: 'low' | 'minimal'; max_output_tokens?: number } = {
      thinking_level: model === FALLBACK_GEMINI_MODEL ? 'minimal' : 'low',
    };
    if (typeof maxOutputTokens === 'number' && maxOutputTokens > 0) {
      generationConfig.max_output_tokens = maxOutputTokens;
    }

    const requestPayload: Record<string, unknown> = {
      model,
      input,
      store: false,
      generation_config: generationConfig,
    };
    if (systemInstruction) {
      requestPayload.system_instruction = systemInstruction;
    }
    if (responseSchema) {
      requestPayload.response_format = {
        type: 'text',
        mime_type: 'application/json',
        schema: responseSchema,
      };
    }

    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const interaction = await Promise.race([
        ai.interactions.create(requestPayload as Parameters<typeof ai.interactions.create>[0]),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(new Error(`Gemini model ${model} timed out after ${timeoutMs}ms`));
          }, timeoutMs);
        }),
      ]);
      if (timer) clearTimeout(timer);

      const text = ('output_text' in interaction && typeof interaction.output_text === 'string' ? interaction.output_text : '').trim();
      if (!text) {
        throw new Error(`Gemini model ${model} returned an empty response.`);
      }
      return { text, model };
    } catch (err: unknown) {
      if (timer) clearTimeout(timer);
      lastError = err;
      if (model === 'gemini-4-hydrogen') {
        hydrogenCooldownUntilMs = Date.now() + 2 * 60 * 1000;
      }
      if (!hasNextFallback) {
        throw err;
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Gemini request failed');
}

interface PublicIntakeRecord {
  id: string;
  kind: 'applicant' | 'university';
  fullName?: string;
  email: string;
  roleRequested?: 'student' | 'teacher';
  universityId?: string;
  universityName?: string;
  departmentName?: string;
  academicCode?: string;
  contactName?: string;
  website?: string;
  location?: string;
  requestedPlan?: string;
  statement?: string;
  status: string;
  createdAt: string;
  charterPdfUrl?: string;
  charterPdfName?: string;
  charterPdfSize?: number;
}

const publicIntakeStore: PublicIntakeRecord[] = [];

interface PublicContactRecord {
  id: string;
  name: string;
  email: string;
  message: string;
  createdAt: string;
}

const publicContactStore: PublicContactRecord[] = [];

const tenantPlanStore = new Map<string, TenantEntitlement>();

const PLAN_LIMITS_SERVER: Record<PlanTier, { maxTeachers: number; maxStudents: number; dailyAiRunsLimit: number }> = {
  plan_management: { maxTeachers: 25, maxStudents: 500, dailyAiRunsLimit: 0 },
  plan_study_hub: { maxTeachers: 75, maxStudents: 2000, dailyAiRunsLimit: 1200 },
  plan_all_inclusive: { maxTeachers: 250, maxStudents: 5000, dailyAiRunsLimit: 2500 },
  plan_custom: { maxTeachers: 500, maxStudents: 15000, dailyAiRunsLimit: 10000 },
};

const tenantDailyAiCounters = new Map<string, { date: string; count: number }>();

function getTenantDailyAiUsage(universityId: string): number {
  const today = new Date().toISOString().slice(0, 10);
  const entry = tenantDailyAiCounters.get(universityId);
  if (!entry || entry.date !== today) return 0;
  return entry.count;
}

function recordTenantAiUsage(universityId: unknown) {
  if (typeof universityId !== 'string' || !universityId.trim()) return;
  const cleanId = universityId.trim();
  const today = new Date().toISOString().slice(0, 10);
  const current = getTenantDailyAiUsage(cleanId);
  tenantDailyAiCounters.set(cleanId, { date: today, count: current + 1 });
}

function checkTenantEntitlement(
  universityId: unknown,
  feature: 'study_hub' | 'teacher_ai'
): { ok: true } | { ok: false; status: number; error: string } {
  if (typeof universityId !== 'string' || !universityId.trim()) {
    return {
      ok: false,
      status: 400,
      error: 'universityId is required for subscription entitlement verification.',
    };
  }
  const cleanId = universityId.trim();
  const ent = resolveTenantEntitlement(cleanId, tenantPlanStore, workspaceData.universities);
  if (!ent) {
    return {
      ok: false,
      status: 403,
      error: 'Institution subscription could not be verified.',
    };
  }
  if (ent.status === 'expired' || ent.status === 'suspended') {
    return {
      ok: false,
      status: 403,
      error: `Institution subscription is currently ${ent.status}. Renew or reactivate to use AI features.`,
    };
  }
  const customStudyHub = ent.planId === 'plan_custom' ? ent.customLimits?.includesStudyHub ?? true : false;
  const customTeacherAi = ent.planId === 'plan_custom' ? ent.customLimits?.includesTeacherAISuite ?? true : false;

  if (feature === 'study_hub' && ent.planId === 'plan_management' && !customStudyHub) {
    return {
      ok: false,
      status: 403,
      error: 'Student Study Hub AI tools require Management + Student Study Hub ($199/sem), All-Inclusive Suite ($499/yr), or a Custom Enterprise plan.',
    };
  }
  if (feature === 'study_hub' && ent.planId === 'plan_custom' && !customStudyHub) {
    return {
      ok: false,
      status: 403,
      error: 'Student Study Hub AI tools are not enabled in this institution’s Custom Enterprise plan.',
    };
  }
  if (feature === 'teacher_ai' && ent.planId !== 'plan_all_inclusive' && !(ent.planId === 'plan_custom' && customTeacherAi)) {
    return {
      ok: false,
      status: 403,
      error: 'Teacher AI Assessment Generation requires the All-Inclusive Suite ($499/yr) or Custom Enterprise plan.',
    };
  }
  const defaultLimit = PLAN_LIMITS_SERVER[ent.planId].dailyAiRunsLimit;
  const dailyLimit =
    ent.planId === 'plan_custom' && typeof ent.customLimits?.dailyAiRunsLimit === 'number'
      ? Math.max(0, ent.customLimits.dailyAiRunsLimit)
      : defaultLimit;
  const usedToday = getTenantDailyAiUsage(cleanId);
  if (dailyLimit > 0 && usedToday >= dailyLimit) {
    return {
      ok: false,
      status: 429,
      error: `Institution daily AI allowance reached (${usedToday}/${dailyLimit} runs today). Upgrade tier or adjust your Custom Enterprise quota to continue.`,
    };
  }
  return { ok: true };
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  const aBuf = Buffer.from(aHex, 'utf8');
  const bBuf = Buffer.from(bHex, 'utf8');
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 } as const;

function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, SCRYPT_OPTIONS).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasswordScrypt(password: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  const derivedHex = crypto.scryptSync(password, salt, 64, SCRYPT_OPTIONS).toString('hex');
  return timingSafeHexEqual(derivedHex, expectedHex);
}

function generateSecureCode(prefix: string): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let raw = '';
  for (let i = 0; i < 8; i++) {
    raw += chars[bytes[i] % chars.length];
  }
  return prefix ? `${prefix}-${raw.slice(0, 4)}-${raw.slice(4)}` : `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

interface StoredInvitation {
  id: string;
  universityId: string;
  email: string;
  displayName: string;
  role: 'teacher' | 'university_admin';
  codeHash: string;
  codeMask: string;
  expiresAtMs: number;
  usedAtMs: number | null;
  revoked: boolean;
  resendCount: number;
  departmentId?: string;
  allowedDepartmentIds?: string[];
  designation?: string;
  facultyCode?: string;
  assignedCourseIds?: string[];
}

interface StoredStudentActivation {
  uid: string;
  universityId: string;
  email: string;
  displayName: string;
  tokenHash: string;
  tokenMask: string;
  expiresAtMs: number;
  usedAtMs: number | null;
  revoked: boolean;
}

interface StoredAdminActivation {
  uid: string;
  universityId: string;
  universityName: string;
  email: string;
  displayName: string;
  tokenHash: string;
  tokenMask: string;
  expiresAtMs: number;
  usedAtMs: number | null;
  revoked: boolean;
}

interface StoredAuthAccount {
  uid: string;
  email: string;
  displayName: string;
  role: 'teacher' | 'student' | 'university_admin' | 'super_admin';
  universityId: string;
  passwordHash: string;
  status: 'active' | 'suspended';
  activationStatus: 'active' | 'pending' | 'revoked';
  isInitialUniversityAdmin?: boolean;
}

const invitationStore = new Map<string, StoredInvitation>();

const studentActivationStore = new Map<string, StoredStudentActivation>();
const adminActivationStore = new Map<string, StoredAdminActivation>();
const authAccountStore = new Map<string, StoredAuthAccount>();
const usedInvitationCodeHashes = new Set<string>();
const redeemedTokenHashes = new Set<string>();
const processedWebhookIds = new Set<string>();

interface PendingPasswordChange {
  email: string;
  displayName: string;
  codeHash: string;
  pendingPasswordHash: string;
  expiresAtMs: number;
  used?: boolean;
}
const pendingPasswordChanges = new Map<string, PendingPasswordChange>();

const AUTH_PERSIST_PATH = path.join(process.cwd(), '.autoquiz-data', 'auth-hashes.json');
const AUTH_FALLBACK_PATH = path.join(os.tmpdir(), 'autoquiz-pro-auth-hashes.json');
let activeAuthPersistPath = AUTH_PERSIST_PATH;
const DEVICES_PERSIST_PATH = path.join(process.cwd(), '.autoquiz-data', 'device-sessions.json');
const DEVICES_FALLBACK_PATH = path.join(os.tmpdir(), 'autoquiz-pro-device-sessions.json');
let activeDevicesPersistPath = DEVICES_PERSIST_PATH;
const WORKSPACE_DATA_PATH = path.join(process.cwd(), '.autoquiz-data', 'workspace-state.json');
const WORKSPACE_FALLBACK_PATH = path.join(os.tmpdir(), 'autoquiz-pro-workspace-state.json');
let activeWorkspaceDataPath = WORKSPACE_DATA_PATH;
let workspaceData = loadWorkspaceDataFromFile(WORKSPACE_DATA_PATH);
if (workspaceData.version === 1 && workspaceData.updatedAt === new Date(0).toISOString()) {
  const fallbackLoaded = loadWorkspaceDataFromFile(WORKSPACE_FALLBACK_PATH);
  if (fallbackLoaded.version > 1 || fallbackLoaded.updatedAt !== new Date(0).toISOString()) {
    workspaceData = fallbackLoaded;
    activeWorkspaceDataPath = WORKSPACE_FALLBACK_PATH;
  }
}
let dbHydratedSuccessfully = false;
let wsDbSyncTimer: NodeJS.Timeout | null = null;
function scheduleWorkspaceDbSync() {
  if (getDbBackendMode() === 'local_fallback' || !dbHydratedSuccessfully) return;
  if (wsDbSyncTimer) clearTimeout(wsDbSyncTimer);
  wsDbSyncTimer = setTimeout(() => {
    wsDbSyncTimer = null;
    void saveWorkspaceToDb(workspaceData as unknown as Record<string, unknown>);
  }, 400);
}

function persistWorkspaceData() {
  scheduleWorkspaceDbSync();
  try {
    saveWorkspaceDataToFile(activeWorkspaceDataPath, workspaceData);
  } catch {
    try {
      activeWorkspaceDataPath = WORKSPACE_FALLBACK_PATH;
      saveWorkspaceDataToFile(activeWorkspaceDataPath, workspaceData);
    } catch {
      // Ignore write failures on restricted filesystems
    }
  }
}
const DEVICE_TOKEN_SECRET = process.env.DEVICE_TOKEN_SECRET || crypto.randomBytes(32).toString('hex');

interface StoredDeviceSession {
  deviceId: string;
  browser: string;
  os: string;
  deviceLabel: string;
  userAgent: string;
  ip: string;
  confirmed: boolean;
  revoked: boolean;
  firstSeenAt: string;
  lastSeenAt: string;
  confirmationEmailStatus: 'sent' | 'queued' | 'failed' | 'not_sent';
}

const userDeviceStore = new Map<string, StoredDeviceSession[]>();
const pendingSignOutConfirmEmails = new Set<string>();
const tenantUserAiLimitOverrides = new Map<string, { universityId: string; userUid: string; limit: number }>();
const tenantRoleAiLimits = new Map<string, { studentDailyAiLimit: number; facultyDailyAiLimit: number }>();

function stripCrLf(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

const STRICT_XSS_REGEX =
  /<\s*\/?\s*(?:script|iframe|object|embed|applet|base|meta|link)\b|<\s*svg[^>]*\bon[a-z]+\s*=|\bon(?:error|load|click|dblclick|mouseover|mouseenter|mouseleave|focus|blur|change|submit|input|keydown|keyup)\s*=|(?:javascript|vbscript)\s*:|data\s*:\s*(?:text\/html|image\/svg\+xml)|expression\s*\(/i;

const CODE_FIELD_XSS_REGEX =
  /<\s*\/?\s*(?:script|iframe|object|embed)\b|(?:javascript|vbscript)\s*:|data\s*:\s*text\/html/i;

const PASSWORD_KEYS = new Set(['password', 'newPassword', 'requestedPassword', 'currentPassword', 'confirmPassword']);
const CODE_CONTENT_KEYS = new Set(['contentText', 'prompt', 'correctAnswer', 'explanation', 'aiSummary', 'statement']);

function isSafeMediaOrHttpUrl(value: unknown, allowDataImage = false): boolean {
  if (typeof value !== 'string' || !value.trim()) return true;
  const trimmed = value.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (trimmed.length > 500000) return false;
  if (allowDataImage && /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return true;
  }
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return !STRICT_XSS_REGEX.test(trimmed);
  }
  return isValidHttpUrl(trimmed, false);
}

function findXssPayloadPath(value: unknown, keyName = '', depth = 0): string | null {
  if (depth > 6 || value === null || value === undefined) return null;
  if (PASSWORD_KEYS.has(keyName)) return null;

  if (typeof value === 'string') {
    if (value.includes('\u0000')) return keyName || 'payload';
    const regex = CODE_CONTENT_KEYS.has(keyName) ? CODE_FIELD_XSS_REGEX : STRICT_XSS_REGEX;
    if (regex.test(value)) {
      return keyName || 'payload';
    }
    return null;
  }

  if (Array.isArray(value)) {
    for (let i = 0; i < Math.min(value.length, 200); i++) {
      const hit = findXssPayloadPath(value[i], keyName, depth + 1);
      if (hit) return hit;
    }
    return null;
  }

  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    for (const [k, v] of entries) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype' || k.startsWith('$')) {
        return k;
      }
      const hit = findXssPayloadPath(v, k, depth + 1);
      if (hit) return hit;
    }
  }
  return null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function loadPersistedDevices(): boolean {
  try {
    const { raw, source } = readSecureJsonWithFallback(DEVICES_PERSIST_PATH, DEVICES_FALLBACK_PATH);
    if (!raw) return false;
    const parsed = parsePersistedDeviceState<StoredDeviceSession>(raw);
    userDeviceStore.clear();
    for (const [emailKey, list] of parsed.devices.entries()) {
      userDeviceStore.set(emailKey, list);
    }
    pendingSignOutConfirmEmails.clear();
    for (const emailKey of parsed.pendingSignOutConfirm.values()) {
      pendingSignOutConfirmEmails.add(emailKey);
    }
    return source === 'fallback';
  } catch {
    return false;
  }
}

let devicesDbSyncTimer: NodeJS.Timeout | null = null;
function buildDevicesSnapshotForDb() {
  const devicesByEmail: Record<string, Array<Record<string, unknown>>> = {};
  for (const [k, list] of userDeviceStore.entries()) {
    devicesByEmail[k] = list as unknown as Array<Record<string, unknown>>;
  }
  return {
    devicesByEmail,
    pendingSignOutConfirmEmails: Array.from(pendingSignOutConfirmEmails),
  };
}
function scheduleDevicesDbSync() {
  if (getDbBackendMode() === 'local_fallback' || !dbHydratedSuccessfully) return;
  if (devicesDbSyncTimer) clearTimeout(devicesDbSyncTimer);
  devicesDbSyncTimer = setTimeout(() => {
    devicesDbSyncTimer = null;
    void saveDevicesSnapshotToDb(buildDevicesSnapshotForDb());
  }, 400);
}

function savePersistedDevices() {
  scheduleDevicesDbSync();
  const out = serializePersistedDeviceState(userDeviceStore, pendingSignOutConfirmEmails);
  try {
    saveSecureJsonFile(activeDevicesPersistPath, out);
  } catch {
    try {
      activeDevicesPersistPath = DEVICES_FALLBACK_PATH;
      saveSecureJsonFile(activeDevicesPersistPath, out);
    } catch {
      // Non-blocking fallback
    }
  }
}

function signDeviceToken(email: string, deviceId: string, action: 'confirm' | 'revoke'): string {
  const payload = Buffer.from(
    JSON.stringify({ email: email.toLowerCase(), deviceId, action, exp: Date.now() + 72 * 3600 * 1000 }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', DEVICE_TOKEN_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyDeviceToken(
  token: string
): { email: string; deviceId: string; action: 'confirm' | 'revoke' } | null {
  if (!token || !token.includes('.')) return null;
  const [payloadB64, sigB64] = token.split('.');
  if (!payloadB64 || !sigB64) return null;
  const expected = crypto.createHmac('sha256', DEVICE_TOKEN_SECRET).update(payloadB64).digest('base64url');
  if (!timingSafeHexEqual(sha256Hex(sigB64), sha256Hex(expected))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      email?: string;
      deviceId?: string;
      action?: string;
      exp?: number;
    };
    if (!parsed.email || !parsed.deviceId || (parsed.action !== 'confirm' && parsed.action !== 'revoke')) {
      return null;
    }
    if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return null;
    return { email: parsed.email.toLowerCase(), deviceId: parsed.deviceId, action: parsed.action };
  } catch {
    return null;
  }
}

function sanitizeClientDevice(raw: unknown): {
  deviceId: string;
  browser: string;
  os: string;
  deviceLabel: string;
  userAgent: string;
} | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const deviceId =
    typeof obj.deviceId === 'string' && /^[a-zA-Z0-9_-]{6,64}$/.test(obj.deviceId.trim())
      ? obj.deviceId.trim()
      : '';
  if (!deviceId) return null;
  const browser = isCleanText(obj.browser, 1, 60) ? obj.browser.trim() : 'Web Browser';
  const osName = isCleanText(obj.os, 1, 60) ? obj.os.trim() : 'Unknown OS';
  const deviceLabel = isCleanText(obj.deviceLabel, 2, 120)
    ? obj.deviceLabel.trim()
    : `${browser} on ${osName}`;
  const userAgent = typeof obj.userAgent === 'string' ? obj.userAgent.slice(0, 240) : '';
  return { deviceId, browser, os: osName, deviceLabel, userAgent };
}

function getBaseOrigin(req: express.Request): string {
  const configuredAppUrl = process.env.APP_URL?.trim();
  if (configuredAppUrl) {
    try {
      const parsed = new URL(configuredAppUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      // Fall through to validated host check
    }
  }

  const rawHost = typeof req.headers.host === 'string' ? req.headers.host.trim() : '';
  const safeHost = /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(rawHost) ? rawHost : '';
  const proto = req.protocol === 'https' || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';

  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (originHeader && safeHost) {
    try {
      const parsedOrigin = new URL(originHeader);
      if (
        (parsedOrigin.protocol === 'http:' || parsedOrigin.protocol === 'https:') &&
        parsedOrigin.host.toLowerCase() === safeHost.toLowerCase()
      ) {
        return parsedOrigin.origin;
      }
    } catch {
      // Ignore invalid Origin header
    }
  }

  if (safeHost) {
    return `${proto}://${safeHost}`;
  }
  return `http://localhost:${PORT}`;
}

async function recordDeviceAndAlertIfNew(params: {
  req: express.Request;
  email: string;
  displayName: string;
  device: unknown;
  forceSendAlert?: boolean;
  alertReason?: SignInAlertReason;
}) {
  const cleanEmail = stripCrLf(params.email).toLowerCase();
  const cleanName = stripCrLf(params.displayName).slice(0, 120) || cleanEmail;
  const rawDevice = sanitizeClientDevice(params.device);
  const device = rawDevice
    ? {
        ...rawDevice,
        browser: stripCrLf(rawDevice.browser).slice(0, 60),
        os: stripCrLf(rawDevice.os).slice(0, 60),
        deviceLabel: stripCrLf(rawDevice.deviceLabel).slice(0, 120),
      }
    : {
        deviceId: `dev_${sha256Hex(`${params.req.headers['user-agent'] || 'browser'}:${params.req.ip || 'local'}`).slice(0, 14)}`,
        browser: 'Web Browser',
        os: 'Unknown OS',
        deviceLabel: 'New Browser / Device',
        userAgent: String(params.req.headers['user-agent'] || '').slice(0, 240),
      };

  const ipHeader = typeof params.req.headers['x-forwarded-for'] === 'string'
    ? params.req.headers['x-forwarded-for'].split(',')[0].trim()
    : '';
  const ip = (ipHeader || params.req.ip || '127.0.0.1').slice(0, 64);
  const nowIso = new Date().toISOString();

  const existingList = userDeviceStore.get(cleanEmail) || [];
  const existingIdx = existingList.findIndex((d) => d.deviceId === device.deviceId);
  const existing = existingIdx >= 0 ? existingList[existingIdx] : undefined;
  const hasOtherDevice = existingList.some((d) => d.deviceId !== device.deviceId && !d.revoked);

  const isBrandNewDevice = !existing;
  const wasRevoked = Boolean(existing?.revoked);
  const browserChanged = existing ? existing.browser !== device.browser || existing.os !== device.os : false;
  const shouldSendEmail = Boolean(
    params.forceSendAlert ||
      wasRevoked ||
      browserChanged ||
      (isBrandNewDevice && hasOtherDevice) ||
      (isBrandNewDevice && existingList.length === 0 && Boolean(params.forceSendAlert))
  );

  let record: StoredDeviceSession;
  if (existing) {
    record = {
      ...existing,
      browser: device.browser,
      os: device.os,
      deviceLabel: device.deviceLabel,
      userAgent: device.userAgent,
      ip,
      revoked: wasRevoked ? true : existing.revoked,
      confirmed: shouldSendEmail ? false : existing.confirmed,
      lastSeenAt: nowIso,
    };
    existingList[existingIdx] = record;
  } else {
    record = {
      deviceId: device.deviceId,
      browser: device.browser,
      os: device.os,
      deviceLabel: device.deviceLabel,
      userAgent: device.userAgent,
      ip,
      confirmed: params.forceSendAlert ? false : !hasOtherDevice,
      revoked: false,
      firstSeenAt: nowIso,
      lastSeenAt: nowIso,
      confirmationEmailStatus: 'not_sent',
    };
    existingList.unshift(record);
  }

  // Keep list bounded to most recent 15 devices
  const bounded = existingList.slice(0, 15);
  userDeviceStore.set(cleanEmail, bounded);
  savePersistedDevices();

  const effectiveReason: SignInAlertReason =
    params.alertReason === 'post_signout' ? 'post_signout' : 'new_device';
  let emailDispatch: Awaited<ReturnType<typeof dispatchSystemEmailPayload>> | null = null;
  if (shouldSendEmail) {
    const baseUrl = getBaseOrigin(params.req);
    const confirmToken = signDeviceToken(cleanEmail, device.deviceId, 'confirm');
    const revokeToken = signDeviceToken(cleanEmail, device.deviceId, 'revoke');
    const confirmUrl = `${baseUrl}/api/auth/device-confirm?token=${encodeURIComponent(confirmToken)}`;
    const revokeUrl = `${baseUrl}/api/auth/device-confirm?token=${encodeURIComponent(revokeToken)}`;

    const { subject, body } = buildSignInConfirmationEmail({
      reason: effectiveReason,
      displayName: cleanName,
      email: cleanEmail,
      deviceLabel: device.deviceLabel,
      deviceId: device.deviceId,
      ip,
      timestampUtc: `${nowIso.replace('T', ' ').slice(0, 19)} UTC`,
      confirmUrl,
      revokeUrl,
    });

    emailDispatch = await dispatchSystemEmailPayload(cleanEmail, subject, body);
    record.confirmationEmailStatus = emailDispatch.status;
    savePersistedDevices();
  }

  return {
    newDeviceDetected: isBrandNewDevice || wasRevoked || browserChanged,
    confirmationEmailSent: shouldSendEmail,
    alertReason: shouldSendEmail ? effectiveReason : null,
    device: record,
    devices: bounded,
    emailDispatch,
  };
}

function loadPersistedAuthState(): boolean {
  try {
    const { raw: rawUnknown, source } = readSecureJsonWithFallback(AUTH_PERSIST_PATH, AUTH_FALLBACK_PATH);
    if (!rawUnknown || typeof rawUnknown !== 'object') return false;
    const raw = rawUnknown as Record<string, unknown>;
    const hasLegacyUsedPwHashes = Array.isArray(raw.usedPasswordHashes) && raw.usedPasswordHashes.length > 0;
    if (Array.isArray(raw.usedInvitationCodeHashes)) {
      for (const h of raw.usedInvitationCodeHashes) {
        if (typeof h === 'string') usedInvitationCodeHashes.add(h);
      }
    }
    if (Array.isArray(raw.usedRedeemedTokenHashes)) {
      for (const h of raw.usedRedeemedTokenHashes) {
        if (typeof h === 'string') redeemedTokenHashes.add(h);
      }
    }
    if (Array.isArray(raw.processedWebhookIds)) {
      for (const id of raw.processedWebhookIds) {
        if (typeof id === 'string') processedWebhookIds.add(id);
      }
    }
    if (Array.isArray(raw.invitations)) {
      for (const inv of raw.invitations) {
        if (inv && typeof inv.id === 'string' && typeof inv.codeHash === 'string' /* timingSafe */) {
          invitationStore.set(inv.id, inv as StoredInvitation);
        }
      }
    }
    if (Array.isArray(raw.accounts)) {
      for (const acct of raw.accounts) {
        if (acct && typeof acct.email === 'string') {
          authAccountStore.set(acct.email.toLowerCase(), {
            ...(acct as StoredAuthAccount),
            email: acct.email.toLowerCase(),
            passwordHash: typeof acct.passwordHash === 'string' ? acct.passwordHash : '',
          });
        }
      }
    }
    if (Array.isArray(raw.adminActivations)) {
      for (const adm of raw.adminActivations) {
        if (adm && typeof adm.email === 'string' && typeof adm.tokenHash === 'string' /* timingSafe */) {
          adminActivationStore.set(adm.email.toLowerCase(), adm as StoredAdminActivation);
        }
      }
    }
    if (Array.isArray(raw.studentActivations)) {
      for (const st of raw.studentActivations) {
        if (st && typeof st.email === 'string' && typeof st.tokenHash === 'string' /* timingSafe */) {
          studentActivationStore.set(st.email.toLowerCase(), st as StoredStudentActivation);
        }
      }
    }
    if (Array.isArray(raw.tenantPlans)) {
      for (const tp of raw.tenantPlans) {
        if (
          tp &&
          typeof tp.universityId === 'string' &&
          tp.entitlement &&
          typeof tp.entitlement.planId === 'string' &&
          typeof tp.entitlement.status === 'string'
        ) {
          tenantPlanStore.set(tp.universityId, tp.entitlement);
        }
      }
    }
    if (Array.isArray(raw.tenantRoleAiLimits)) {
      for (const entry of raw.tenantRoleAiLimits) {
        if (
          entry &&
          typeof entry.universityId === 'string' &&
          typeof entry.studentDailyAiLimit === 'number' &&
          typeof entry.facultyDailyAiLimit === 'number'
        ) {
          tenantRoleAiLimits.set(entry.universityId, {
            studentDailyAiLimit: entry.studentDailyAiLimit,
            facultyDailyAiLimit: entry.facultyDailyAiLimit,
          });
        }
      }
    }
    if (Array.isArray(raw.tenantUserAiLimitOverrides)) {
      for (const ov of raw.tenantUserAiLimitOverrides) {
        if (
          ov &&
          typeof ov.universityId === 'string' &&
          typeof ov.userUid === 'string' &&
          typeof ov.limit === 'number'
        ) {
          tenantUserAiLimitOverrides.set(`${ov.universityId}:${ov.userUid}`, {
            universityId: ov.universityId,
            userUid: ov.userUid,
            limit: ov.limit,
          });
        }
      }
    }
    return source === 'fallback' || hasLegacyUsedPwHashes;
  } catch {
    return false;
  }
}

let authDbSyncTimer: NodeJS.Timeout | null = null;
function buildAuthSnapshotForDb() {
  return {
    usedPasswordHashes: [] as string[],
    usedInvitationCodeHashes: Array.from(usedInvitationCodeHashes),
    usedRedeemedTokenHashes: Array.from(redeemedTokenHashes),
    processedWebhookIds: Array.from(processedWebhookIds),
    accounts: Array.from(authAccountStore.values()) as unknown as Array<Record<string, unknown>>,
    invitations: Array.from(invitationStore.values()) as unknown as Array<Record<string, unknown>>,
    adminActivations: Array.from(adminActivationStore.values()) as unknown as Array<Record<string, unknown>>,
    studentActivations: Array.from(studentActivationStore.values()) as unknown as Array<Record<string, unknown>>,
    tenantPlans: Array.from(tenantPlanStore.entries()).map(
      ([uniId, plan]) => [uniId, plan as unknown as Record<string, unknown>] as [string, Record<string, unknown>]
    ),
    tenantRoleAiLimits: Array.from(tenantRoleAiLimits.entries()),
    tenantUserAiLimitOverrides: Array.from(tenantUserAiLimitOverrides.entries()),
  };
}

function scheduleAuthDbSync() {
  if (getDbBackendMode() === 'local_fallback' || !dbHydratedSuccessfully) return;
  if (authDbSyncTimer) clearTimeout(authDbSyncTimer);
  authDbSyncTimer = setTimeout(() => {
    authDbSyncTimer = null;
    void saveAuthSnapshotToDb(buildAuthSnapshotForDb());
  }, 300);
}

async function flushAllPendingDbSyncs() {
  if (getDbBackendMode() === 'local_fallback' || !dbHydratedSuccessfully) return;
  const tasks: Array<Promise<unknown>> = [];
  if (authDbSyncTimer) {
    clearTimeout(authDbSyncTimer);
    authDbSyncTimer = null;
    tasks.push(saveAuthSnapshotToDb(buildAuthSnapshotForDb()));
  }
  if (wsDbSyncTimer) {
    clearTimeout(wsDbSyncTimer);
    wsDbSyncTimer = null;
    tasks.push(saveWorkspaceToDb(workspaceData as unknown as Record<string, unknown>));
  }
  if (devicesDbSyncTimer) {
    clearTimeout(devicesDbSyncTimer);
    devicesDbSyncTimer = null;
    tasks.push(saveDevicesSnapshotToDb(buildDevicesSnapshotForDb()));
  }
  if (tasks.length > 0) {
    await Promise.allSettled(tasks);
  }
}

function savePersistedAuthState() {
  scheduleAuthDbSync();
  const payload = {
    usedPasswordHashes: [] as string[],
    usedInvitationCodeHashes: Array.from(usedInvitationCodeHashes),
    usedRedeemedTokenHashes: Array.from(redeemedTokenHashes),
    processedWebhookIds: Array.from(processedWebhookIds),
    accounts: Array.from(authAccountStore.values()),
    invitations: Array.from(invitationStore.values()),
    adminActivations: Array.from(adminActivationStore.values()),
    studentActivations: Array.from(studentActivationStore.values()),
    tenantPlans: Array.from(tenantPlanStore.entries()).map(([universityId, entitlement]) => ({
      universityId,
      entitlement,
    })),
    tenantRoleAiLimits: Array.from(tenantRoleAiLimits.entries()).map(([universityId, limits]) => ({
      universityId,
      ...limits,
    })),
    tenantUserAiLimitOverrides: Array.from(tenantUserAiLimitOverrides.values()),
  };
  try {
    saveSecureJsonFile(activeAuthPersistPath, payload);
  } catch {
    try {
      activeAuthPersistPath = AUTH_FALLBACK_PATH;
      saveSecureJsonFile(activeAuthPersistPath, payload);
    } catch {
      // Non-blocking fallback
    }
  }
}

function generateUniqueInvitationCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 5000; attempt++) {
    const bytes = crypto.randomBytes(8);
    let raw = '';
    for (let i = 0; i < 8; i++) {
      raw += chars[bytes[i] % chars.length];
    }
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4)}`;
    const hash = sha256Hex(formatted);
    const rawHash = sha256Hex(raw);
    if (!usedInvitationCodeHashes.has(hash) && !usedInvitationCodeHashes.has(rawHash)) {
      usedInvitationCodeHashes.add(hash);
      usedInvitationCodeHashes.add(rawHash);
      savePersistedAuthState();
      return formatted;
    }
  }
  const tail = Date.now().toString(36).slice(-4).toUpperCase();
  const head = crypto.randomBytes(4).toString('hex').slice(0, 4).toUpperCase();
  const fallback = `${head}-${tail}`;
  usedInvitationCodeHashes.add(sha256Hex(fallback));
  usedInvitationCodeHashes.add(sha256Hex(fallback.replace(/-/g, '')));
  savePersistedAuthState();
  return fallback;
}

function enforceSingleRoleOnServer(
  email: string,
  targetRole: PlatformRole,
  allowSameRoleReissue = false
) {
  const cleanEmail = email.trim().toLowerCase();
  return checkEmailRoleConflict({
    email: cleanEmail,
    targetRole,
    superAdminEmail: SUPER_ADMIN_EMAIL,
    existingAccount: authAccountStore.get(cleanEmail),
    adminActivation: adminActivationStore.get(cleanEmail),
    studentActivation: studentActivationStore.get(cleanEmail),
    invitations: invitationStore.values(),
    workspaceUsers: workspaceData.users,
    workspaceTeacherInvitations: workspaceData.teacherInvitations,
    allowSameRoleReissue,
  });
}

function ensureWorkspaceAccountsHydrated(): boolean {
  const res = hydrateActivatedAccountsFromWorkspace({
    workspaceUsers: workspaceData.users,
    accounts: authAccountStore,
    superAdminEmail: SUPER_ADMIN_EMAIL,
  });
  if (res.migratedEmails.length > 0 && getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully) {
    for (const mig of res.migratedEmails) {
      if (mig.oldEmail !== SUPER_ADMIN_EMAIL) {
        void deleteStaleUserProfileEmailFromDb(mig.oldEmail, mig.uid);
      }
    }
  }
  return (
    res.hydratedEmails.length > 0 ||
    res.syncedStatusEmails.length > 0 ||
    res.migratedEmails.length > 0
  );
}

function ensureAccountActivatedForEmail(email: string): StoredAuthAccount | null {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || cleanEmail === SUPER_ADMIN_EMAIL) return null;

  if (!authAccountStore.has(cleanEmail)) {
    ensureWorkspaceAccountsHydrated();
  }
  const { account, recovered } = recoverActivatedAccountFromStores({
    email: cleanEmail,
    superAdminEmail: SUPER_ADMIN_EMAIL,
    accounts: authAccountStore,
    workspaceUsers: workspaceData.users,
    fallbackUniversityId: String(workspaceData.universities[0]?.id || '').trim() || 'uni_default',
    studentActivation: studentActivationStore.get(cleanEmail),
    adminActivation: adminActivationStore.get(cleanEmail),
    invitations: invitationStore.values(),
  });
  if (recovered && account) {
    if (account.status === 'active' && account.activationStatus === 'active') {
      upsertWorkspaceUserActivation({ workspaceUsers: workspaceData.users, account });
      persistWorkspaceData();
    }
    savePersistedAuthState();
  }
  return account;
}

hydrateTenantPlansFromWorkspace(tenantPlanStore, workspaceData.universities);
const authLoadedFromFallback = loadPersistedAuthState();
const devicesLoadedFromFallback = loadPersistedDevices();
const startupHydrated = ensureWorkspaceAccountsHydrated();

const startupRoleRepair = reconcilePrimaryAccountRoles({
  accounts: authAccountStore,
  adminActivations: adminActivationStore,
  studentActivations: studentActivationStore,
  invitations: invitationStore,
  workspaceUsers: workspaceData.users,
  workspaceTeacherInvitations: workspaceData.teacherInvitations,
  superAdminEmail: SUPER_ADMIN_EMAIL,
});
if (
  authLoadedFromFallback ||
  startupHydrated ||
  startupRoleRepair.repairedEmails.length > 0 ||
  startupRoleRepair.revokedInvitationIds.length > 0
) {
  savePersistedAuthState();
}
if (startupRoleRepair.repairedEmails.length > 0 || startupRoleRepair.revokedInvitationIds.length > 0) {
  persistWorkspaceData();
}
if (devicesLoadedFromFallback) {
  savePersistedDevices();
}

// Seed official Super Admin password account only when explicitly configured via env var
// (Verified Google Sign-In as SUPER_ADMIN_EMAIL remains active regardless.)
const configuredSuperAdminPassword = (process.env.SUPER_ADMIN_INITIAL_PASSWORD || '').trim();
if (configuredSuperAdminPassword && !authAccountStore.has(SUPER_ADMIN_EMAIL)) {
  const initialSuperAdminHash = hashPasswordScrypt(configuredSuperAdminPassword);
  authAccountStore.set(SUPER_ADMIN_EMAIL, {
    uid: 'usr_super_admin_primary',
    email: SUPER_ADMIN_EMAIL,
    displayName: 'Platform Super Administrator',
    role: 'super_admin',
    universityId: 'platform',
    passwordHash: initialSuperAdminHash,
    status: 'active',
    activationStatus: 'active',
  });
  savePersistedAuthState();
}

interface CachedSmtp {
  fingerprint: string;
  transporter: ReturnType<typeof nodemailer.createTransport>;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  from: string;
}

let cachedSmtp: CachedSmtp | null = null;

function resetSmtpTransporter() {
  if (!cachedSmtp) return;
  try {
    cachedSmtp.transporter.close();
  } catch {
    // Ignore close errors
  }
  cachedSmtp = null;
}

function getSmtpTransporter(): CachedSmtp | null {
  const host = (process.env.SMTP_HOST?.trim() || '').replace(/^["']|["']$/g, '').trim();
  const rawPort = Number((process.env.SMTP_PORT?.trim() || '587').replace(/^["']|["']$/g, ''));
  const port = Number.isFinite(rawPort) && rawPort > 0 ? rawPort : 587;
  const user = normalizeSmtpUser(process.env.SMTP_USER);
  const rawPass = process.env.SMTP_PASS || '';
  const from =
    process.env.SMTP_FROM?.trim() ||
    (user ? `AutoQuiz Pro <${user}>` : 'AutoQuiz Pro <autoquizproaigenerator2026@gmail.com>');

  if (!host || !user || !rawPass.trim()) {
    resetSmtpTransporter();
    return null;
  }
  if (isBlockedHostnameLiteral(host)) {
    logSecurityEvent({
      severity: 'critical',
      eventType: 'SSRF_BLOCKED',
      outcome: 'blocked',
      path: 'smtp-transport',
      detail: 'Blocked SMTP host pointing to loopback, private, or metadata address.',
    });
    resetSmtpTransporter();
    return null;
  }

  // Strip wrapping quotes, zero-width chars, and spaces on Gmail/Googlemail App Passwords.
  const pass = normalizeSmtpPass(host, rawPass);
  const secure = process.env.SMTP_SECURE?.trim()
    ? process.env.SMTP_SECURE.trim().toLowerCase() === 'true'
    : port === 465;

  const fingerprint = sha256Hex(`${host}|${port}|${secure}|${user}|${pass}|${from}`);
  if (cachedSmtp && cachedSmtp.fingerprint === fingerprint) {
    return cachedSmtp;
  }

  resetSmtpTransporter();
  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    requireTLS: !secure && port === 587,
    pool: false,
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 15000,
    tls: {
      minVersion: 'TLSv1.2',
    },
    auth: {
      user,
      pass,
    },
  });

  cachedSmtp = { fingerprint, transporter, host, port, secure, user, from };
  return cachedSmtp;
}

async function dispatchSystemEmailPayload(
  recipient: string,
  subject: string,
  body: string,
  options?: { replyTo?: string }
) {
  const smtp = getSmtpTransporter();
  const sender = smtp?.from || 'AutoQuiz Pro <autoquizproaigenerator2026@gmail.com>';
  const webhookUrl = process.env.EMAIL_WEBHOOK_URL?.trim();
  const safeRecipient = stripCrLf(recipient);
  const safeSubject = stripCrLf(subject).slice(0, 200);
  const safeReplyTo = options?.replyTo && isValidEmail(options.replyTo) ? stripCrLf(options.replyTo) : undefined;
  const createdAt = new Date().toISOString();

  if (smtp) {
    try {
      const info = await smtp.transporter.sendMail({
        from: smtp.from,
        to: safeRecipient,
        replyTo: safeReplyTo,
        subject: safeSubject,
        text: body || '',
        html: buildTransactionalEmailHtml(safeSubject, body || ''),
        date: new Date(),
      });
      if (!isSmtpSendAccepted(info)) {
        const rejectedStr = Array.isArray(info.rejected) && info.rejected.length > 0
          ? info.rejected.join(', ')
          : safeRecipient;
        return {
          ok: false,
          httpStatus: 502,
          sender: smtp.from,
          recipient: safeRecipient,
          subject: safeSubject,
          status: 'failed' as const,
          detail: `SMTP server did not accept recipient (${rejectedStr}). Response: ${info.response || 'no confirmation'}`,
          createdAt,
        };
      }
      return {
        ok: true,
        httpStatus: 200,
        sender: smtp.from,
        recipient: safeRecipient,
        subject: safeSubject,
        status: 'sent' as const,
        detail: `Delivered immediately via SMTP (${smtp.host}:${smtp.port}, accepted: ${safeRecipient}, messageId: ${info.messageId}, ${info.response || '250 OK'}).`,
        createdAt,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'SMTP delivery failed';
      if (/ECONN|ETIMEDOUT|ESOCKET|EPIPE|EAUTH|Unexpected socket close|Connection closed/i.test(msg)) {
        resetSmtpTransporter();
      }
      return {
        ok: false,
        httpStatus: 502,
        sender: smtp.from,
        recipient: safeRecipient,
        subject: safeSubject,
        status: 'failed' as const,
        detail: formatSmtpErrorDetail(smtp.host, msg),
        createdAt,
      };
    }
  }

  if (!webhookUrl) {
    return {
      ok: true,
      httpStatus: 200,
      sender,
      recipient: safeRecipient,
      subject: safeSubject,
      status: 'queued' as const,
      detail:
        'Live email credentials missing. Add SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and SMTP_FROM (or EMAIL_WEBHOOK_URL) in AI Studio Secrets for immediate inbox delivery.',
      createdAt,
    };
  }

  const ssrfCheck = await assertSafeOutboundUrl(webhookUrl);
  if (!ssrfCheck.ok) {
    logSecurityEvent({
      severity: 'critical',
      eventType: 'SSRF_BLOCKED',
      outcome: 'blocked',
      path: 'email-webhook',
      detail: ssrfCheck.reason,
    });
    return {
      ok: false,
      httpStatus: 400,
      sender,
      recipient: safeRecipient,
      subject: safeSubject,
      status: 'failed' as const,
      detail: `Email relay blocked by outbound safety policy: ${ssrfCheck.reason}`,
      createdAt,
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const relayRes = await fetch(ssrfCheck.url.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: sender,
        to: safeRecipient,
        ...(safeReplyTo ? { replyTo: safeReplyTo } : {}),
        subject: safeSubject,
        text: body || '',
        priority: 'high',
      }),
      redirect: 'manual',
      signal: controller.signal,
    });
    if (relayRes.status >= 300 && relayRes.status < 400) {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'SSRF_BLOCKED',
        outcome: 'blocked',
        path: 'email-webhook',
        detail: `Blocked outbound webhook redirect (HTTP ${relayRes.status}).`,
      });
      return {
        ok: false,
        httpStatus: 502,
        sender,
        recipient: safeRecipient,
        subject: safeSubject,
        status: 'failed' as const,
        detail: 'Email relay redirect was blocked by outbound safety policy.',
        createdAt,
      };
    }
    if (!relayRes.ok) {
      return {
        ok: false,
        httpStatus: 502,
        sender,
        recipient: safeRecipient,
        subject: safeSubject,
        status: 'failed' as const,
        detail: `Email relay returned HTTP ${relayRes.status}.`,
        createdAt,
      };
    }
    return {
      ok: true,
      httpStatus: 200,
      sender,
      recipient: safeRecipient,
      subject: safeSubject,
      status: 'sent' as const,
      detail: 'Provider confirmed immediate delivery acceptance.',
      createdAt,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      httpStatus: 502,
      sender,
      recipient: safeRecipient,
      subject: safeSubject,
      status: 'failed' as const,
      detail: err instanceof Error ? err.message : 'Relay connection error',
      createdAt,
    };
  } finally {
    clearTimeout(timeout);
  }
}

const authAttemptBuckets = new Map<string, { count: number; resetAtMs: number }>();
const actionRateBuckets = new Map<string, { count: number; resetAtMs: number }>();

function pruneExpiredBuckets(map: Map<string, { count: number; resetAtMs: number }>) {
  if (map.size < 2000) return;
  const now = Date.now();
  for (const [k, v] of map.entries()) {
    if (now > v.resetAtMs) map.delete(k);
  }
}

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const bucket = authAttemptBuckets.get(key);
  if (!bucket || now > bucket.resetAtMs) {
    return true;
  }
  return bucket.count < 5;
}
function recordFailedAuthAttempt(key: string) {
  pruneExpiredBuckets(authAttemptBuckets);
  const now = Date.now();
  const bucket = authAttemptBuckets.get(key);
  if (!bucket || now > bucket.resetAtMs) {
    authAttemptBuckets.set(key, { count: 1, resetAtMs: now + 15 * 60 * 1000 });
  } else {
    bucket.count += 1;
  }
}
function clearAuthAttempts(key: string) {
  authAttemptBuckets.delete(key);
}

function checkActionRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  pruneExpiredBuckets(actionRateBuckets);
  const now = Date.now();
  const bucket = actionRateBuckets.get(key);
  if (!bucket || now > bucket.resetAtMs) {
    actionRateBuckets.set(key, { count: 1, resetAtMs: now + windowMs });
    return true;
  }
  if (bucket.count >= maxRequests) {
    return false;
  }
  bucket.count += 1;
  return true;
}

interface ServerBillingRecord {
  invoiceNumber: string;
  universityId: string;
  universityName: string;
  planId: PlanTier;
  amount: number;
  currency: string;
  status: 'succeeded' | 'pending' | 'failed' | 'cancelled' | 'refunded';
  paymentProvider: string;
  idempotencyKey?: string;
  webhookEventId?: string;
  stripeSessionId?: string;
  stripePaymentIntentId?: string;
  processedAt: string;
}

const PLAN_CATALOG_SERVER: Record<
  PlanTier,
  { name: string; amount: number; maxTeachers: number; maxStudents: number; dailyAiRunsLimit: number; summary: string }
> = {
  plan_management: {
    name: 'Plan 1 — University Management ($99/mo)',
    amount: 99,
    maxTeachers: 25,
    maxStudents: 500,
    dailyAiRunsLimit: 0,
    summary: 'Monthly Institutional Management License (up to 25 teachers, 500 students)',
  },
  plan_study_hub: {
    name: 'Plan 2 — Management + Student Study Hub ($199/sem)',
    amount: 199,
    maxTeachers: 75,
    maxStudents: 2000,
    dailyAiRunsLimit: 1200,
    summary: 'Semester Institutional & Student AI Study Hub License (up to 75 teachers, 2,000 students, 1,200 AI runs/day)',
  },
  plan_all_inclusive: {
    name: 'Plan 3 — All-Inclusive Suite ($499/yr)',
    amount: 499,
    maxTeachers: 250,
    maxStudents: 5000,
    dailyAiRunsLimit: 2500,
    summary: 'Annual All-Inclusive Institutional & Teacher AI Exam Suite License (up to 250 teachers, 5,000 students, 2,500 AI runs/day)',
  },
  plan_custom: {
    name: 'Plan 4 — Custom Enterprise',
    amount: 999,
    maxTeachers: 500,
    maxStudents: 15000,
    dailyAiRunsLimit: 10000,
    summary: 'Custom Enterprise Institutional License with tailored faculty/student seats & daily AI run allowance',
  },
};

const ZERO_DECIMAL_CURRENCIES = new Set([
  'BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF',
]);

function toStripeUnitAmount(amountMajor: number, currency: string): number {
  return ZERO_DECIMAL_CURRENCIES.has(currency.toUpperCase())
    ? Math.round(amountMajor)
    : Math.round(amountMajor * 100);
}

function getStripeClient(): Stripe | null {
  const secretKey = process.env.STRIPE_SECRET_KEY?.trim();
  if (!secretKey) return null;
  return new Stripe(secretKey);
}

function getStripeModeLabel(): 'live' | 'test' | 'unconfigured' {
  const secretKey = process.env.STRIPE_SECRET_KEY?.trim();
  if (!secretKey) return 'unconfigured';
  if (secretKey.startsWith('sk_live_')) return 'live';
  return 'test';
}

const billingLedgerStore = new Map<string, ServerBillingRecord>();
const processedIdempotencyKeys = new Map<string, ServerBillingRecord>();
const stripeSessionToInvoice = new Map<string, string>();

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    const isProd = process.env.NODE_ENV === 'production';
    const scriptSrc = isProd ? "script-src 'self'" : "script-src 'self' 'unsafe-inline' 'unsafe-eval'";
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'self'; ${scriptSrc}; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self' https://checkout.stripe.com https://*.supabase.co https://accounts.google.com; connect-src 'self' https://*.supabase.co wss://*.supabase.co https://accounts.google.com https://api.stripe.com; frame-src 'self' https://*.supabase.co https://accounts.google.com https://checkout.stripe.com https://js.stripe.com;`
    );
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    if (req.path.startsWith('/api')) {
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    }
    if (req.path.startsWith('/api/auth') || req.path.startsWith('/api/admin')) {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');
    }
    next();
  });

  // Stripe Webhook MUST be registered before express.json() so signature verification receives the raw Buffer body
  app.post('/api/billing/stripe/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
    const stripe = getStripeClient();
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
    const sig = req.headers['stripe-signature'];

    if (!stripe || !webhookSecret) {
      return res.status(503).json({
        error: 'STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET must be configured on the server to process Stripe webhooks.',
      });
    }
    if (typeof sig !== 'string' || !sig.trim()) {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'WEBHOOK_SIGNATURE_MISSING',
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: 'Stripe webhook request missing Stripe-Signature header.',
      });
      return res.status(400).json({ error: 'Missing Stripe-Signature header.' });
    }

    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Invalid Stripe webhook signature';
      logSecurityEvent({
        severity: 'critical',
        eventType: 'WEBHOOK_SIGNATURE_INVALID',
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: `Stripe webhook signature verification failed: ${message}`,
      });
      return res.status(400).json({ error: `Webhook verification failed: ${message}` });
    }

    if (processedWebhookIds.has(event.id)) {
      return res.json({ received: true, duplicate: true, eventId: event.id });
    }
    if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully) {
      const claimStatus = await recordUsedHashInDb('stripe_webhook_event', event.id);
      if (claimStatus === 'duplicate') {
        processedWebhookIds.add(event.id);
        return res.json({ received: true, duplicate: true, eventId: event.id });
      }
    }
    processedWebhookIds.add(event.id);
    savePersistedAuthState();

    let workspaceBillingUpdated = false;
    let authStateUpdated = true;

    if (
      event.type === 'checkout.session.completed' ||
      event.type === 'checkout.session.async_payment_succeeded'
    ) {
      const session = event.data.object as Stripe.Checkout.Session;
      const uniId = session.metadata?.universityId?.trim() || '';
      const uniName = session.metadata?.universityName?.trim() || uniId;
      const planId = session.metadata?.planId as PlanTier | undefined;
      const metaInvoice = session.metadata?.invoiceNumber?.trim();
      const mappedInvoice = stripeSessionToInvoice.get(session.id);
      const invoiceNumber = metaInvoice || mappedInvoice || `INV-STR-${Date.now().toString(36).toUpperCase()}`;
      const isPaid = session.payment_status === 'paid' || event.type === 'checkout.session.async_payment_succeeded';

      if (uniId && planId && PLAN_CATALOG_SERVER[planId]) {
        const existing = billingLedgerStore.get(invoiceNumber);
        const currency = (session.currency || existing?.currency || 'USD').toUpperCase();
        const amountMajor =
          existing?.amount ??
          (typeof session.amount_total === 'number'
            ? ZERO_DECIMAL_CURRENCIES.has(currency)
              ? session.amount_total
              : Math.round(session.amount_total / 100)
            : PLAN_CATALOG_SERVER[planId].amount);

        const nextStatus: ServerBillingRecord['status'] = isPaid ? 'succeeded' : 'pending';
        const processedAt = new Date().toISOString();
        billingLedgerStore.set(invoiceNumber, {
          invoiceNumber,
          universityId: uniId,
          universityName: uniName,
          planId,
          amount: amountMajor,
          currency,
          status: nextStatus,
          paymentProvider: 'Stripe Checkout',
          webhookEventId: event.id,
          stripeSessionId: session.id,
          stripePaymentIntentId: typeof session.payment_intent === 'string' ? session.payment_intent : undefined,
          processedAt,
        });
        stripeSessionToInvoice.set(session.id, invoiceNumber);

        if (isPaid) {
          const prevPlan = resolveTenantEntitlement(uniId, tenantPlanStore, workspaceData.universities);
          tenantPlanStore.set(uniId, {
            planId,
            status: 'active',
            ...(planId === 'plan_custom' && prevPlan?.customLimits ? { customLimits: prevPlan.customLimits } : {}),
          });
          savePersistedAuthState();
          authStateUpdated = true;

          const targetUni = workspaceData.universities.find((u) => u.id === uniId);
          if (targetUni) {
            targetUni.subscriptionTier = planId;
            targetUni.subscriptionStatus = 'active';
          }
          const existingTx = workspaceData.billing.find(
            (tx) => tx.invoiceNumber === invoiceNumber || tx.stripeSessionId === session.id
          );
          const billingPatch = {
            id: existingTx?.id || `tx_str_${Date.now()}`,
            universityId: uniId,
            universityName: uniName || String(targetUni?.name || uniId),
            planId,
            amount: amountMajor,
            currency,
            status: 'succeeded',
            invoiceNumber,
            paymentProvider: 'Stripe Checkout',
            stripeSessionId: session.id,
            note: 'Verified via Stripe Webhook',
            createdAt: processedAt.slice(0, 10),
          };
          if (existingTx) {
            Object.assign(existingTx, billingPatch);
          } else {
            workspaceData.billing.unshift(billingPatch);
          }
          workspaceData.version += 1;
          workspaceData.updatedAt = processedAt;
          persistWorkspaceData();
          workspaceBillingUpdated = true;
        }
      }
    } else if (
      event.type === 'checkout.session.expired' ||
      event.type === 'checkout.session.async_payment_failed'
    ) {
      const session = event.data.object as Stripe.Checkout.Session;
      const invoiceNumber = session.metadata?.invoiceNumber || stripeSessionToInvoice.get(session.id);
      if (invoiceNumber) {
        const existing = billingLedgerStore.get(invoiceNumber);
        if (existing) {
          existing.status = event.type === 'checkout.session.expired' ? 'cancelled' : 'failed';
          existing.webhookEventId = event.id;
          existing.processedAt = new Date().toISOString();
          const existingTx = workspaceData.billing.find(
            (tx) => tx.invoiceNumber === invoiceNumber || tx.stripeSessionId === session.id
          );
          if (existingTx) {
            existingTx.status = existing.status;
            workspaceData.version += 1;
            workspaceData.updatedAt = new Date().toISOString();
            persistWorkspaceData();
            workspaceBillingUpdated = true;
          }
        }
      }
    } else if (event.type === 'charge.refunded') {
      const charge = event.data.object as Stripe.Charge;
      const paymentIntentId = typeof charge.payment_intent === 'string' ? charge.payment_intent : '';
      for (const rec of billingLedgerStore.values()) {
        if (paymentIntentId && rec.stripePaymentIntentId === paymentIntentId) {
          rec.status = 'refunded';
          rec.webhookEventId = event.id;
          rec.processedAt = new Date().toISOString();
          const currentPlan = resolveTenantEntitlement(rec.universityId, tenantPlanStore, workspaceData.universities);
          if (currentPlan) {
            tenantPlanStore.set(rec.universityId, { ...currentPlan, status: 'suspended' });
            savePersistedAuthState();
            authStateUpdated = true;
          }
          const targetUni = workspaceData.universities.find((u) => u.id === rec.universityId);
          if (targetUni) {
            targetUni.subscriptionStatus = 'suspended';
          }
          const existingTx = workspaceData.billing.find(
            (tx) => tx.invoiceNumber === rec.invoiceNumber || (rec.stripeSessionId && tx.stripeSessionId === rec.stripeSessionId)
          );
          if (existingTx) {
            existingTx.status = 'refunded';
          }
          workspaceData.version += 1;
          workspaceData.updatedAt = new Date().toISOString();
          persistWorkspaceData();
          workspaceBillingUpdated = true;
        }
      }
    }

    if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully && (authStateUpdated || workspaceBillingUpdated)) {
      await Promise.allSettled([
        ...(authStateUpdated ? [saveAuthSnapshotToDb(buildAuthSnapshotForDb())] : []),
        ...(workspaceBillingUpdated ? [saveWorkspaceToDb(workspaceData as unknown as Record<string, unknown>)] : []),
      ]);
    }

    return res.json({ received: true, duplicate: false, eventId: event.id });
  });

  // Allow up to 4MB JSON only on dedicated scan/parse routes (raw decoded bytes are strictly capped at 2MB for spreadsheets).
  app.use(['/api/spreadsheets/parse', '/api/uploads/security-scan'], express.json({ limit: '4mb' }));
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: false, limit: '256kb' }));

  // Global server-side XSS, NoSQL operator & prototype-pollution guard for JSON API requests
  app.use('/api', (req, res, next) => {
    if (req.path === '/billing/stripe/webhook') return next();
    if (req.body && typeof req.body === 'object') {
      const flaggedField = findXssPayloadPath(req.body);
      if (flaggedField) {
        const isInjectionKey =
          flaggedField.startsWith('$') ||
          flaggedField === '__proto__' ||
          flaggedField === 'constructor' ||
          flaggedField === 'prototype';
        logSecurityEvent({
          severity: isInjectionKey ? 'critical' : 'warning',
          eventType: isInjectionKey ? 'INJECTION_KEY_BLOCKED' : 'XSS_PAYLOAD_BLOCKED',
          ip: req.ip || 'local',
          path: req.originalUrl,
          outcome: 'blocked',
          detail: `Blocked unsafe payload field "${flaggedField}" in request body.`,
        });
        return res.status(400).json({
          ok: false,
          error: `Rejected unsafe input in "${flaggedField}": script or executable markup is not permitted.`,
        });
      }
    }
    if (req.query && typeof req.query === 'object') {
      const flaggedQuery = findXssPayloadPath(req.query);
      if (flaggedQuery) {
        logSecurityEvent({
          severity: 'warning',
          eventType: 'XSS_PAYLOAD_BLOCKED',
          ip: req.ip || 'local',
          path: req.originalUrl,
          outcome: 'blocked',
          detail: `Blocked unsafe query parameter "${flaggedQuery}".`,
        });
        return res.status(400).json({
          ok: false,
          error: `Rejected unsafe query parameter "${flaggedQuery}".`,
        });
      }
    }
    next();
  });

  const SESSION_COOKIE_NAME = 'autoquiz_session';

  // CSRF / Cross-Origin Forgery guard for cookie-authenticated mutating API requests
  const extractUrlHost = (raw: string | undefined): string | null => {
    if (!raw || typeof raw !== 'string') return null;
    try {
      return new URL(raw).host.toLowerCase();
    } catch {
      return null;
    }
  };
  const configuredAppHost = extractUrlHost(process.env.APP_URL);
  app.use('/api', (req, res, next) => {
    const method = req.method.toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return next();
    if (req.path === '/billing/stripe/webhook' || req.path === '/billing/webhook') return next();
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && /^Bearer\s+.+/i.test(authHeader)) return next();

    const originHost = extractUrlHost(req.headers.origin as string | undefined);
    const refererHost = extractUrlHost(req.headers.referer as string | undefined);
    const sourceHost = originHost || refererHost;
    const forwardedHost = String(req.headers['x-forwarded-host'] || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const reqHost = String(req.headers.host || '').trim().toLowerCase();
    const hasSessionCookie =
      typeof req.headers.cookie === 'string' && req.headers.cookie.includes(`${SESSION_COOKIE_NAME}=`);

    const isAllowedHost = (host: string | null) => {
      if (!host) return false;
      if (reqHost && host === reqHost) return true;
      if (configuredAppHost && host === configuredAppHost) return true;
      if (forwardedHost && configuredAppHost && forwardedHost === configuredAppHost && host === forwardedHost) {
        return true;
      }
      if (
        process.env.NODE_ENV !== 'production' &&
        (host.startsWith('localhost:') || host.startsWith('127.0.0.1:'))
      ) {
        return true;
      }
      return false;
    };

    if (sourceHost && !isAllowedHost(sourceHost)) {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'CSRF_ORIGIN_MISMATCH',
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: `Blocked cross-origin ${method} request from unexpected host.`,
      });
      return res.status(403).json({ ok: false, error: 'Cross-origin request rejected.' });
    }
    if (hasSessionCookie && !sourceHost) {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'CSRF_ORIGIN_MISSING',
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: `Blocked cookie-authenticated ${method} request missing Origin/Referer.`,
      });
      return res.status(403).json({ ok: false, error: 'Request origin verification failed.' });
    }
    return next();
  });

  const isSecureCookieRequest = (req: express.Request): boolean => {
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
    return Boolean(req.secure || forwardedProto.includes('https'));
  };

  const readSessionCookie = (req: express.Request): string | null => {
    const rawHeader = req.headers.cookie;
    if (typeof rawHeader !== 'string' || !rawHeader.trim()) return null;
    const prefix = `${SESSION_COOKIE_NAME}=`;
    for (const part of rawHeader.split(';')) {
      const trimmed = part.trim();
      if (trimmed.startsWith(prefix)) {
        const rawVal = trimmed.slice(prefix.length).trim();
        if (!rawVal) return null;
        try {
          return decodeURIComponent(rawVal);
        } catch {
          return rawVal;
        }
      }
    }
    return null;
  };

  const setSignedSessionCookie = (req: express.Request, res: express.Response, token: string) => {
    const isHttps = isSecureCookieRequest(req);
    res.cookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      path: '/',
      maxAge: 12 * 60 * 60 * 1000,
      sameSite: isHttps ? 'none' : 'lax',
      secure: isHttps,
    });
  };

  const clearSignedSessionCookie = (req: express.Request, res: express.Response) => {
    const isHttps = isSecureCookieRequest(req);
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      path: '/',
      sameSite: isHttps ? 'none' : 'lax',
      secure: isHttps,
    });
  };

  const extractBearerToken = (req: express.Request): string | null => {
    const header = req.headers.authorization;
    if (typeof header === 'string') {
      const match = header.match(/^Bearer\s+(.+)$/i);
      if (match && match[1].trim()) return match[1].trim();
    }
    return readSessionCookie(req);
  };

  const resolveVerifiedSession = async (
    req: express.Request
  ): Promise<{ state: 'none' } | { state: 'invalid' } | { state: 'ok'; session: ServerSessionClaims }> => {
    const token = extractBearerToken(req);
    if (!token) return { state: 'none' };

    const hmacClaims = verifyServerSessionToken(token);
    if (hmacClaims) {
      const cleanHmacEmail = hmacClaims.email.trim().toLowerCase();
      if (cleanHmacEmail === SUPER_ADMIN_EMAIL && hmacClaims.role === 'super_admin') {
        return { state: 'ok', session: hmacClaims };
      }
      if (!authAccountStore.has(cleanHmacEmail) && ensureWorkspaceAccountsHydrated()) {
        savePersistedAuthState();
      }
      const acct = authAccountStore.get(cleanHmacEmail);
      if (
        acct &&
        acct.status === 'active' &&
        acct.activationStatus === 'active' &&
        acct.role === hmacClaims.role &&
        acct.universityId === hmacClaims.universityId
      ) {
        return { state: 'ok', session: hmacClaims };
      }
      return { state: 'invalid' };
    }

    const fbClaims = await verifySupabaseAccessToken(token);
    if (fbClaims && fbClaims.emailVerified) {
      if (fbClaims.email === SUPER_ADMIN_EMAIL) {
        return {
          state: 'ok',
          session: {
            uid: fbClaims.uid,
            email: fbClaims.email,
            role: 'super_admin',
            universityId: 'platform',
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + 3600,
          },
        };
      }
      if (!authAccountStore.has(fbClaims.email) && ensureWorkspaceAccountsHydrated()) {
        savePersistedAuthState();
      }
      const acct = authAccountStore.get(fbClaims.email);
      if (acct && acct.status === 'active' && acct.activationStatus === 'active') {
        return {
          state: 'ok',
          session: {
            uid: acct.uid,
            email: acct.email,
            role: acct.role,
            universityId: acct.universityId,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + 3600,
          },
        };
      }
    }

    return { state: 'invalid' };
  };

  const resolveAuthoritativeUserAiLimit = (
    universityId: string,
    userUid: string,
    role: ServerSessionClaims['role'],
    clientLimit?: unknown
  ): number | null => {
    const cleanClientLimit =
      typeof clientLimit === 'number' && Number.isFinite(clientLimit) && clientLimit >= 0
        ? Math.round(clientLimit)
        : null;
    if (role === 'super_admin') {
      return cleanClientLimit;
    }
    const override = tenantUserAiLimitOverrides.get(`${universityId}:${userUid}`);
    if (override) {
      return cleanClientLimit !== null ? Math.min(override.limit, cleanClientLimit) : override.limit;
    }
    const roleDefaults = tenantRoleAiLimits.get(universityId);
    const defaultLimit =
      role === 'student'
        ? (roleDefaults?.studentDailyAiLimit ?? 20)
        : (roleDefaults?.facultyDailyAiLimit ?? 60);
    return cleanClientLimit !== null ? Math.min(defaultLimit, cleanClientLimit) : defaultLimit;
  };

  const requireVerifiedUser = async (
    req: express.Request,
    res: express.Response
  ): Promise<ServerSessionClaims | null> => {
    const resolved = await resolveVerifiedSession(req);
    if (resolved.state === 'none') {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'AUTH_REQUIRED_BLOCKED',
        actor: 'anonymous',
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: 'Blocked unauthenticated request to a protected endpoint.',
      });
      res.status(401).json({
        ok: false,
        error: '401 Unauthorized: Sign in with your institutional account to continue.',
      });
      return null;
    }
    if (resolved.state === 'invalid') {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'SESSION_TOKEN_INVALID',
        actor: 'unknown',
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: 'Rejected invalid or expired Bearer session token.',
      });
      res.status(401).json({
        ok: false,
        error: '401 Unauthorized: Session token is invalid or expired.',
      });
      return null;
    }
    return resolved.session;
  };

  const requireAdminAccess = async (
    req: express.Request,
    res: express.Response,
    allowedRoles: Array<ServerSessionClaims['role']>,
    targetUniversityId?: string
  ): Promise<ServerSessionClaims | null> => {
    const resolved = await resolveVerifiedSession(req);
    if (resolved.state === 'none') {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'ADMIN_ACCESS_UNAUTHENTICATED',
        actor: 'anonymous',
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: 'Blocked unauthenticated access attempt to a restricted administrative endpoint.',
      });
      res.status(401).json({
        ok: false,
        error: '401 Unauthorized: Sign in with an authorized administrator account to access this endpoint.',
      });
      return null;
    }
    if (resolved.state === 'invalid') {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'SESSION_TOKEN_INVALID',
        actor: 'unknown',
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: 'Rejected invalid or expired Bearer session token on restricted endpoint.',
      });
      res.status(401).json({
        ok: false,
        error: '401 Unauthorized: Session token is invalid or expired.',
      });
      return null;
    }
    const { session } = resolved;
    if (!allowedRoles.includes(session.role)) {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'ACCESS_DENIED_ROLE',
        actor: `${session.role}:${session.email}`,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: `Denied role "${session.role}" access to restricted endpoint requiring [${allowedRoles.join(', ')}].`,
      });
      res.status(403).json({
        ok: false,
        error: '403 Forbidden: Your account role is not authorized to access this administrative endpoint.',
      });
      return null;
    }
    if (
      targetUniversityId &&
      session.role !== 'super_admin' &&
      session.universityId !== targetUniversityId
    ) {
      logSecurityEvent({
        severity: 'critical',
        eventType: 'CROSS_TENANT_BLOCKED',
        actor: `${session.role}:${session.email}`,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: `Blocked cross-university access from tenant ${session.universityId} to ${targetUniversityId}.`,
      });
      res.status(403).json({
        ok: false,
        error: '403 Forbidden: You cannot access or modify records belonging to another university.',
      });
      return null;
    }
    return session;
  };

  // Public client Auth configuration (exposes ONLY public Supabase URL + anon/publishable key, never secrets)
  app.get('/api/config/auth', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getPublicAuthConfig());
  });

  // Health check
  app.get('/api/health', (_req, res) => {
    const authCfg = getPublicAuthConfig();
    res.json({
      ok: true,
      model: GEMINI_MODEL,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      dbMode: authCfg.dbMode,
      supabaseAuthConfigured: authCfg.authConfigured,
    });
  });

  // Public directory of active verified universities (non-PII only)
  app.get('/api/public/universities', (_req, res) => {
    const rawList = Array.isArray(workspaceData.universities) ? workspaceData.universities : [];
    const publicUniversities = rawList
      .filter((u) => u && u.status === 'active' && typeof u.id === 'string' && u.id.trim())
      .map((u) => ({
        id: u.id,
        name: u.name,
        code: u.code,
        officialEmail: '',
        website: u.website || '',
        location: u.location || '',
        logoText: u.logoText || u.code || 'AQ',
        status: u.status,
        subscriptionTier: u.subscriptionTier || 'plan_all_inclusive',
        subscriptionStatus: u.subscriptionStatus || 'active',
        startDate: u.startDate || '',
        endDate: u.endDate || '',
        activeAdminCount: 0,
        aiDailyQuota: 0,
        aiRequestsToday: 0,
        departmentCount: typeof u.departmentCount === 'number' ? u.departmentCount : 0,
        programCount: typeof u.programCount === 'number' ? u.programCount : 0,
        courseCount: typeof u.courseCount === 'number' ? u.courseCount : 0,
        teacherCount: typeof u.teacherCount === 'number' ? u.teacherCount : 0,
        studentCount: typeof u.studentCount === 'number' ? u.studentCount : 0,
        createdAt: u.createdAt || '',
      }));
    return res.json({
      ok: true,
      universities: publicUniversities,
    });
  });

  // Public Contact Inquiry endpoint
  app.post('/api/public/contact', async (req, res) => {
    if (!checkActionRateLimit(`contact-post:${req.ip || 'local'}`, 8, 15 * 60 * 1000)) {
      return res.status(429).json({ error: 'Too many contact submissions. Please try again in 15 minutes.' });
    }
    const { name, email, message } = req.body || {};
    if (!isCleanText(name, 2, 120)) {
      return res.status(400).json({ error: 'Full name must be between 2 and 120 characters.' });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'A valid institutional or personal email address is required.' });
    }
    if (!isCleanText(message, 5, 3000)) {
      return res.status(400).json({ error: 'Message must be between 5 and 3,000 characters.' });
    }
    const cleanName = stripCrLf(name).slice(0, 120);
    const cleanEmail = stripCrLf(email).toLowerCase();
    const cleanMessage = message.trim().slice(0, 3000);

    const record: PublicContactRecord = {
      id: `INQ-${Date.now().toString(36).toUpperCase()}`,
      name: cleanName,
      email: cleanEmail,
      message: cleanMessage,
      createdAt: new Date().toISOString(),
    };
    publicContactStore.unshift(record);
    if (publicContactStore.length > 200) {
      publicContactStore.length = 200;
    }

    const inboxEmail = process.env.CONTACT_INBOX_EMAIL?.trim() || 'autoquizproaigenerator2026@gmail.com';
    const emailDispatch = await dispatchSystemEmailPayload(
      inboxEmail,
      `[AutoQuiz Pro Contact ${record.id}] Inquiry from ${cleanName}`,
      [
        `Reference ID: ${record.id}`,
        `From: ${cleanName} <${cleanEmail}>`,
        `Submitted: ${record.createdAt}`,
        '',
        'Message:',
        cleanMessage,
      ].join('\n'),
      { replyTo: cleanEmail }
    );

    logSecurityEvent({
      severity: 'info',
      eventType: 'PUBLIC_CONTACT_INQUIRY',
      actor: cleanEmail,
      ip: req.ip || 'local',
      path: req.originalUrl,
      outcome: 'allowed',
      detail: `Recorded contact inquiry ${record.id} (dispatch status: ${emailDispatch.status}).`,
    });

    return res.status(201).json({
      ok: true,
      inquiry: {
        id: record.id,
        createdAt: record.createdAt,
        status: emailDispatch.status,
      },
      emailDispatch: {
        status: emailDispatch.status,
        detail: emailDispatch.detail,
      },
    });
  });

  // Public Intake endpoints for non-signed-in landing page visitors (admin-restricted for full queue)
  app.get('/api/public/intake', async (req, res) => {
    const emailFilter = typeof req.query.email === 'string' ? req.query.email.trim().toLowerCase() : '';
    if (emailFilter) {
      if (!checkActionRateLimit(`intake-lookup:${req.ip || 'local'}`, 20, 15 * 60 * 1000)) {
        return res.status(429).json({ error: 'Too many status lookup requests. Please wait before trying again.' });
      }
      if (!isValidEmail(emailFilter)) {
        return res.status(400).json({ error: 'Please provide a valid email address for status lookup.' });
      }
      const records = publicIntakeStore
        .filter((item) => item.email.toLowerCase() === emailFilter)
        .map((item) => ({
          id: item.id,
          kind: item.kind,
          status: item.status,
          createdAt: item.createdAt,
          ...(item.universityName ? { universityName: item.universityName } : {}),
        }));
      return res.json({ records });
    }

    const session = await requireAdminAccess(req, res, ['super_admin', 'university_admin']);
    if (!session) return;

    const scopedRecords =
      session.role === 'super_admin'
        ? publicIntakeStore.slice(0, 200)
        : publicIntakeStore
            .filter((item) => item.kind === 'applicant' && item.universityId === session.universityId)
            .slice(0, 200);
    return res.json({ records: scopedRecords });
  });

  app.post('/api/public/intake', async (req, res) => {
    if (!checkActionRateLimit(`intake-post:${req.ip || 'local'}`, 10, 15 * 60 * 1000)) {
      return res.status(429).json({ error: 'Too many submissions from this address. Please wait before trying again.' });
    }
    const body = req.body || {};
    if (body.kind !== 'applicant' && body.kind !== 'university') {
      return res.status(400).json({ error: 'Invalid intake type. Expected "applicant" or "university".' });
    }
    const kind = body.kind;
    if (!isValidEmail(body.email)) {
      return res.status(400).json({ error: 'A valid institutional or personal email address is required.' });
    }
    const email = body.email.trim();
    const normEmail = email.toLowerCase();

    if (kind === 'applicant') {
      if (body.roleRequested !== 'student' && body.roleRequested !== 'teacher') {
        return res.status(403).json({
          error: 'Public applicants may only apply as Student or Teacher. Privileged roles are restricted.',
        });
      }
      if (!isCleanText(body.fullName, 2, 120)) {
        return res.status(400).json({ error: 'Full name must be between 2 and 120 characters.' });
      }
      if (!isCleanText(body.universityId, 2, 80)) {
        return res.status(400).json({ error: 'A valid target university is required.' });
      }
      if (typeof body.departmentName === 'string' && body.departmentName.trim().length > 120) {
        return res.status(400).json({ error: 'Department name must not exceed 120 characters.' });
      }
      if (typeof body.academicCode === 'string' && body.academicCode.trim().length > 60) {
        return res.status(400).json({ error: 'Academic ID / code must not exceed 60 characters.' });
      }
      if (typeof body.statement === 'string' && body.statement.trim().length > 2000) {
        return res.status(400).json({ error: 'Statement must not exceed 2,000 characters.' });
      }
      const roleConflict = enforceSingleRoleOnServer(normEmail, body.roleRequested, false);
      if (!roleConflict.ok) {
        return res.status(roleConflict.status).json({ error: roleConflict.error });
      }
      const duplicatePending = publicIntakeStore.some(
        (r) => r.kind === 'applicant' && r.email.toLowerCase() === normEmail && r.status === 'pending'
      );
      if (duplicatePending) {
        return res.status(409).json({
          error: 'A pending application for this email address has already been submitted.',
        });
      }
      const record: PublicIntakeRecord = {
        id: `INT-${Date.now().toString(36).toUpperCase()}`,
        kind: 'applicant',
        fullName: body.fullName.trim(),
        email,
        roleRequested: body.roleRequested,
        universityId: body.universityId.trim(),
        departmentName: typeof body.departmentName === 'string' ? body.departmentName.trim() : '',
        academicCode: typeof body.academicCode === 'string' ? body.academicCode.trim() : '',
        statement: typeof body.statement === 'string' ? body.statement.trim() : '',
        status: 'pending',
        createdAt: new Date().toISOString(),
      };
      publicIntakeStore.unshift(record);
      const safeName = stripCrLf(record.fullName || 'Applicant').slice(0, 120);
      const safeRoleLabel = record.roleRequested === 'teacher' ? 'Faculty / Teacher' : 'Student';
      const inboxEmail = process.env.CONTACT_INBOX_EMAIL?.trim() || 'autoquizproaigenerator2026@gmail.com';
      const [confirmRes] = await Promise.allSettled([
        dispatchSystemEmailPayload(
          record.email,
          `AutoQuiz Pro Application Received (${record.id})`,
          [
            `Hello ${safeName},`,
            '',
            `We have received your ${safeRoleLabel} application on AutoQuiz Pro.`,
            `Reference ID: ${record.id}`,
            `Status: Pending Review`,
            '',
            'Once your university administrator reviews your application, you will receive an immediate email with your next steps.',
            '',
            'Regards,',
            'AutoQuiz Pro Team',
          ].join('\n')
        ),
        dispatchSystemEmailPayload(
          inboxEmail,
          `[AutoQuiz Pro Intake ${record.id}] New ${safeRoleLabel} Application`,
          [
            `Reference ID: ${record.id}`,
            `Applicant: ${safeName} <${stripCrLf(record.email)}>`,
            `Role Requested: ${safeRoleLabel}`,
            `University ID: ${stripCrLf(record.universityId || '')}`,
            `Submitted: ${record.createdAt}`,
          ].join('\n')
        ),
      ]);
      const emailDispatch =
        confirmRes.status === 'fulfilled'
          ? confirmRes.value
          : {
              ok: false,
              status: 'failed' as const,
              detail: 'Unable to dispatch confirmation email.',
              createdAt: new Date().toISOString(),
            };
      return res.status(201).json({ record, emailDispatch });
    }

    if (!isCleanText(body.universityName, 2, 160)) {
      return res.status(400).json({ error: 'University name must be between 2 and 160 characters.' });
    }
    if (!isCleanText(body.contactName, 2, 120)) {
      return res.status(400).json({ error: 'Contact person name must be between 2 and 120 characters.' });
    }
    if (!isValidHttpUrl(body.website, false)) {
      return res.status(400).json({ error: 'Website must be a valid http:// or https:// URL.' });
    }
    if (typeof body.location === 'string' && body.location.trim().length > 160) {
      return res.status(400).json({ error: 'Location must not exceed 160 characters.' });
    }
    if (typeof body.statement === 'string' && body.statement.trim().length > 2000) {
      return res.status(400).json({ error: 'Evidence summary must not exceed 2,000 characters.' });
    }
    const allowedPlans = ['plan_management', 'plan_study_hub', 'plan_all_inclusive', 'plan_custom'];
    const requestedPlan =
      typeof body.requestedPlan === 'string' ? body.requestedPlan : 'plan_study_hub';
    if (!allowedPlans.includes(requestedPlan)) {
      return res.status(400).json({ error: 'Invalid requested subscription plan.' });
    }
    const uniNameNorm = body.universityName.trim().toLowerCase();
    const duplicateUniApp = publicIntakeStore.some(
      (r) =>
        r.kind === 'university' &&
        (r.email.toLowerCase() === normEmail || (r.universityName || '').trim().toLowerCase() === uniNameNorm) &&
        r.status !== 'Rejected'
    );
    if (duplicateUniApp) {
      return res.status(409).json({
        error: 'An application for this institution or official email is already on file.',
      });
    }

    let charterPdfUrl = '';
    let charterPdfName = '';
    let charterPdfSize = 0;
    if (body.charterPdfUrl) {
      const rawPdf = typeof body.charterPdfUrl === 'string' ? body.charterPdfUrl.trim() : '';
      const isBase64Pdf = /^data:application\/pdf;base64,[A-Za-z0-9+/=\s]+$/i.test(rawPdf);
      const isSafeHttpPdf = isValidHttpUrl(rawPdf, true);
      if (!rawPdf || (!isBase64Pdf && !isSafeHttpPdf)) {
        return res.status(400).json({ error: 'Invalid Charter PDF format.' });
      }
      if (isBase64Pdf) {
        const b64Payload = rawPdf.slice(rawPdf.indexOf(',') + 1).replace(/\s+/g, '');
        if (b64Payload.length > 28 * 1024 * 1024) {
          return res.status(400).json({ error: 'Charter PDF file size exceeds 20MB maximum limit.' });
        }
        const pdfBytes = Buffer.from(b64Payload, 'base64');
        const scan = scanUploadedFileBuffer({
          fileName: typeof body.charterPdfName === 'string' && body.charterPdfName.trim() ? body.charterPdfName : 'charter.pdf',
          mimeType: 'application/pdf',
          bytes: pdfBytes,
          kind: 'pdf',
        });
        if (!scan.ok) {
          logSecurityEvent({
            severity: 'warning',
            eventType: 'UPLOAD_SECURITY_BLOCKED',
            actor: normEmail || 'public-intake',
            ip: req.ip || 'local',
            path: req.originalUrl,
            outcome: 'blocked',
            detail: scan.summary,
          });
          return res.status(400).json({ error: scan.summary, findings: scan.findings });
        }
      }
      charterPdfUrl = rawPdf;
    }
    if (body.charterPdfSize !== undefined) {
      const sz = Number(body.charterPdfSize);
      if (!Number.isFinite(sz) || sz < 0 || sz > 20 * 1024 * 1024) {
        return res.status(400).json({ error: 'Charter PDF file size exceeds 20MB maximum limit.' });
      }
      charterPdfSize = sz;
    }
    if (body.charterPdfName) {
      charterPdfName = stripCrLf(String(body.charterPdfName)).replace(/[\\/]+/g, '_').slice(0, 160);
    }

    const record: PublicIntakeRecord = {
      id: `APP-${Date.now().toString(36).toUpperCase()}`,
      kind: 'university',
      universityName: body.universityName.trim(),
      contactName: body.contactName.trim(),
      email,
      website: typeof body.website === 'string' ? body.website.trim() : '',
      location: typeof body.location === 'string' ? body.location.trim() : '',
      requestedPlan,
      statement: typeof body.statement === 'string' ? body.statement.trim() : '',
      status: 'Pending',
      createdAt: new Date().toISOString(),
      ...(charterPdfUrl ? { charterPdfUrl, charterPdfName, charterPdfSize } : {}),
    };
    publicIntakeStore.unshift(record);
    const safeContact = stripCrLf(record.contactName || 'Administrator').slice(0, 120);
    const safeUni = stripCrLf(record.universityName || 'Institution').slice(0, 160);
    const inboxEmail = process.env.CONTACT_INBOX_EMAIL?.trim() || 'autoquizproaigenerator2026@gmail.com';
    const [confirmRes] = await Promise.allSettled([
      dispatchSystemEmailPayload(
        record.email,
        `AutoQuiz Pro Institution Onboarding Received (${record.id})`,
        [
          `Hello ${safeContact},`,
          '',
          `We have received the onboarding application for ${safeUni} on AutoQuiz Pro.`,
          `Reference ID: ${record.id}`,
          `Requested Plan: ${stripCrLf(record.requestedPlan || '')}`,
          `Status: Pending Super Admin Verification`,
          '',
          'We will send an immediate email update once the platform team reviews your submission.',
          '',
          'Regards,',
          'AutoQuiz Pro Platform Administration',
        ].join('\n')
      ),
      dispatchSystemEmailPayload(
        inboxEmail,
        `[AutoQuiz Pro Onboarding ${record.id}] ${safeUni}`,
        [
          `Reference ID: ${record.id}`,
          `Institution: ${safeUni}`,
          `Contact: ${safeContact} <${stripCrLf(record.email)}>`,
          `Requested Plan: ${stripCrLf(record.requestedPlan || '')}`,
          `Submitted: ${record.createdAt}`,
        ].join('\n')
      ),
    ]);
    const emailDispatch =
      confirmRes.status === 'fulfilled'
        ? confirmRes.value
        : {
            ok: false,
            status: 'failed' as const,
            detail: 'Unable to dispatch confirmation email.',
            createdAt: new Date().toISOString(),
          };
    return res.status(201).json({ record, emailDispatch });
  });

  app.patch('/api/public/intake/:id', async (req, res) => {
    const session = await requireAdminAccess(req, res, ['super_admin', 'university_admin']);
    if (!session) return;
    if (!checkActionRateLimit(`intake-patch:${req.ip || 'local'}`, 30, 15 * 60 * 1000)) {
      return res.status(429).json({ error: 'Too many status updates. Please try again later.' });
    }
    const { id } = req.params;
    if (!/^[a-zA-Z0-9_-]{4,64}$/.test(id)) {
      return res.status(400).json({ error: 'Invalid application identifier.' });
    }
    const { status } = req.body || {};
    const target = publicIntakeStore.find((r) => r.id === id);
    if (!target) {
      return res.status(404).json({ error: 'Application record not found.' });
    }
    if (target.kind === 'university' && session.role !== 'super_admin') {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'ACCESS_DENIED_ROLE',
        actor: `${session.role}:${session.email}`,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: 'Blocked non-super-admin from updating university onboarding application status.',
      });
      return res.status(403).json({ error: '403 Forbidden: Only Super Admin can update institutional onboarding applications.' });
    }
    if (target.kind === 'applicant' && session.role !== 'super_admin' && target.universityId !== session.universityId) {
      logSecurityEvent({
        severity: 'critical',
        eventType: 'CROSS_TENANT_BLOCKED',
        actor: `${session.role}:${session.email}`,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: `Blocked cross-tenant applicant status update for university ${target.universityId || 'unknown'}.`,
      });
      return res.status(403).json({ error: '403 Forbidden: Cannot update applications belonging to another university.' });
    }
    const validStatuses = new Set([
      'pending',
      'approved',
      'rejected',
      'info_requested',
      'Pending',
      'Under Review',
      'Needs More Information',
      'Approved',
      'Rejected',
    ]);
    if (typeof status !== 'string' || !validStatuses.has(status.trim())) {
      return res.status(400).json({ error: 'Invalid intake status value.' });
    }
    target.status = status.trim();
    const shouldNotifyStatus = new Set([
      'rejected',
      'Rejected',
      'info_requested',
      'Needs More Information',
      'Under Review',
    ]).has(target.status);
    let emailDispatch: Awaited<ReturnType<typeof dispatchSystemEmailPayload>> | null = null;
    if (shouldNotifyStatus && isValidEmail(target.email)) {
      const recipientName = stripCrLf(target.contactName || target.fullName || 'Applicant').slice(0, 120);
      const subjectLabel =
        target.kind === 'university'
          ? stripCrLf(target.universityName || 'Institution').slice(0, 160)
          : target.roleRequested === 'teacher'
          ? 'Faculty Application'
          : 'Student Application';
      const statusText =
        target.status === 'rejected'
          ? 'Rejected'
          : target.status === 'info_requested'
          ? 'Needs More Information'
          : target.status;
      emailDispatch = await dispatchSystemEmailPayload(
        target.email,
        `AutoQuiz Pro Application Status Update — ${statusText}`,
        [
          `Hello ${recipientName},`,
          '',
          `Your AutoQuiz Pro application (${subjectLabel}, Ref: ${target.id}) has been updated to: ${statusText}.`,
          target.status === 'info_requested' || target.status === 'Needs More Information'
            ? 'Please review your application status page or reply to your institution administrator with the requested details.'
            : target.status === 'rejected' || target.status === 'Rejected'
            ? 'If you believe this decision was made in error, please contact your administrator or reach out via our Contact page.'
            : 'Our team is actively reviewing your submission and will send an update as soon as a decision is made.',
          '',
          'Regards,',
          'AutoQuiz Pro Team',
        ].join('\n')
      );
    }
    return res.json({ record: target, emailDispatch });
  });

  // Gemini AI: Generate Questions (MCQ, Short Answer, Coding) with Category Counts, Difficulty Percentages, Multi-Bloom Percentages & Strict Sequence
  app.post('/api/gemini/generate-questions', async (req, res) => {
    const start = Date.now();
    try {
      const session = await requireVerifiedUser(req, res);
      if (!session) return;
      if (!['super_admin', 'university_admin', 'teacher'].includes(session.role)) {
        logSecurityEvent({
          severity: 'warning',
          eventType: 'ACCESS_DENIED_ROLE',
          actor: `${session.role}:${session.email}`,
          ip: req.ip || 'local',
          path: req.originalUrl,
          outcome: 'blocked',
          detail: `Denied role "${session.role}" access to question generation.`,
        });
        return res.status(403).json({ error: '403 Forbidden: Only authorized faculty or administrators can generate assessment questions.' });
      }
      const {
        universityId,
        userUid,
        userDailyLimit,
        topic = 'General Course Topic',
        materialTitle = '',
        materialText = '',
        count = 10,
        questionType = 'mcq',
        selectedCategories,
        categoryCounts,
        difficulty = 'medium',
        difficultyPercentages,
        bloomLevel = 'Apply',
        bloomLevels,
        bloomPercentages,
        customInstructions = '',
        courseTitle = 'University Course',
        courseId,
        assignedCourseIds,
        usedTodayCount,
        dailyQuota,
        model: requestedModel,
      } = req.body || {};

      const cleanUniId = typeof universityId === 'string' ? universityId.trim() : '';
      if (session.role !== 'super_admin' && cleanUniId && session.universityId !== cleanUniId) {
        logSecurityEvent({
          severity: 'critical',
          eventType: 'CROSS_TENANT_BLOCKED',
          actor: `${session.role}:${session.email}`,
          ip: req.ip || 'local',
          path: req.originalUrl,
          outcome: 'blocked',
          detail: `Blocked cross-university AI question request from ${session.universityId} to ${cleanUniId}.`,
        });
        return res.status(403).json({ error: '403 Forbidden: Cross-university AI usage is denied.' });
      }
      const effectiveUid = session.uid || userUid;

      // Backend subscription entitlement enforcement
      const ent = checkTenantEntitlement(cleanUniId || session.universityId, 'teacher_ai');
      if (!ent.ok) {
        return res.status(ent.status).json({
          error: ent.error,
          latencyMs: Date.now() - start,
        });
      }

      // Backend validation: course membership, per-user limit & daily quota before calling Gemini
      if (Array.isArray(assignedCourseIds) && courseId && !assignedCourseIds.includes(courseId)) {
        return res.status(403).json({
          error: 'Access denied: you are not assigned as an instructor for this course.',
          latencyMs: Date.now() - start,
        });
      }
      if (
        typeof usedTodayCount === 'number' &&
        typeof dailyQuota === 'number' &&
        usedTodayCount >= dailyQuota
      ) {
        return res.status(429).json({
          error: `Daily AI quota reached (${dailyQuota}/${dailyQuota}) for this course. Failed requests do not consume quota.`,
          latencyMs: Date.now() - start,
        });
      }
      const effectiveUserDailyLimit = resolveAuthoritativeUserAiLimit(
        cleanUniId || session.universityId,
        effectiveUid,
        session.role,
        userDailyLimit
      );
      if (
        effectiveUserDailyLimit !== null &&
        getUserDailyAiUsage(effectiveUid) >= effectiveUserDailyLimit
      ) {
        return res.status(429).json({
          error: `Personal daily AI credit limit (${effectiveUserDailyLimit}/${effectiveUserDailyLimit}) reached on server.`,
          latencyMs: Date.now() - start,
        });
      }

      if (!isCleanText(topic, 2, 200)) {
        return res.status(400).json({
          error: 'Assessment topic must be between 2 and 200 characters.',
          latencyMs: Date.now() - start,
        });
      }
      if (typeof customInstructions === 'string' && customInstructions.length > 2000) {
        return res.status(400).json({
          error: 'Custom instructions must not exceed 2,000 characters.',
          latencyMs: Date.now() - start,
        });
      }

      const rawCountNum = Number(count);
      if (!Number.isFinite(rawCountNum) || !Number.isInteger(rawCountNum) || rawCountNum < 1 || rawCountNum > 60) {
        return res.status(400).json({
          error: 'Question count must be an integer between 1 and 60.',
          latencyMs: Date.now() - start,
        });
      }

      const allowedModels = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'];
      const targetModel =
        typeof requestedModel === 'string' && allowedModels.includes(requestedModel) ? requestedModel : GEMINI_MODEL;

      const CATEGORY_ORDER: Array<'mcq' | 'short_answer' | 'coding'> = ['mcq', 'short_answer', 'coding'];
      const BLOOM_ORDER = ['Remember', 'Understand', 'Apply', 'Analyze', 'Evaluate', 'Create'] as const;
      type ValidCategory = (typeof CATEGORY_ORDER)[number];
      type ValidBloom = (typeof BLOOM_ORDER)[number];

      const safeTotalInput = rawCountNum;

      if (selectedCategories !== undefined) {
        if (!Array.isArray(selectedCategories) || selectedCategories.length === 0) {
          return res.status(400).json({
            error: 'At least one valid question category (mcq, short_answer, coding) must be selected.',
            latencyMs: Date.now() - start,
          });
        }
        const invalidCat = selectedCategories.find((c) => !CATEGORY_ORDER.includes(c as ValidCategory));
        if (invalidCat !== undefined) {
          return res.status(400).json({
            error: `Invalid question category: "${String(invalidCat)}".`,
            latencyMs: Date.now() - start,
          });
        }
      }

      // Determine ordered selected categories
      const rawSelectedCats: ValidCategory[] = Array.isArray(selectedCategories)
        ? CATEGORY_ORDER.filter((c) => selectedCategories.includes(c))
        : [];
      const fallbackCat: ValidCategory = CATEGORY_ORDER.includes(questionType) ? questionType : 'mcq';
      const activeCategories: ValidCategory[] = rawSelectedCats.length > 0 ? rawSelectedCats : [fallbackCat];

      // Compute exact counts per selected category (capped at 60 total)
      const resolvedCatCounts: Record<ValidCategory, number> = {
        mcq: 0,
        short_answer: 0,
        coding: 0,
      };
      if (categoryCounts && typeof categoryCounts === 'object') {
        let running = 0;
        for (const cat of activeCategories) {
          const rawVal = Number((categoryCounts as Record<string, unknown>)[cat]);
          if (!Number.isFinite(rawVal) || rawVal < 0 || rawVal > 60) {
            return res.status(400).json({
              error: `Category count for "${cat}" must be between 0 and 60.`,
              latencyMs: Date.now() - start,
            });
          }
          const val = Math.floor(rawVal);
          if (activeCategories.length > 1 && val < 1) {
            return res.status(400).json({
              error: `Each selected category must have at least 1 question when generating multiple categories.`,
              latencyMs: Date.now() - start,
            });
          }
          resolvedCatCounts[cat] = val;
          running += val;
        }
        if (running < 1 || running > 60) {
          return res.status(400).json({
            error: `Combined category question counts (${running}) must be between 1 and 60.`,
            latencyMs: Date.now() - start,
          });
        }
      }
      const sumCatCounts = activeCategories.reduce((acc, c) => acc + resolvedCatCounts[c], 0);
      if (sumCatCounts === 0) {
        if (activeCategories.length === 1) {
          resolvedCatCounts[activeCategories[0]] = safeTotalInput;
        } else {
          const base = Math.floor(safeTotalInput / activeCategories.length);
          let rem = safeTotalInput % activeCategories.length;
          for (const cat of activeCategories) {
            resolvedCatCounts[cat] = base + (rem > 0 ? 1 : 0);
            if (rem > 0) rem -= 1;
          }
        }
      }
      const safeCount = Math.min(
        60,
        Math.max(
          1,
          activeCategories.reduce((acc, c) => acc + resolvedCatCounts[c], 0)
        )
      );

      // Difficulty percentages -> validate 100% total on server
      if (difficultyPercentages !== undefined) {
        if (!difficultyPercentages || typeof difficultyPercentages !== 'object') {
          return res.status(400).json({
            error: 'difficultyPercentages must be an object with easy, medium, and hard values.',
            latencyMs: Date.now() - start,
          });
        }
        const dp = difficultyPercentages as Record<string, unknown>;
        const e = Number(dp.easy);
        const m = Number(dp.medium);
        const h = Number(dp.hard);
        if (
          !Number.isFinite(e) || !Number.isFinite(m) || !Number.isFinite(h) ||
          e < 0 || e > 100 || m < 0 || m > 100 || h < 0 || h > 100
        ) {
          return res.status(400).json({
            error: 'Difficulty percentages must each be between 0% and 100%.',
            latencyMs: Date.now() - start,
          });
        }
        if (Math.round(e + m + h) !== 100) {
          return res.status(400).json({
            error: `Difficulty percentages (Easy + Medium + Hard = ${Math.round(e + m + h)}%) must total exactly 100%.`,
            latencyMs: Date.now() - start,
          });
        }
      }

      const rawDiffPct = difficultyPercentages && typeof difficultyPercentages === 'object'
        ? {
            easy: Math.max(0, Number((difficultyPercentages as Record<string, unknown>).easy) || 0),
            medium: Math.max(0, Number((difficultyPercentages as Record<string, unknown>).medium) || 0),
            hard: Math.max(0, Number((difficultyPercentages as Record<string, unknown>).hard) || 0),
          }
        : {
            easy: difficulty === 'easy' ? 100 : 0,
            medium: difficulty === 'medium' ? 100 : 0,
            hard: difficulty === 'hard' ? 100 : 0,
          };
      const diffPctSum = rawDiffPct.easy + rawDiffPct.medium + rawDiffPct.hard || 100;
      const normDiffPct = {
        easy: Math.round((rawDiffPct.easy / diffPctSum) * 100),
        medium: Math.round((rawDiffPct.medium / diffPctSum) * 100),
        hard: 0,
      };
      normDiffPct.hard = Math.max(0, 100 - normDiffPct.easy - normDiffPct.medium);

      const allocateCounts = (total: number, weights: Array<{ key: string; pct: number }>): Record<string, number> => {
        const result: Record<string, number> = {};
        const totalPct = weights.reduce((s, w) => s + Math.max(0, w.pct), 0);
        if (totalPct <= 0 || weights.length === 0) {
          if (weights[0]) result[weights[0].key] = total;
          return result;
        }
        const exacts = weights.map((w) => {
          const exact = (total * Math.max(0, w.pct)) / totalPct;
          const floor = Math.floor(exact);
          result[w.key] = floor;
          return { key: w.key, rem: exact - floor };
        });
        let left = total - Object.values(result).reduce((s, v) => s + v, 0);
        exacts.sort((a, b) => b.rem - a.rem);
        for (let i = 0; i < exacts.length && left > 0; i++) {
          result[exacts[i].key] = (result[exacts[i].key] || 0) + 1;
          left -= 1;
        }
        return result;
      };

      const diffCounts = allocateCounts(safeCount, [
        { key: 'easy', pct: normDiffPct.easy },
        { key: 'medium', pct: normDiffPct.medium },
        { key: 'hard', pct: normDiffPct.hard },
      ]);

      // Bloom's Taxonomy levels (1 or more) + validate 100% total on server
      if (bloomLevels !== undefined) {
        if (!Array.isArray(bloomLevels) || bloomLevels.length === 0) {
          return res.status(400).json({
            error: "At least one Bloom's taxonomy level must be selected.",
            latencyMs: Date.now() - start,
          });
        }
        const invalidBloom = bloomLevels.find((b) => !BLOOM_ORDER.includes(b as ValidBloom));
        if (invalidBloom !== undefined) {
          return res.status(400).json({
            error: `Invalid Bloom's level: "${String(invalidBloom)}".`,
            latencyMs: Date.now() - start,
          });
        }
      }

      const selectedBlooms: ValidBloom[] = Array.isArray(bloomLevels)
        ? BLOOM_ORDER.filter((b) => bloomLevels.includes(b))
        : [];
      const fallbackBloom: ValidBloom = BLOOM_ORDER.includes(bloomLevel) ? bloomLevel : 'Apply';
      const activeBlooms: ValidBloom[] = selectedBlooms.length > 0 ? selectedBlooms : [fallbackBloom];

      if (bloomPercentages !== undefined) {
        if (!bloomPercentages || typeof bloomPercentages !== 'object') {
          return res.status(400).json({
            error: 'bloomPercentages must be an object mapping selected Bloom levels to percentages.',
            latencyMs: Date.now() - start,
          });
        }
        let bSum = 0;
        for (const b of activeBlooms) {
          const val = Number((bloomPercentages as Record<string, unknown>)[b]);
          if (!Number.isFinite(val) || val < 0 || val > 100) {
            return res.status(400).json({
              error: `Bloom percentage for "${b}" must be between 0% and 100%.`,
              latencyMs: Date.now() - start,
            });
          }
          bSum += val;
        }
        if (Math.round(bSum) !== 100) {
          return res.status(400).json({
            error: `Selected Bloom's Taxonomy percentages (${Math.round(bSum)}%) must total exactly 100%.`,
            latencyMs: Date.now() - start,
          });
        }
      }

      const bloomWeights = activeBlooms.map((b) => ({
        key: b,
        pct:
          bloomPercentages && typeof bloomPercentages === 'object'
            ? Math.max(0, Number((bloomPercentages as Record<string, unknown>)[b]) || 0)
            : 100 / activeBlooms.length,
      }));
      const bloomPctSum = bloomWeights.reduce((s, w) => s + w.pct, 0);
      if (bloomPctSum <= 0) {
        bloomWeights.forEach((w) => {
          w.pct = 100 / activeBlooms.length;
        });
      }
      const bloomCounts = allocateCounts(safeCount, bloomWeights);

      const categoryPlanLines = activeCategories
        .filter((cat) => resolvedCatCounts[cat] > 0)
        .map((cat, idx) => {
          const label = cat === 'mcq' ? 'MCQ (mcq)' : cat === 'short_answer' ? 'Short Answer (short_answer)' : 'Coding (coding)';
          return `${idx + 1}. Generate exactly ${resolvedCatCounts[cat]} ${label} question(s)`;
        })
        .join('\n');

      const bloomPlanText = activeBlooms
        .map((b) => `${b}: ~${bloomCounts[b] || 0} question(s) (${Math.round(((bloomWeights.find((w) => w.key === b)?.pct || 0) / (bloomWeights.reduce((s, w) => s + w.pct, 0) || 1)) * 100)}%)`)
        .join(', ');

      const rawMaterialStr = typeof materialText === 'string' ? materialText.trim() : '';
      const isBinaryMaterial =
        rawMaterialStr.startsWith('%PDF-') ||
        rawMaterialStr.startsWith('PK\u0003\u0004') ||
        (() => {
          const sample = rawMaterialStr.slice(0, 2000);
          if (!sample) return false;
          let bad = 0;
          for (let i = 0; i < sample.length; i += 1) {
            const c = sample.charCodeAt(i);
            if (c === 0xfffd || (c < 32 && c !== 9 && c !== 10 && c !== 13)) bad += 1;
          }
          return bad / sample.length > 0.03;
        })();
      const isPlaceholderMaterial =
        !rawMaterialStr ||
        rawMaterialStr.length < 30 ||
        isBinaryMaterial ||
        /^\[Indexed\s+\w+\s+Document:\s/i.test(rawMaterialStr) ||
        /^\[Attached\s+\w+\s+Assessment Reference:\s/i.test(rawMaterialStr) ||
        /^\[Grounded Google Docs Lecture Notes:\s/i.test(rawMaterialStr) ||
        /^\[Google Slides Presentation Deck:\s/i.test(rawMaterialStr) ||
        /^\[Google Drive Technical Reference:\s/i.test(rawMaterialStr) ||
        /^\[Google Drive Resource:\s/i.test(rawMaterialStr) ||
        /^Uploaded file reference:\s/i.test(rawMaterialStr) ||
        /^Uploaded file:\s/i.test(rawMaterialStr) ||
        /^Exam attachment:\s/i.test(rawMaterialStr) ||
        /^Material:\s/i.test(rawMaterialStr) ||
        (rawMaterialStr.includes('File contents indexed and available for Gemini AI question generation') &&
          rawMaterialStr.length < 700);

      const groundedMaterialText = isPlaceholderMaterial ? '' : rawMaterialStr.slice(0, 30000);
      const safeMaterialLabel =
        typeof materialTitle === 'string' && materialTitle.trim() ? materialTitle.trim().slice(0, 160) : 'Uploaded Lecture Material';

      const sourceMaterialBlock = groundedMaterialText
        ? `STRICT SOURCE LECTURE MATERIAL (${safeMaterialLabel}) — READ CAREFULLY:
<<<LECTURE_MATERIAL_START>>>
${groundedMaterialText}
<<<LECTURE_MATERIAL_END>>>

CRITICAL GROUNDING RULES (HIGHEST PRIORITY):
- Derive EVERY question, correct answer, distractor, and explanation DIRECTLY from specific facts, definitions, formulas, mechanisms, steps, tables, examples, comparisons, or code contained inside <<<LECTURE_MATERIAL_START>>> ... <<<LECTURE_MATERIAL_END>>>.
- Do NOT write generic textbook questions based solely on the course name ("${courseTitle}") or topic title ("${topic}").
- Spread the questions across DIFFERENT sections/pages/slides of the lecture material so the assessment covers its actual content thoroughly.
- In each question's "explanation", cite the exact concept, term, section, page, or slide from the lecture material that supports the answer.
- Only fall back to closely related course concepts if the provided excerpt truly contains fewer distinct facts than the requested count (${safeCount}).`
        : 'Generate academically rigorous university-level questions focused on the specified course and topic.';

      const promptText = `You are a university faculty assessment author for the course "${courseTitle}".
Generate EXACTLY ${safeCount} total assessment questions on the topic: "${topic}".

STRICT CATEGORY SEQUENCE & COUNTS (MUST FOLLOW THIS EXACT ORDER):
${categoryPlanLines}
IMPORTANT: Place all 'mcq' questions FIRST, followed by all 'short_answer' questions SECOND, and all 'coding' questions LAST. Return exactly ${safeCount} items total.

DIFFICULTY DISTRIBUTION TARGETS (${normDiffPct.easy}% Easy / ${normDiffPct.medium}% Medium / ${normDiffPct.hard}% Hard):
- easy: ${diffCounts.easy || 0} question(s)
- medium: ${diffCounts.medium || 0} question(s)
- hard: ${diffCounts.hard || 0} question(s)

BLOOM'S TAXONOMY LEVELS (USE ONLY THESE SELECTED LEVELS):
${bloomPlanText}

${typeof customInstructions === 'string' && customInstructions.trim() ? `CUSTOM FACULTY INSTRUCTIONS:\n${customInstructions.trim().slice(0, 1500)}\n` : ''}
${sourceMaterialBlock}

Rules:
- Each item's "type" field MUST be strictly one of: ${activeCategories.map((c) => `'${c}'`).join(', ')}.
- Each item's "difficulty" field MUST be strictly one of: 'easy', 'medium', 'hard'.
- Each item's "bloomLevel" field MUST be strictly one of: ${activeBlooms.map((b) => `'${b}'`).join(', ')}.
- For 'mcq', provide exactly 4 concise answer options and ensure correctAnswer matches one of the options verbatim.
- For 'short_answer', options must be an empty array [] and correctAnswer must be a clear model answer.
- For 'coding', include a clear coding prompt/problem statement, empty options [], and correctAnswer containing the reference solution or key logic.
- Always include an educational explanation referencing the core concept and the assigned Bloom level.`;

      const { text: rawOutput, model: usedModel } = await runGeminiInteractionWithFallback({
        preferredModel: targetModel,
        input: promptText,
        systemInstruction: groundedMaterialText
          ? 'You are a university faculty assessment author. Base every question, answer, and explanation strictly on the provided lecture material text rather than generic knowledge from the course title. Always return a valid JSON array matching the requested schema with exact question counts and strict ordering.'
          : 'You are a university faculty assessment author. Always return a valid JSON array matching the requested schema with exact question counts and strict ordering.',
        maxOutputTokens: 32768,
        primaryTimeoutMs: safeCount > 20 ? 18000 : 12000,
        fallbackTimeoutMs: safeCount > 20 ? 55000 : 35000,
        responseSchema: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              type: { type: 'string', description: 'mcq, short_answer, or coding' },
              prompt: { type: 'string' },
              options: {
                type: 'array',
                items: { type: 'string' },
              },
              correctAnswer: { type: 'string' },
              explanation: { type: 'string' },
              difficulty: { type: 'string' },
              bloomLevel: { type: 'string' },
            },
            required: ['type', 'prompt', 'options', 'correctAnswer', 'explanation', 'difficulty', 'bloomLevel'],
          },
        },
      });

      const raw = stripJsonCodeFences(rawOutput || '[]');
      let parsedQuestions: unknown;
      try {
        parsedQuestions = JSON.parse(raw);
      } catch {
        return res.status(502).json({
          error: 'Model returned invalid JSON structure. Quota was not consumed.',
          latencyMs: Date.now() - start,
        });
      }
      if (!Array.isArray(parsedQuestions) || parsedQuestions.length === 0) {
        return res.status(502).json({
          error: 'Model returned empty question output. Quota was not consumed.',
          latencyMs: Date.now() - start,
        });
      }

      const categoryRank: Record<ValidCategory, number> = { mcq: 0, short_answer: 1, coding: 2 };
      const normalizedQuestions = parsedQuestions
        .map((q: Record<string, unknown>) => {
          const rawType = String(q.type || '').toLowerCase().trim();
          let normType: ValidCategory = activeCategories[0];
          if (rawType === 'mcq' && activeCategories.includes('mcq')) normType = 'mcq';
          else if ((rawType === 'short_answer' || rawType === 'short answer' || rawType === 'sq') && activeCategories.includes('short_answer')) normType = 'short_answer';
          else if (rawType === 'coding' && activeCategories.includes('coding')) normType = 'coding';

          const rawDiff = String(q.difficulty || '').toLowerCase().trim();
          const normDiff = rawDiff === 'easy' || rawDiff === 'medium' || rawDiff === 'hard' ? rawDiff : 'medium';

          const rawBloom = String(q.bloomLevel || '').trim();
          const matchedBloom = activeBlooms.find((b) => b.toLowerCase() === rawBloom.toLowerCase()) || activeBlooms[0];

          const options = normType === 'mcq' && Array.isArray(q.options) ? q.options.map(String) : [];

          return {
            type: normType,
            prompt: String(q.prompt || ''),
            options,
            correctAnswer: String(q.correctAnswer || ''),
            explanation: String(q.explanation || ''),
            difficulty: normDiff,
            bloomLevel: matchedBloom,
          };
        })
        .sort((a, b) => categoryRank[a.type] - categoryRank[b.type]);

      recordTenantAiUsage(cleanUniId || session.universityId);
      recordUserAiUsage(effectiveUid);
      res.json({
        questions: normalizedQuestions,
        model: usedModel,
        latencyMs: Date.now() - start,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to generate questions';
      console.error('Gemini generate-questions error:', message);
      res.status(500).json({ error: message, latencyMs: Date.now() - start });
    }
  });

  const extractUsableStudyText = (rawInput: unknown): string => {
    const rawStr = typeof rawInput === 'string' ? rawInput.trim() : '';
    if (!rawStr) return '';
    const isBinary =
      rawStr.startsWith('%PDF-') ||
      rawStr.startsWith('PK\u0003\u0004') ||
      (() => {
        const sample = rawStr.slice(0, 2000);
        let bad = 0;
        for (let i = 0; i < sample.length; i += 1) {
          const c = sample.charCodeAt(i);
          if (c === 0xfffd || (c < 32 && c !== 9 && c !== 10 && c !== 13)) bad += 1;
        }
        return sample.length > 0 && bad / sample.length > 0.03;
      })();
    if (isBinary) return '';
    const cleaned = rawStr
      .split(/\r?\n/)
      .filter((line) => {
        const t = line.trim();
        if (!t) return true;
        if (/^===\s.+\((?:PDF|DOCX|SLIDES|NOTES)\)\s===$/i.test(t)) return false;
        if (/^\[(Indexed|Attached|Grounded Google Docs|Google Slides|Google Drive)/i.test(t)) return false;
        if (/^(?:Document Title|Format|Source URL|File Size|Uploaded):\s/i.test(t)) return false;
        if (/^File contents indexed and available for Gemini AI/i.test(t)) return false;
        return true;
      })
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (!cleaned || cleaned.length < 30) return '';
    return cleaned;
  };

  // Gemini AI: Generate Grounded Study Notes / Summary for Student Study Hub
  app.post('/api/gemini/study-notes', async (req, res) => {
    const start = Date.now();
    try {
      const session = await requireVerifiedUser(req, res);
      if (!session) return;
      const {
        universityId,
        userUid,
        userDailyLimit,
        moduleTitle = 'Module',
        moduleDescription = '',
        learningObjectives = '',
        materialTopics = [],
        courseTitle = 'Course',
        materialsText = '',
        materialVisibility,
        simplerLanguage = false,
      } = req.body || {};
      const cleanUniId = typeof universityId === 'string' ? universityId.trim() : '';
      if (session.role !== 'super_admin' && cleanUniId && session.universityId !== cleanUniId) {
        logSecurityEvent({
          severity: 'critical',
          eventType: 'CROSS_TENANT_BLOCKED',
          actor: `${session.role}:${session.email}`,
          ip: req.ip || 'local',
          path: req.originalUrl,
          outcome: 'blocked',
          detail: `Blocked cross-university study-notes request from ${session.universityId} to ${cleanUniId}.`,
        });
        return res.status(403).json({ error: '403 Forbidden: Cross-university AI usage is denied.' });
      }
      const effectiveUid = session.uid || userUid;
      const ent = checkTenantEntitlement(cleanUniId || session.universityId, 'study_hub');
      if (!ent.ok) {
        return res.status(ent.status).json({ error: ent.error, latencyMs: Date.now() - start });
      }
      const effectiveUserDailyLimit = resolveAuthoritativeUserAiLimit(
        cleanUniId || session.universityId,
        effectiveUid,
        session.role,
        userDailyLimit
      );
      if (
        effectiveUserDailyLimit !== null &&
        getUserDailyAiUsage(effectiveUid) >= effectiveUserDailyLimit
      ) {
        return res.status(429).json({
          error: `Personal daily AI credit limit (${effectiveUserDailyLimit}/${effectiveUserDailyLimit}) reached on server.`,
          latencyMs: Date.now() - start,
        });
      }
      if (materialVisibility === 'private') {
        return res.status(403).json({ error: 'Private faculty materials are restricted and cannot be exposed to Student Study Hub.' });
      }

      const usableLectureText = extractUsableStudyText(materialsText);
      const cleanModuleTitle = typeof moduleTitle === 'string' ? moduleTitle.trim().slice(0, 180) : '';
      const cleanCourseTitle = typeof courseTitle === 'string' ? courseTitle.trim().slice(0, 180) : '';
      const cleanDesc = typeof moduleDescription === 'string' ? moduleDescription.trim().slice(0, 1500) : '';
      const cleanObjectives = typeof learningObjectives === 'string' ? learningObjectives.trim().slice(0, 1500) : '';
      const cleanTopics = Array.isArray(materialTopics)
        ? materialTopics
            .filter((t): t is string => typeof t === 'string' && t.trim().length > 1)
            .map((t) => t.trim().slice(0, 120))
            .slice(0, 8)
        : [];

      if (!usableLectureText && cleanModuleTitle.length < 2 && cleanDesc.length < 10) {
        return res.status(400).json({ error: 'Lecture material or module topic information is required to generate study notes.' });
      }

      const languageModeInstruction = simplerLanguage
        ? 'Use simple, plain-English explanations, intuitive analogies, and step-by-step clarity without losing technical accuracy.'
        : 'Produce concise, high-clarity academic study notes focused directly on the subject matter and main lecture points.';

      const syllabusContextBlock = [
        cleanCourseTitle ? `Course: ${cleanCourseTitle}` : '',
        cleanModuleTitle ? `Lecture Topic: ${cleanModuleTitle}` : '',
        cleanDesc ? `Topic Overview: ${cleanDesc}` : '',
        cleanObjectives ? `Learning Objectives: ${cleanObjectives}` : '',
        cleanTopics.length > 0 ? `Subtopics Covered: ${cleanTopics.join(', ')}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const promptInput = usableLectureText
        ? `${syllabusContextBlock}

Lecture Content:
<<<LECTURE_CONTENT_START>>>
${usableLectureText.slice(0, 16000)}
<<<LECTURE_CONTENT_END>>>

${languageModeInstruction}
STRICT OUTPUT RULES:
- Summarize the actual technical/academic MAIN POINTS, definitions, mechanisms, and worked examples from the Lecture Content above.
- NEVER mention filenames (e.g. .pptx, .pdf, .docx), file sizes (KB/MB), upload dates, file formats ("indexed slides document"), or repository metadata in your notes.
- Do NOT write meta-commentary about document formatting or sources. Focus 100% on teaching the lecture material.

Format cleanly with:
1. Executive Summary (2-3 sentences summarizing the core concepts)
2. Core Concepts & Key Points (concise bullets covering definitions, principles, and mechanisms)
3. Worked Example or Practical Application (step-by-step concrete illustration)
4. Quick Self-Check Questions (3 conceptual review prompts)`
        : `${syllabusContextBlock}

${languageModeInstruction}
STRICT OUTPUT RULES:
- Teach the core academic main points for the Lecture Topic above thoroughly and clearly as student study notes.
- NEVER mention file types, filenames, file sizes, upload dates, repository indexing, or state that source text/slides are missing. Write directly about the academic topic's concepts, mechanics, and examples.

Format cleanly with:
1. Executive Summary (2-3 sentences on the topic and why it matters)
2. Core Concepts & Key Points (concise bullets with accurate definitions, mechanisms, and principles)
3. Worked Example or Practical Application (step-by-step concrete technical/practical walkthrough)
4. Quick Self-Check Questions (3 conceptual review questions)`;

      const { text: summaryText, model: usedModel } = await runGeminiInteractionWithFallback({
        preferredModel: GEMINI_MODEL,
        input: promptInput,
        systemInstruction:
          'You are an expert university study-notes author. Synthesize clear, accurate main academic points, concepts, and worked examples for students. Never output administrative metadata such as filenames, file types, file sizes, upload dates, or disclaimers about source formatting.',
        primaryTimeoutMs: 12000,
        fallbackTimeoutMs: 30000,
      });

      recordTenantAiUsage(cleanUniId || session.universityId);
      recordUserAiUsage(effectiveUid);
      res.json({
        summary: summaryText,
        simplerLanguage: Boolean(simplerLanguage),
        model: usedModel,
        latencyMs: Date.now() - start,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to generate study notes';
      console.error('Gemini study-notes error:', message);
      res.status(500).json({ error: message, latencyMs: Date.now() - start });
    }
  });

  // Gemini AI: Generate Flashcards from Shared Materials
  app.post('/api/gemini/flashcards', async (req, res) => {
    const start = Date.now();
    try {
      const session = await requireVerifiedUser(req, res);
      if (!session) return;
      const { universityId, userUid, userDailyLimit, moduleTitle = 'Module', materialsText = '', count = 6, materialVisibility } = req.body || {};
      const cleanUniId = typeof universityId === 'string' ? universityId.trim() : '';
      if (session.role !== 'super_admin' && cleanUniId && session.universityId !== cleanUniId) {
        logSecurityEvent({
          severity: 'critical',
          eventType: 'CROSS_TENANT_BLOCKED',
          actor: `${session.role}:${session.email}`,
          ip: req.ip || 'local',
          path: req.originalUrl,
          outcome: 'blocked',
          detail: `Blocked cross-university flashcards request from ${session.universityId} to ${cleanUniId}.`,
        });
        return res.status(403).json({ error: '403 Forbidden: Cross-university AI usage is denied.' });
      }
      const effectiveUid = session.uid || userUid;
      const ent = checkTenantEntitlement(cleanUniId || session.universityId, 'study_hub');
      if (!ent.ok) {
        return res.status(ent.status).json({ error: ent.error, latencyMs: Date.now() - start });
      }
      const effectiveUserDailyLimit = resolveAuthoritativeUserAiLimit(
        cleanUniId || session.universityId,
        effectiveUid,
        session.role,
        userDailyLimit
      );
      if (
        effectiveUserDailyLimit !== null &&
        getUserDailyAiUsage(effectiveUid) >= effectiveUserDailyLimit
      ) {
        return res.status(429).json({
          error: `Personal daily AI credit limit (${effectiveUserDailyLimit}/${effectiveUserDailyLimit}) reached on server.`,
          latencyMs: Date.now() - start,
        });
      }
      if (materialVisibility === 'private') {
        return res.status(403).json({ error: 'Private faculty materials cannot be used for Student flashcards.' });
      }
      const usableFcText = extractUsableStudyText(materialsText);
      const cleanFcTitle = typeof moduleTitle === 'string' ? moduleTitle.trim().slice(0, 180) : 'Module';
      if (!usableFcText && cleanFcTitle.length < 2) {
        return res.status(400).json({ error: 'Shared lecture material text or module topic is required to build flashcards.' });
      }
      const rawFcCount = Number(count);
      if (!Number.isFinite(rawFcCount) || !Number.isInteger(rawFcCount) || rawFcCount < 2 || rawFcCount > 12) {
        return res.status(400).json({ error: 'Flashcard count must be an integer between 2 and 12.' });
      }
      const safeCount = rawFcCount;

      const fcInput = usableFcText
        ? `Create ${safeCount} active-recall academic study flashcards for topic "${cleanFcTitle}" based on the lecture content below. Never create flashcards about filenames, file sizes, upload dates, or file formats.\n\n${usableFcText.slice(0, 12000)}`
        : `Create ${safeCount} active-recall university study flashcards covering the core concepts, mechanisms, and key terms for the lecture topic "${cleanFcTitle}". Never mention file formats, file sizes, upload dates, or missing source files.`;

      const { text: fcRaw, model: usedModel } = await runGeminiInteractionWithFallback({
        preferredModel: GEMINI_MODEL,
        input: fcInput,
        primaryTimeoutMs: 12000,
        fallbackTimeoutMs: 30000,
        responseSchema: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              front: { type: 'string', description: 'Concise question or term' },
              back: { type: 'string', description: 'Clear grounded answer or definition' },
              hint: { type: 'string', description: 'Optional recall cue' },
            },
            required: ['front', 'back', 'hint'],
          },
        },
      });

      const flashcards = JSON.parse(stripJsonCodeFences(fcRaw || '[]'));
      recordTenantAiUsage(cleanUniId || session.universityId);
      recordUserAiUsage(effectiveUid);
      res.json({
        flashcards,
        model: usedModel,
        latencyMs: Date.now() - start,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to generate flashcards';
      console.error('Gemini flashcards error:', message);
      res.status(500).json({ error: message, latencyMs: Date.now() - start });
    }
  });

  // Gemini AI: Generate Grounded Student Self-Practice Questions from Attached Shared Module Materials (default 10)
  app.post('/api/gemini/student-practice-questions', async (req, res) => {
    const start = Date.now();
    try {
      const session = await requireVerifiedUser(req, res);
      if (!session) return;
      const {
        universityId,
        userUid,
        userDailyLimit,
        courseTitle = 'Course',
        moduleTitle = 'Module',
        materialsText = '',
        materialVisibility,
        count = 10,
        previousPrompts = [],
      } = req.body || {};

      const cleanUniId = typeof universityId === 'string' ? universityId.trim() : '';
      if (session.role !== 'super_admin' && cleanUniId && session.universityId !== cleanUniId) {
        logSecurityEvent({
          severity: 'critical',
          eventType: 'CROSS_TENANT_BLOCKED',
          actor: `${session.role}:${session.email}`,
          ip: req.ip || 'local',
          path: req.originalUrl,
          outcome: 'blocked',
          detail: `Blocked cross-university student practice generation request from ${session.universityId} to ${cleanUniId}.`,
        });
        return res.status(403).json({ error: '403 Forbidden: Cross-university AI usage is denied.' });
      }
      const effectiveUid = session.uid || userUid;
      const ent = checkTenantEntitlement(cleanUniId || session.universityId, 'study_hub');
      if (!ent.ok) {
        return res.status(ent.status).json({ error: ent.error, latencyMs: Date.now() - start });
      }
      const effectiveUserDailyLimit = resolveAuthoritativeUserAiLimit(
        cleanUniId || session.universityId,
        effectiveUid,
        session.role,
        userDailyLimit
      );
      if (
        effectiveUserDailyLimit !== null &&
        getUserDailyAiUsage(effectiveUid) >= effectiveUserDailyLimit
      ) {
        return res.status(429).json({
          error: `Personal daily AI credit limit (${effectiveUserDailyLimit}/${effectiveUserDailyLimit}) reached on server.`,
          latencyMs: Date.now() - start,
        });
      }
      if (materialVisibility === 'private') {
        return res.status(403).json({ error: 'Private faculty materials cannot be used for Student practice quizzes.' });
      }

      const rawMaterialStr = typeof materialsText === 'string' ? materialsText.trim() : '';
      const isBinaryMaterial =
        rawMaterialStr.startsWith('%PDF-') ||
        rawMaterialStr.startsWith('PK\u0003\u0004') ||
        (() => {
          const sample = rawMaterialStr.slice(0, 2000);
          if (!sample) return false;
          let bad = 0;
          for (let i = 0; i < sample.length; i += 1) {
            const c = sample.charCodeAt(i);
            if (c === 0xfffd || (c < 32 && c !== 9 && c !== 10 && c !== 13)) bad += 1;
          }
          return bad / sample.length > 0.03;
        })();
      const isPlaceholderMaterial =
        !rawMaterialStr ||
        rawMaterialStr.length < 40 ||
        isBinaryMaterial ||
        /^\[Indexed\s+\w+\s+Document:\s/i.test(rawMaterialStr) ||
        /^\[Attached\s+\w+\s+Assessment Reference:\s/i.test(rawMaterialStr) ||
        /^\[Grounded Google Docs Lecture Notes:\s/i.test(rawMaterialStr) ||
        /^\[Google Slides Presentation Deck:\s/i.test(rawMaterialStr) ||
        /^\[Google Drive Technical Reference:\s/i.test(rawMaterialStr) ||
        /^\[Google Drive Resource:\s/i.test(rawMaterialStr) ||
        /^Uploaded file reference:\s/i.test(rawMaterialStr) ||
        /^Uploaded file:\s/i.test(rawMaterialStr) ||
        /^Exam attachment:\s/i.test(rawMaterialStr) ||
        /^Material:\s/i.test(rawMaterialStr);

      if (isPlaceholderMaterial) {
        return res.status(400).json({
          error: 'No readable shared lecture material text is attached to this module yet.',
          latencyMs: Date.now() - start,
        });
      }

      const parsedCount = Number(count);
      const safeCount =
        Number.isFinite(parsedCount) && Number.isInteger(parsedCount)
          ? Math.min(15, Math.max(3, parsedCount))
          : 10;
      const shortCount = safeCount >= 8 ? 2 : safeCount >= 5 ? 1 : 0;
      const mcqCount = safeCount - shortCount;

      const avoidList = Array.isArray(previousPrompts)
        ? previousPrompts
            .filter((p): p is string => typeof p === 'string' && p.trim().length > 5)
            .slice(-20)
            .map((p, i) => `${i + 1}. ${p.trim().slice(0, 180)}`)
            .join('\n')
        : '';

      const promptText = `You are a university teaching assistant creating an ungraded self-practice quiz for the course "${courseTitle}", module "${moduleTitle}".
Generate EXACTLY ${safeCount} practice questions:
- ${mcqCount} Multiple Choice ('mcq') questions FIRST
${shortCount > 0 ? `- ${shortCount} Short Answer ('short_answer') questions LAST` : ''}

STRICT SOURCE LECTURE MATERIAL:
<<<LECTURE_MATERIAL_START>>>
${rawMaterialStr.slice(0, 30000)}
<<<LECTURE_MATERIAL_END>>>

${avoidList ? `DO NOT REPEAT OR CLOSELY PARAPHRASE THESE PREVIOUS QUESTIONS:\n${avoidList}\n` : ''}
CRITICAL RULES:
- Derive EVERY question, option, correctAnswer, and explanation DIRECTLY from specific facts, definitions, formulas, mechanisms, steps, examples, or code inside <<<LECTURE_MATERIAL_START>>> ... <<<LECTURE_MATERIAL_END>>>.
- Do NOT generate generic textbook questions solely from the course or module title.
- Spread questions across different sections/pages/slides of the material.
- For 'mcq': provide exactly 4 concise options and ensure correctAnswer matches one option verbatim.
- For 'short_answer': options must be [] and correctAnswer must be a clear, concise model answer grounded in the material.
- Include a helpful "explanation" referencing the exact concept/section from the lecture material.
- Include "difficulty" ('easy', 'medium', or 'hard') and "bloomLevel" ('Remember', 'Understand', 'Apply', 'Analyze', 'Evaluate', or 'Create').`;

      const { text: rawOutput, model: usedModel } = await runGeminiInteractionWithFallback({
        preferredModel: GEMINI_MODEL,
        input: promptText,
        systemInstruction:
          'You create grounded university self-practice quizzes strictly from the supplied shared lecture material text. Always return a valid JSON array matching the requested schema.',
        maxOutputTokens: 16384,
        primaryTimeoutMs: 18000,
        fallbackTimeoutMs: 45000,
        responseSchema: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              type: { type: 'string', description: 'mcq or short_answer' },
              prompt: { type: 'string' },
              options: { type: 'array', items: { type: 'string' } },
              correctAnswer: { type: 'string' },
              explanation: { type: 'string' },
              difficulty: { type: 'string' },
              bloomLevel: { type: 'string' },
            },
            required: ['type', 'prompt', 'options', 'correctAnswer', 'explanation', 'difficulty', 'bloomLevel'],
          },
        },
      });

      const parsed = JSON.parse(stripJsonCodeFences(rawOutput || '[]'));
      if (!Array.isArray(parsed) || parsed.length === 0) {
        return res.status(502).json({
          error: 'Model returned empty practice questions. Please try again.',
          latencyMs: Date.now() - start,
        });
      }

      const validBlooms = ['Remember', 'Understand', 'Apply', 'Analyze', 'Evaluate', 'Create'];
      const validDiffs = ['easy', 'medium', 'hard'];
      const normalized = parsed
        .slice(0, safeCount)
        .map((q: Record<string, unknown>) => {
          const rawType = String(q.type || '').toLowerCase().trim();
          const type = rawType === 'short_answer' || rawType === 'short answer' ? 'short_answer' : 'mcq';
          const options =
            type === 'mcq' && Array.isArray(q.options)
              ? q.options.map((o) => String(o || '').trim()).filter(Boolean).slice(0, 4)
              : [];
          const rawCorrect = String(q.correctAnswer || '').trim();
          const correctAnswer =
            type === 'mcq' && options.length > 0 && !options.includes(rawCorrect)
              ? options[0]
              : rawCorrect;
          const difficulty = validDiffs.includes(String(q.difficulty || '').toLowerCase())
            ? String(q.difficulty).toLowerCase()
            : 'medium';
          const bloomLevel = validBlooms.includes(String(q.bloomLevel || ''))
            ? String(q.bloomLevel)
            : 'Understand';
          return {
            type,
            prompt: String(q.prompt || '').trim(),
            options,
            correctAnswer,
            explanation: String(q.explanation || '').trim(),
            difficulty,
            bloomLevel,
            marks: 5,
          };
        })
        .filter((q) => q.prompt.length > 5 && q.correctAnswer.length > 0 && (q.type !== 'mcq' || q.options.length >= 2));

      if (normalized.length === 0) {
        return res.status(502).json({
          error: 'Could not parse valid practice questions from model output.',
          latencyMs: Date.now() - start,
        });
      }

      const stamp = Date.now().toString(36);
      const questionsWithIds = normalized.map((q, idx) => ({
        id: `ai_prac_${stamp}_${idx}`,
        ...q,
      }));
      const practiceToken = signPracticeQuizToken({
        uid: session.uid,
        universityId: session.universityId,
        questions: questionsWithIds.map((q) => ({
          id: q.id,
          type: q.type as 'mcq' | 'short_answer',
          prompt: q.prompt,
          options: q.options,
          correctAnswer: q.correctAnswer,
          marks: q.marks,
        })),
      });

      recordTenantAiUsage(cleanUniId || session.universityId);
      recordUserAiUsage(effectiveUid);
      res.json({
        questions: questionsWithIds,
        practiceToken,
        model: usedModel,
        latencyMs: Date.now() - start,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to generate practice questions';
      console.error('Gemini student practice questions error:', message);
      res.status(500).json({ error: message, latencyMs: Date.now() - start });
    }
  });

  // Gemini AI: Grounded Ask AI Tutor
  app.post('/api/gemini/tutor', async (req, res) => {
    const start = Date.now();
    try {
      const session = await requireVerifiedUser(req, res);
      if (!session) return;
      const {
        universityId,
        userUid,
        userDailyLimit,
        moduleTitle = 'Module',
        courseTitle = 'Course',
        materialsText = '',
        question = '',
        history = [],
        materialVisibility,
      } = req.body || {};

      const cleanUniId = typeof universityId === 'string' ? universityId.trim() : '';
      if (session.role !== 'super_admin' && cleanUniId && session.universityId !== cleanUniId) {
        logSecurityEvent({
          severity: 'critical',
          eventType: 'CROSS_TENANT_BLOCKED',
          actor: `${session.role}:${session.email}`,
          ip: req.ip || 'local',
          path: req.originalUrl,
          outcome: 'blocked',
          detail: `Blocked cross-university AI tutor request from ${session.universityId} to ${cleanUniId}.`,
        });
        return res.status(403).json({ error: '403 Forbidden: Cross-university AI usage is denied.' });
      }
      const effectiveUid = session.uid || userUid;
      const ent = checkTenantEntitlement(cleanUniId || session.universityId, 'study_hub');
      if (!ent.ok) {
        return res.status(ent.status).json({ error: ent.error, latencyMs: Date.now() - start });
      }
      const effectiveUserDailyLimit = resolveAuthoritativeUserAiLimit(
        cleanUniId || session.universityId,
        effectiveUid,
        session.role,
        userDailyLimit
      );
      if (
        effectiveUserDailyLimit !== null &&
        getUserDailyAiUsage(effectiveUid) >= effectiveUserDailyLimit
      ) {
        return res.status(429).json({
          error: `Personal daily AI credit limit (${effectiveUserDailyLimit}/${effectiveUserDailyLimit}) reached on server.`,
          latencyMs: Date.now() - start,
        });
      }
      if (materialVisibility === 'private') {
        return res.status(403).json({ error: 'Private faculty materials are restricted from Student AI Tutor.' });
      }
      if (!isCleanText(question, 2, 2000)) {
        return res.status(400).json({ error: 'Study question must be between 2 and 2,000 characters.' });
      }

      const usableTutorText = extractUsableStudyText(materialsText);
      const conversationContext = Array.isArray(history)
        ? history
            .slice(-6)
            .map((m: { role?: string; text?: string }) => `${m.role === 'user' ? 'Student' : 'Tutor'}: ${m.text || ''}`)
            .join('\n')
        : '';

      const { text: replyText, model: usedModel } = await runGeminiInteractionWithFallback({
        preferredModel: GEMINI_MODEL,
        input: `Course: ${courseTitle} | Topic: ${moduleTitle}

${usableTutorText ? `Lecture Material:\n${usableTutorText.slice(0, 12000)}` : `Topic Context: University lecture module "${moduleTitle}" in "${courseTitle}".`}

${conversationContext ? `Recent Dialogue:\n${conversationContext}\n` : ''}
Student Question: ${question}

Answer the academic concept question clearly and step-by-step. Never discuss filenames, file sizes, upload dates, or file formats.`,
        systemInstruction: usableTutorText
          ? 'You are the AutoQuiz Pro Study Tutor. Answer clearly and pedagogically using the supplied lecture material without mentioning filenames, file sizes, upload dates, or administrative metadata. If a question asks for details outside the material, clarify concisely and help them connect back to the core concepts covered.'
          : 'You are the AutoQuiz Pro Study Tutor. Explain the academic concepts, definitions, and worked examples for the specified course topic clearly and accurately without discussing filenames, file sizes, upload dates, or repository metadata.',
        primaryTimeoutMs: 12000,
        fallbackTimeoutMs: 30000,
      });

      recordTenantAiUsage(cleanUniId || session.universityId);
      recordUserAiUsage(effectiveUid);
      res.json({
        reply: replyText,
        model: usedModel,
        latencyMs: Date.now() - start,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'AI Tutor request failed';
      console.error('Gemini tutor error:', message);
      res.status(500).json({ error: message, latencyMs: Date.now() - start });
    }
  });

  // Sync Tenant Subscription Plan & Status to Server Entitlement Store (Super Admin only)
  app.post('/api/tenants/plan', async (req, res) => {
    const session = await requireAdminAccess(req, res, ['super_admin']);
    if (!session) return;
    const { universityId, planId, subscriptionStatus = 'active', customLimits } = req.body || {};
    if (
      typeof universityId !== 'string' ||
      !universityId.trim() ||
      !['plan_management', 'plan_study_hub', 'plan_all_inclusive', 'plan_custom'].includes(planId)
    ) {
      return res.status(400).json({ error: 'Valid universityId and planId are required.' });
    }
    if (!['active', 'expiring_soon', 'expired', 'suspended'].includes(subscriptionStatus)) {
      return res.status(400).json({ error: 'Invalid subscriptionStatus value.' });
    }
    const safeStatus = subscriptionStatus as SubStatus;
    const existing = tenantPlanStore.get(universityId.trim());
    if (planId === 'plan_custom' && customLimits) {
      const mt = Number(customLimits.maxTeachers ?? existing?.customLimits?.maxTeachers ?? 500);
      const ms = Number(customLimits.maxStudents ?? existing?.customLimits?.maxStudents ?? 15000);
      const dr = Number(customLimits.dailyAiRunsLimit ?? existing?.customLimits?.dailyAiRunsLimit ?? 10000);
      const pa = Number(customLimits.priceAmount ?? existing?.customLimits?.priceAmount ?? 999);
      if (
        !Number.isFinite(mt) || mt < 1 || mt > 100000 ||
        !Number.isFinite(ms) || ms < 1 || ms > 1000000 ||
        !Number.isFinite(dr) || dr < 0 || dr > 1000000 ||
        !Number.isFinite(pa) || pa < 1 || pa > 500000
      ) {
        return res.status(400).json({ error: 'Custom Enterprise plan limits and price must be valid positive numbers within permitted bounds.' });
      }
    }
    const normalizedCustomLimits: CustomPlanLimits | undefined =
      planId === 'plan_custom'
        ? {
            maxTeachers: Math.round(Number(customLimits?.maxTeachers ?? existing?.customLimits?.maxTeachers ?? 500)),
            maxStudents: Math.round(Number(customLimits?.maxStudents ?? existing?.customLimits?.maxStudents ?? 15000)),
            dailyAiRunsLimit: Math.round(Number(customLimits?.dailyAiRunsLimit ?? existing?.customLimits?.dailyAiRunsLimit ?? 10000)),
            includesStudyHub:
              typeof customLimits?.includesStudyHub === 'boolean'
                ? customLimits.includesStudyHub
                : existing?.customLimits?.includesStudyHub ?? true,
            includesTeacherAISuite:
              typeof customLimits?.includesTeacherAISuite === 'boolean'
                ? customLimits.includesTeacherAISuite
                : existing?.customLimits?.includesTeacherAISuite ?? true,
            priceAmount: Math.round(Number(customLimits?.priceAmount ?? existing?.customLimits?.priceAmount ?? 999)),
          }
        : undefined;
    tenantPlanStore.set(universityId.trim(), {
      planId,
      status: safeStatus,
      ...(normalizedCustomLimits ? { customLimits: normalizedCustomLimits } : {}),
    });
    savePersistedAuthState();
    return res.json({
      ok: true,
      universityId: universityId.trim(),
      planId,
      status: safeStatus,
      customLimits: normalizedCustomLimits,
    });
  });

  // Sync & retrieve per-university and per-user daily AI credit limits (strictly scoped by universityId & role)
  app.get('/api/tenants/user-ai-limits', async (req, res) => {
    const universityId = typeof req.query.universityId === 'string' ? req.query.universityId.trim() : '';
    const session = await requireAdminAccess(
      req,
      res,
      ['super_admin', 'university_admin'],
      universityId || undefined
    );
    if (!session) return;
    const scopedUniId = session.role === 'super_admin' ? universityId : session.universityId;
    const defaults = scopedUniId ? tenantRoleAiLimits.get(scopedUniId) : undefined;
    const overrides: Record<string, number> = {};
    if (scopedUniId) {
      for (const entry of tenantUserAiLimitOverrides.values()) {
        if (entry.universityId === scopedUniId) {
          overrides[entry.userUid] = entry.limit;
        }
      }
    }
    return res.json({
      ok: true,
      universityId: scopedUniId,
      studentDailyAiLimit: defaults?.studentDailyAiLimit ?? 20,
      facultyDailyAiLimit: defaults?.facultyDailyAiLimit ?? 60,
      overrides,
    });
  });

  app.post('/api/tenants/user-ai-limits', async (req, res) => {
    const { universityId, studentDailyAiLimit, facultyDailyAiLimit, userUid, customLimit } = req.body || {};
    if (!isCleanText(universityId, 2, 80)) {
      return res.status(400).json({ ok: false, error: 'A valid universityId is required.' });
    }
    const cleanUniId = universityId.trim();
    const session = await requireAdminAccess(
      req,
      res,
      ['super_admin', 'university_admin'],
      cleanUniId
    );
    if (!session) return;

    if (typeof userUid === 'string' && userUid.trim()) {
      const cleanUid = userUid.trim();
      const mapKey = `${cleanUniId}:${cleanUid}`;
      if (customLimit === null || customLimit === undefined) {
        tenantUserAiLimitOverrides.delete(mapKey);
        savePersistedAuthState();
        return res.json({ ok: true, universityId: cleanUniId, userUid: cleanUid, customLimit: null });
      }
      const parsedOverride = Number(customLimit);
      if (!Number.isFinite(parsedOverride) || parsedOverride < 0 || parsedOverride > 10000) {
        return res.status(400).json({ ok: false, error: 'Per-user daily AI limit must be between 0 and 10,000.' });
      }
      const normalized = Math.round(parsedOverride);
      tenantUserAiLimitOverrides.set(mapKey, { universityId: cleanUniId, userUid: cleanUid, limit: normalized });
      savePersistedAuthState();
      return res.json({ ok: true, universityId: cleanUniId, userUid: cleanUid, customLimit: normalized });
    }

    const sLim = Number(studentDailyAiLimit);
    const fLim = Number(facultyDailyAiLimit);
    if (
      !Number.isFinite(sLim) || sLim < 0 || sLim > 10000 ||
      !Number.isFinite(fLim) || fLim < 0 || fLim > 10000
    ) {
      return res.status(400).json({
        ok: false,
        error: 'Student and faculty daily AI limits must be valid numbers between 0 and 10,000.',
      });
    }
    const saved = { studentDailyAiLimit: Math.round(sLim), facultyDailyAiLimit: Math.round(fLim) };
    tenantRoleAiLimits.set(cleanUniId, saved);
    savePersistedAuthState();
    return res.json({ ok: true, universityId: cleanUniId, ...saved });
  });

  // Stripe Gateway Capability Status (safe non-secret metadata only)
  app.get('/api/billing/stripe/config', (_req, res) => {
    const stripeConfigured = Boolean(process.env.STRIPE_SECRET_KEY?.trim());
    const webhookConfigured = Boolean(process.env.STRIPE_WEBHOOK_SECRET?.trim());
    const publishableKeyConfigured = Boolean(process.env.VITE_STRIPE_PUBLISHABLE_KEY?.trim());
    return res.json({
      stripeConfigured,
      webhookConfigured,
      publishableKeyConfigured,
      mode: getStripeModeLabel(),
    });
  });

  // Stripe Checkout Session Creation (server-authoritative pricing & redirect URLs)
  app.post('/api/billing/stripe/create-checkout-session', async (req, res) => {
    const { universityId, universityName, planId, currency = 'USD', customerEmail, customAmount } = req.body || {};
    const cleanUniId = typeof universityId === 'string' ? universityId.trim() : '';
    const adminSession = await requireAdminAccess(
      req,
      res,
      ['super_admin', 'university_admin'],
      cleanUniId || undefined
    );
    if (!adminSession) return;

    if (!cleanUniId || !planId) {
      return res.status(400).json({ error: 'universityId and planId are required.' });
    }
    const cleanUniName = typeof universityName === 'string' && universityName.trim() ? universityName.trim() : cleanUniId;
    const planInfo = PLAN_CATALOG_SERVER[planId as PlanTier];
    if (!planInfo) {
      return res.status(400).json({ error: 'Invalid subscription plan identifier.' });
    }
    const cleanCurr = typeof currency === 'string' && /^[A-Za-z]{3}$/.test(currency.trim()) ? currency.trim().toUpperCase() : '';
    if (!cleanCurr) {
      return res.status(400).json({ error: 'A valid 3-letter currency code is required (e.g. USD, EUR, GBP).' });
    }
    const tenantCustomAmount = resolveTenantEntitlement(cleanUniId, tenantPlanStore, workspaceData.universities)?.customLimits?.priceAmount;
    const parsedCustom = Number(customAmount);
    const canOverrideCustomAmount = adminSession.role === 'super_admin';
    const effectiveAmount =
      planId === 'plan_custom'
        ? canOverrideCustomAmount && Number.isFinite(parsedCustom) && parsedCustom >= 1 && parsedCustom <= 500000
          ? Math.round(parsedCustom)
          : tenantCustomAmount && tenantCustomAmount >= 1
            ? Math.round(tenantCustomAmount)
            : planInfo.amount
        : planInfo.amount;

    if (customerEmail !== undefined && typeof customerEmail === 'string' && customerEmail.trim() && !isValidEmail(customerEmail)) {
      return res.status(400).json({ error: 'If provided, customerEmail must be a valid email address.' });
    }
    const cleanCustomerEmail =
      typeof customerEmail === 'string' && isValidEmail(customerEmail) ? customerEmail.trim() : undefined;

    const stripe = getStripeClient();
    if (!stripe) {
      return res.status(200).json({
        ok: false,
        configured: false,
        mode: 'unconfigured',
        error:
          'Stripe secret key (STRIPE_SECRET_KEY) is not configured in server secrets yet. Add STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, and VITE_STRIPE_PUBLISHABLE_KEY to enable live Stripe Checkout.',
        requiredKeys: ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'VITE_STRIPE_PUBLISHABLE_KEY'],
      });
    }

    const baseUrl = getBaseOrigin(req);
    const invoiceNumber = `INV-STR-${new Date().getFullYear()}-${crypto.randomInt(100000, 1000000)}`;

    try {
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        line_items: [
          {
            price_data: {
              currency: cleanCurr.toLowerCase(),
              product_data: {
                name: `${planInfo.name} — ${cleanUniName}`,
                description: planInfo.summary,
              },
              unit_amount: toStripeUnitAmount(effectiveAmount, cleanCurr),
            },
            quantity: 1,
          },
        ],
        ...(cleanCustomerEmail ? { customer_email: cleanCustomerEmail } : {}),
        metadata: {
          universityId: cleanUniId,
          universityName: cleanUniName,
          planId,
          invoiceNumber,
        },
        success_url: `${baseUrl}/?stripe_session_id={CHECKOUT_SESSION_ID}&uniId=${encodeURIComponent(cleanUniId)}&planId=${encodeURIComponent(planId)}`,
        cancel_url: `${baseUrl}/?stripe_cancelled=1&uniId=${encodeURIComponent(cleanUniId)}&planId=${encodeURIComponent(planId)}`,
      });

      const pendingRecord: ServerBillingRecord = {
        invoiceNumber,
        universityId: cleanUniId,
        universityName: cleanUniName,
        planId: planId as PlanTier,
        amount: effectiveAmount,
        currency: cleanCurr,
        status: 'pending',
        paymentProvider: `Stripe Checkout (${getStripeModeLabel() === 'live' ? 'Live' : 'Test'})`,
        stripeSessionId: session.id,
        processedAt: new Date().toISOString(),
      };
      billingLedgerStore.set(invoiceNumber, pendingRecord);
      stripeSessionToInvoice.set(session.id, invoiceNumber);

      return res.json({
        ok: true,
        configured: true,
        mode: getStripeModeLabel(),
        sessionId: session.id,
        checkoutUrl: session.url,
        invoiceNumber,
        amount: effectiveAmount,
        currency: cleanCurr,
        status: 'pending',
        paymentProvider: pendingRecord.paymentProvider,
        processedAt: pendingRecord.processedAt,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unable to create Stripe Checkout session';
      return res.status(502).json({
        ok: false,
        configured: true,
        error: `Stripe Checkout error: ${message}`,
      });
    }
  });

  // Stripe Checkout Session Return Verification (called on ?stripe_session_id= redirect back)
  app.get('/api/billing/stripe/verify-session', async (req, res) => {
    const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId.trim() : '';
    if (!sessionId || !/^cs_(?:test|live)_[a-zA-Z0-9_]+$/.test(sessionId)) {
      return res.status(400).json({ error: 'A valid Stripe Checkout sessionId is required.' });
    }

    const adminSession = await requireAdminAccess(req, res, ['super_admin', 'university_admin']);
    if (!adminSession) return;

    const stripe = getStripeClient();
    if (!stripe) {
      return res.status(503).json({ error: 'STRIPE_SECRET_KEY is not configured on the server.' });
    }

    try {
      const session = await stripe.checkout.sessions.retrieve(sessionId);
      const uniId = session.metadata?.universityId?.trim() || '';
      if (adminSession.role !== 'super_admin' && (!uniId || adminSession.universityId !== uniId)) {
        return res.status(403).json({ error: '403 Forbidden: Cannot inspect billing sessions for another university.' });
      }
      const uniName = session.metadata?.universityName?.trim() || uniId;
      const planId = (session.metadata?.planId as PlanTier | undefined) || 'plan_management';
      const invoiceNumber =
        session.metadata?.invoiceNumber?.trim() ||
        stripeSessionToInvoice.get(session.id) ||
        `INV-STR-${Date.now().toString(36).toUpperCase()}`;

      const planInfo = PLAN_CATALOG_SERVER[planId] || PLAN_CATALOG_SERVER.plan_management;
      const currency = (session.currency || 'USD').toUpperCase();
      const amountMajor =
        typeof session.amount_total === 'number'
          ? ZERO_DECIMAL_CURRENCIES.has(currency)
            ? session.amount_total
            : Math.round(session.amount_total / 100)
          : planInfo.amount;
      const isPaid = session.payment_status === 'paid';
      const status: ServerBillingRecord['status'] = isPaid ? 'succeeded' : 'pending';

      const existing = billingLedgerStore.get(invoiceNumber);
      const record: ServerBillingRecord = {
        invoiceNumber,
        universityId: uniId,
        universityName: uniName,
        planId,
        amount: existing?.amount ?? amountMajor,
        currency,
        status,
        paymentProvider: existing?.paymentProvider || 'Stripe Checkout',
        stripeSessionId: session.id,
        stripePaymentIntentId: typeof session.payment_intent === 'string' ? session.payment_intent : undefined,
        webhookEventId: existing?.webhookEventId,
        processedAt: new Date().toISOString(),
      };
      billingLedgerStore.set(invoiceNumber, record);
      stripeSessionToInvoice.set(session.id, invoiceNumber);

      if (isPaid && uniId) {
        const prevPlan = resolveTenantEntitlement(uniId, tenantPlanStore, workspaceData.universities);
        tenantPlanStore.set(uniId, {
          planId,
          status: 'active',
          ...(planId === 'plan_custom' && prevPlan?.customLimits ? { customLimits: prevPlan.customLimits } : {}),
        });
        savePersistedAuthState();

        const targetUni = workspaceData.universities.find((u) => u.id === uniId);
        if (targetUni) {
          targetUni.subscriptionTier = planId;
          targetUni.subscriptionStatus = 'active';
        }
        const existingTx = workspaceData.billing.find(
          (tx) => tx.invoiceNumber === invoiceNumber || tx.stripeSessionId === session.id
        );
        const billingPatch = {
          id: existingTx?.id || `tx_str_${Date.now()}`,
          universityId: uniId,
          universityName: uniName || String(targetUni?.name || uniId),
          planId,
          amount: record.amount,
          currency: record.currency,
          status: 'succeeded',
          invoiceNumber,
          paymentProvider: record.paymentProvider,
          stripeSessionId: session.id,
          note: 'Verified via Stripe Checkout return',
          createdAt: record.processedAt.slice(0, 10),
        };
        if (existingTx) {
          Object.assign(existingTx, billingPatch);
        } else {
          workspaceData.billing.unshift(billingPatch);
        }
        workspaceData.version += 1;
        workspaceData.updatedAt = new Date().toISOString();
        persistWorkspaceData();

        if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully) {
          await Promise.allSettled([
            saveAuthSnapshotToDb(buildAuthSnapshotForDb()),
            saveWorkspaceToDb(workspaceData as unknown as Record<string, unknown>),
          ]);
        }
      }

      return res.json({
        ok: true,
        paid: isPaid,
        status,
        sessionId: session.id,
        universityId: uniId,
        universityName: uniName,
        planId,
        invoiceNumber,
        amount: record.amount,
        currency: record.currency,
        paymentProvider: record.paymentProvider,
        processedAt: record.processedAt,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unable to verify Stripe Checkout session';
      return res.status(502).json({ error: `Stripe verification failed: ${message}` });
    }
  });

  // Legacy Simulated Checkout Disabled (Real Stripe Hosted Checkout Required)
  app.post('/api/billing/checkout', async (req, res) => {
    const resolved = await resolveVerifiedSession(req);
    logSecurityEvent({
      severity: 'warning',
      eventType: 'SIMULATED_CHECKOUT_BLOCKED',
      actor: resolved.state === 'ok' ? `${resolved.session.role}:${resolved.session.email}` : 'anonymous',
      ip: req.ip || 'local',
      path: req.originalUrl,
      outcome: 'blocked',
      detail: 'Blocked deprecated simulated checkout request; Stripe Hosted Checkout is required.',
    });
    return res.status(403).json({
      ok: false,
      error: 'Simulated checkout is disabled. Use Stripe Hosted Checkout (/api/billing/stripe/create-checkout-session).',
    });
  });

  // Idempotent Payment Gateway Webhook Endpoint (requires configured HMAC secret)
  app.post('/api/billing/webhook', async (req, res) => {
    const secret = process.env.BILLING_WEBHOOK_SECRET?.trim();
    if (!secret) {
      return res.status(503).json({
        error: 'Generic billing webhook is disabled because BILLING_WEBHOOK_SECRET is not configured. Use /api/billing/stripe/webhook for Stripe events.',
      });
    }
    const sig = typeof req.headers['x-webhook-signature'] === 'string' ? req.headers['x-webhook-signature'] : '';
    const expected = crypto.createHmac('sha256', secret).update(JSON.stringify(req.body || {})).digest('hex');
    if (!sig || !timingSafeHexEqual(sig, expected)) {
      logSecurityEvent({
        severity: 'critical',
        eventType: 'WEBHOOK_SIGNATURE_INVALID',
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: 'Generic billing webhook HMAC signature verification failed.',
      });
      return res.status(401).json({ error: 'Invalid webhook signature.' });
    }

    const { webhookEventId, invoiceNumber, universityId, planId, eventType, currency = 'USD', amount } = req.body || {};
    if (typeof webhookEventId !== 'string' || !webhookEventId.trim()) {
      return res.status(400).json({ error: 'webhookEventId is required for idempotent reconciliation.' });
    }
    const cleanWebhookEventId = webhookEventId.trim();
    if (processedWebhookIds.has(cleanWebhookEventId)) {
      return res.json({
        ok: true,
        duplicate: true,
        webhookEventId: cleanWebhookEventId,
        message: 'Duplicate webhook event safely ignored.',
      });
    }

    const eventMap: Record<string, ServerBillingRecord['status']> = {
      'payment.succeeded': 'succeeded',
      'payment.pending': 'pending',
      'payment.failed': 'failed',
      'payment.cancelled': 'cancelled',
      'payment.refunded': 'refunded',
    };
    if (typeof eventType !== 'string' || !eventMap[eventType]) {
      return res.status(400).json({ error: 'Invalid or unsupported billing webhook eventType.' });
    }
    const cleanCurr = typeof currency === 'string' && /^[A-Za-z]{3}$/.test(currency.trim()) ? currency.trim().toUpperCase() : '';
    if (!cleanCurr) {
      return res.status(400).json({ error: 'A valid 3-letter currency code is required in webhook payload.' });
    }
    const parsedAmount = amount === undefined ? 0 : Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount < 0 || parsedAmount > 500000) {
      return res.status(400).json({ error: 'Webhook amount must be a valid number between 0 and 500,000.' });
    }

    const existing = typeof invoiceNumber === 'string' ? billingLedgerStore.get(invoiceNumber) : undefined;
    const targetUniId = existing?.universityId || (typeof universityId === 'string' ? universityId.trim() : '');
    const targetPlanId = existing?.planId || (planId as PlanTier);
    if (!existing && (!targetUniId || !PLAN_CATALOG_SERVER[targetPlanId])) {
      return res.status(400).json({ error: 'Valid universityId and planId (or existing invoiceNumber) are required.' });
    }

    if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully) {
      const claimStatus = await recordUsedHashInDb('stripe_webhook_event', cleanWebhookEventId);
      if (claimStatus === 'duplicate') {
        processedWebhookIds.add(cleanWebhookEventId);
        return res.json({
          ok: true,
          duplicate: true,
          webhookEventId: cleanWebhookEventId,
          message: 'Duplicate webhook event safely ignored.',
        });
      }
    }
    processedWebhookIds.add(cleanWebhookEventId);
    savePersistedAuthState();
    const nextStatus = eventMap[eventType];

    if (existing) {
      existing.status = nextStatus;
      existing.webhookEventId = webhookEventId.trim();
      existing.processedAt = new Date().toISOString();
    } else if (targetUniId && targetPlanId) {
      const inv = typeof invoiceNumber === 'string' && invoiceNumber.trim() ? invoiceNumber.trim() : `INV-WH-${Date.now().toString(36).toUpperCase()}`;
      billingLedgerStore.set(inv, {
        invoiceNumber: inv,
        universityId: targetUniId,
        universityName: targetUniId,
        planId: targetPlanId,
        amount: Math.round(parsedAmount),
        currency: cleanCurr,
        status: nextStatus,
        paymentProvider: 'Gateway Webhook',
        webhookEventId: webhookEventId.trim(),
        processedAt: new Date().toISOString(),
      });
    }

    if (targetUniId && targetPlanId) {
      if (nextStatus === 'succeeded') {
        const prevPlan = resolveTenantEntitlement(targetUniId, tenantPlanStore, workspaceData.universities);
        tenantPlanStore.set(targetUniId, {
          planId: targetPlanId,
          status: 'active',
          ...(targetPlanId === 'plan_custom' && prevPlan?.customLimits ? { customLimits: prevPlan.customLimits } : {}),
        });
        savePersistedAuthState();
      } else if (nextStatus === 'refunded') {
        const current = resolveTenantEntitlement(targetUniId, tenantPlanStore, workspaceData.universities);
        if (current) {
          tenantPlanStore.set(targetUniId, { ...current, status: 'suspended' });
          savePersistedAuthState();
        }
      }
    }

    if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully) {
      await saveAuthSnapshotToDb(buildAuthSnapshotForDb());
    }

    return res.json({
      ok: true,
      duplicate: false,
      webhookEventId: cleanWebhookEventId,
      status: nextStatus,
      universityId: targetUniId,
      planId: targetPlanId,
    });
  });

  // Controlled Onboarding: Hashed Invitations (Teachers & University Admins)
  app.post('/api/auth/invitations', async (req, res) => {
    const {
      id,
      universityId,
      universityName,
      universityCode,
      email,
      displayName,
      expiryHours = 24,
      departmentId,
      allowedDepartmentIds,
      designation,
      facultyCode,
      assignedCourseIds,
    } = req.body || {};
    const cleanUniId = typeof universityId === 'string' ? universityId.trim() : '';
    const session = await requireAdminAccess(
      req,
      res,
      ['super_admin', 'university_admin'],
      cleanUniId || undefined
    );
    if (!session) return;
    if (!isCleanText(universityId, 2, 80) || !isValidEmail(email)) {
      return res.status(400).json({ error: 'Valid universityId and institutional email address are required.' });
    }
    const hrs = Number(expiryHours);
    if (![1, 5, 24].includes(hrs)) {
      return res.status(400).json({ error: 'Invitation expiryHours must be 1, 5, or 24.' });
    }
    const cleanEmail = stripCrLf(email).toLowerCase();
    const roleCheck = enforceSingleRoleOnServer(cleanEmail, 'teacher', false);
    if (!roleCheck.ok) {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'ROLE_CONFLICT_BLOCKED',
        actor: `${session.role}:${session.email}`,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: `Blocked creating teacher invitation for ${cleanEmail}: already bound to ${roleCheck.existingRole}.`,
      });
      return res.status(roleCheck.status).json({ error: roleCheck.error });
    }
    const oneTimeCode = generateUniqueInvitationCode();
    const codeMask = `${oneTimeCode.slice(0, 4)}-••••`;
    const codeHash = sha256Hex(oneTimeCode);
    const rawInvId = typeof id === 'string' ? id.trim() : '';
    const invId = rawInvId && /^[a-zA-Z0-9_-]{4,80}$/.test(rawInvId) ? rawInvId : `inv_${Date.now().toString(36)}`;
    const existingInv = invitationStore.get(invId);
    if (existingInv && session.role !== 'super_admin' && existingInv.universityId !== session.universityId) {
      return res.status(403).json({ error: '403 Forbidden: Cannot overwrite an invitation belonging to another university.' });
    }
    const expiresAtMs = Date.now() + hrs * 3600 * 1000;
    const cleanName = typeof displayName === 'string' && displayName.trim() ? stripCrLf(displayName).slice(0, 120) : cleanEmail;
    const cleanUniLabel =
      typeof universityName === 'string' && universityName.trim()
        ? stripCrLf(universityName).slice(0, 140)
        : typeof universityCode === 'string' && universityCode.trim()
        ? stripCrLf(universityCode).slice(0, 40)
        : cleanUniId;
    const cleanUniCode =
      typeof universityCode === 'string' && universityCode.trim() ? stripCrLf(universityCode).slice(0, 24) : cleanUniLabel;
    const cleanDeptId = typeof departmentId === 'string' ? stripCrLf(departmentId).slice(0, 80) : undefined;
    const cleanAllowedDepts = Array.isArray(allowedDepartmentIds)
      ? Array.from(
          new Set(
            [cleanDeptId, ...allowedDepartmentIds]
              .filter((d): d is string => typeof d === 'string' && Boolean(d.trim()))
              .map((d) => stripCrLf(d).slice(0, 80))
          )
        )
      : cleanDeptId
      ? [cleanDeptId]
      : undefined;
    const cleanAssignedCourses = Array.isArray(assignedCourseIds)
      ? Array.from(
          new Set(
            assignedCourseIds
              .filter((c): c is string => typeof c === 'string' && Boolean(c.trim()))
              .map((c) => stripCrLf(c).slice(0, 80))
          )
        )
      : undefined;
    const cleanDesignation = typeof designation === 'string' && designation.trim() ? stripCrLf(designation).slice(0, 80) : undefined;
    const cleanFacultyCode = typeof facultyCode === 'string' && facultyCode.trim() ? stripCrLf(facultyCode).slice(0, 60) : undefined;
    const expiresAtIso = new Date(expiresAtMs).toISOString();
    const expiresAtEmail = expiresAtIso.slice(0, 16).replace('T', ' ');

    invitationStore.set(invId, {
      id: invId,
      universityId: cleanUniId,
      email: cleanEmail,
      displayName: cleanName,
      role: 'teacher',
      codeHash,
      codeMask,
      expiresAtMs,
      usedAtMs: null,
      revoked: false,
      resendCount: 0,
      ...(cleanDeptId ? { departmentId: cleanDeptId } : {}),
      ...(cleanAllowedDepts ? { allowedDepartmentIds: cleanAllowedDepts } : {}),
      ...(cleanDesignation ? { designation: cleanDesignation } : {}),
      ...(cleanFacultyCode ? { facultyCode: cleanFacultyCode } : {}),
      ...(cleanAssignedCourses ? { assignedCourseIds: cleanAssignedCourses } : {}),
    });
    savePersistedAuthState();

    const emailDispatch = await dispatchSystemEmailPayload(
      cleanEmail,
      `AutoQuiz Pro Faculty Invitation — ${cleanUniCode}`,
      [
        `Hello ${cleanName},`,
        '',
        `You have been invited as a Faculty / Teacher at ${cleanUniLabel} on AutoQuiz Pro.`,
        '',
        'To activate your account and set your password:',
        '1. Open AutoQuiz Pro and click Sign In.',
        '2. Select the "Invitation Code" tab.',
        `3. Enter your email (${cleanEmail}) and the one-time code below.`,
        '',
        `One-Time Invitation Code: ${oneTimeCode}`,
        `Expires: ${expiresAtEmail} UTC (valid for ${hrs} hour${hrs === 1 ? '' : 's'})`,
        '',
        'This code can only be used once.',
        '',
        'Regards,',
        'AutoQuiz Pro Team',
      ].join('\n')
    );

    return res.status(201).json({
      id: invId,
      codeMask,
      codeHashPrefix: `sha256:${codeHash.slice(0, 16)}`,
      expiresAt: expiresAtIso,
      oneTimeCode,
      emailDispatch,
    });
  });

  app.post('/api/auth/invitations/resend', async (req, res) => {
    const session = await requireAdminAccess(req, res, ['super_admin', 'university_admin']);
    if (!session) return;
    const { id, universityName, universityCode } = req.body || {};
    const inv = typeof id === 'string' ? invitationStore.get(id) : undefined;
    if (!inv || inv.usedAtMs || inv.revoked) {
      return res.status(404).json({ error: 'Pending invitation not found.' });
    }
    if (session.role !== 'super_admin' && inv.universityId !== session.universityId) {
      logSecurityEvent({
        severity: 'critical',
        eventType: 'CROSS_TENANT_BLOCKED',
        actor: `${session.role}:${session.email}`,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: `Blocked cross-tenant invitation resend for ${inv.universityId}.`,
      });
      return res.status(403).json({ error: '403 Forbidden: Cannot manage invitations from another university.' });
    }
    const resendRoleCheck = enforceSingleRoleOnServer(inv.email, inv.role, true);
    if (!resendRoleCheck.ok) {
      inv.revoked = true;
      savePersistedAuthState();
      return res.status(resendRoleCheck.status).json({ error: resendRoleCheck.error });
    }
    const oneTimeCode = generateUniqueInvitationCode();
    const codeHash = sha256Hex(oneTimeCode);
    const codeMask = `${oneTimeCode.slice(0, 4)}-••••`;
    const isAdminInvite = inv.role === 'university_admin';
    const nextExpiryMs = Date.now() + (isAdminInvite ? 48 : 24) * 3600 * 1000;
    if (inv.codeHash) {
      redeemedTokenHashes.add(inv.codeHash);
    }
    inv.codeHash = codeHash;
    inv.codeMask = codeMask;
    inv.expiresAtMs = nextExpiryMs;
    inv.resendCount += 1;

    if (isAdminInvite) {
      const adminRec = adminActivationStore.get(inv.email);
      if (adminRec && !adminRec.usedAtMs) {
        if (adminRec.tokenHash) {
          redeemedTokenHashes.add(adminRec.tokenHash);
        }
        adminRec.tokenHash = codeHash;
        adminRec.tokenMask = codeMask;
        adminRec.expiresAtMs = nextExpiryMs;
        adminRec.revoked = false;
      }
    }
    savePersistedAuthState();
    if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully) {
      await saveAuthSnapshotToDb(buildAuthSnapshotForDb());
    }

    const expiresAtIso = new Date(inv.expiresAtMs).toISOString();
    const expiresAtEmail = expiresAtIso.slice(0, 16).replace('T', ' ');
    const cleanUniLabel =
      typeof universityName === 'string' && universityName.trim()
        ? stripCrLf(universityName).slice(0, 140)
        : inv.universityId;
    const cleanUniCode =
      typeof universityCode === 'string' && universityCode.trim() ? stripCrLf(universityCode).slice(0, 24) : cleanUniLabel;
    const emailSubject = isAdminInvite
      ? `Reminder: Your AutoQuiz Pro University Admin Invitation Code — ${cleanUniLabel}`
      : `Reminder: AutoQuiz Pro Teacher Invitation (${cleanUniCode})`;
    const emailDispatch = await dispatchSystemEmailPayload(
      inv.email,
      emailSubject,
      [
        `Hello ${stripCrLf(inv.displayName).slice(0, 120)},`,
        '',
        isAdminInvite
          ? `Here is your refreshed one-time University Admin invitation code for ${cleanUniLabel} on AutoQuiz Pro:`
          : `Here is your refreshed one-time invitation code for ${cleanUniLabel} on AutoQuiz Pro:`,
        '',
        `One-Time Invitation Code: ${oneTimeCode}`,
        `Expires: ${expiresAtEmail} UTC`,
        '',
        isAdminInvite
          ? 'Open AutoQuiz Pro, click Sign In, select the "Invitation Code" tab, enter your email and code above, and set your permanent password to open your University Admin Dashboard.'
          : 'Open AutoQuiz Pro, click Sign In, select the "Invitation Code" tab, and enter your email and code above.',
        '',
        'Regards,',
        isAdminInvite ? 'AutoQuiz Pro Platform Administration' : 'AutoQuiz Pro Team',
      ].join('\n')
    );

    return res.json({
      id: inv.id,
      codeMask: inv.codeMask,
      codeHashPrefix: `sha256:${codeHash.slice(0, 16)}`,
      expiresAt: expiresAtIso,
      oneTimeCode,
      resendCount: inv.resendCount,
      emailDispatch,
    });
  });

  app.post('/api/auth/invitations/revoke', async (req, res) => {
    const session = await requireAdminAccess(req, res, ['super_admin', 'university_admin']);
    if (!session) return;
    const { id } = req.body || {};
    const inv = typeof id === 'string' ? invitationStore.get(id) : undefined;
    if (!inv) {
      return res.status(404).json({ error: 'Invitation not found.' });
    }
    if (session.role !== 'super_admin' && inv.universityId !== session.universityId) {
      logSecurityEvent({
        severity: 'critical',
        eventType: 'CROSS_TENANT_BLOCKED',
        actor: `${session.role}:${session.email}`,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: `Blocked cross-tenant invitation revoke for ${inv.universityId}.`,
      });
      return res.status(403).json({ error: '403 Forbidden: Cannot manage invitations from another university.' });
    }
    inv.revoked = true;
    if (inv.codeHash) {
      redeemedTokenHashes.add(inv.codeHash);
    }
    if (inv.role === 'university_admin') {
      const adminRec = adminActivationStore.get(inv.email);
      if (adminRec && !adminRec.usedAtMs && adminRec.universityId === inv.universityId) {
        adminRec.revoked = true;
        if (adminRec.tokenHash) {
          redeemedTokenHashes.add(adminRec.tokenHash);
        }
      }
    }
    savePersistedAuthState();
    if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully) {
      await saveAuthSnapshotToDb(buildAuthSnapshotForDb());
    }
    return res.json({ ok: true, id: inv.id, status: 'revoked' });
  });

  app.post('/api/auth/invitations/verify', async (req, res) => {
    const { email, code, newPassword, displayName, device } = req.body || {};
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanCode = typeof code === 'string' ? code.trim().toUpperCase() : '';
    const rateKey = `inv:${cleanEmail || 'anon'}:${req.ip || 'local'}`;

    if (!checkRateLimit(rateKey)) {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'AUTH_RATE_LIMITED',
        actor: cleanEmail || 'anonymous',
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: 'Invitation verification exceeded retry limit.',
      });
      return res.status(429).json({
        error: 'Too many failed verification attempts. Please wait 15 minutes before trying again.',
      });
    }

    if (!cleanEmail || !cleanCode) {
      recordFailedAuthAttempt(rateKey);
      return res.status(401).json({ error: 'Valid institutional email and invitation code are required.' });
    }

    const codeWithHyphen = cleanCode.includes('-')
      ? cleanCode
      : cleanCode.length === 8
      ? `${cleanCode.slice(0, 4)}-${cleanCode.slice(4)}`
      : cleanCode;
    const codeWithoutHyphen = cleanCode.replace(/-/g, '');

    const candidateHash1 = sha256Hex(cleanCode);
    const candidateHash2 = sha256Hex(codeWithHyphen);
    const candidateHash3 = sha256Hex(codeWithoutHyphen);

    const codeAlreadyRedeemed =
      redeemedTokenHashes.has(candidateHash1) ||
      redeemedTokenHashes.has(candidateHash2) ||
      redeemedTokenHashes.has(candidateHash3);

    let match = codeAlreadyRedeemed
      ? undefined
      : Array.from(invitationStore.values()).find(
          (inv) =>
            inv.email === cleanEmail &&
            !inv.revoked &&
            !inv.usedAtMs &&
            !redeemedTokenHashes.has(inv.codeHash) &&
            Date.now() <= inv.expiresAtMs &&
            (timingSafeHexEqual(candidateHash1, inv.codeHash) ||
              timingSafeHexEqual(candidateHash2, inv.codeHash) ||
              timingSafeHexEqual(candidateHash3, inv.codeHash))
        );

    const adminRecordMatch = adminActivationStore.get(cleanEmail);
    if (!codeAlreadyRedeemed && !match && adminRecordMatch) {
      if (
        !adminRecordMatch.revoked &&
        !adminRecordMatch.usedAtMs &&
        !redeemedTokenHashes.has(adminRecordMatch.tokenHash) &&
        Date.now() <= adminRecordMatch.expiresAtMs &&
        (timingSafeHexEqual(candidateHash1, adminRecordMatch.tokenHash) ||
          timingSafeHexEqual(candidateHash2, adminRecordMatch.tokenHash) ||
          timingSafeHexEqual(candidateHash3, adminRecordMatch.tokenHash))
      ) {
        match = {
          id: `inv_adm_${adminRecordMatch.uid}`,
          universityId: adminRecordMatch.universityId,
          email: adminRecordMatch.email,
          displayName: adminRecordMatch.displayName,
          role: 'university_admin',
          codeHash: adminRecordMatch.tokenHash,
          codeMask: adminRecordMatch.tokenMask,
          expiresAtMs: adminRecordMatch.expiresAtMs,
          usedAtMs: null,
          revoked: false,
          resendCount: 0,
        };
      }
    }

    const preExistingAcct = authAccountStore.get(cleanEmail);
    if (preExistingAcct && preExistingAcct.status === 'suspended') {
      return res.status(403).json({ error: 'This account has been deactivated by an administrator.' });
    }

    if (!match) {
      recordFailedAuthAttempt(rateKey);
      logSecurityEvent({
        severity: 'warning',
        eventType: 'INVITATION_VERIFY_FAILED',
        actor: cleanEmail,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'failed',
        detail: 'Invalid or expired invitation code submitted.',
      });
      return res.status(401).json({ error: 'Invalid or expired invitation code. Please verify your email and code.' });
    }

    // SERVER-AUTHORITATIVE ROLE DETERMINATION & SINGLE-ROLE ENFORCEMENT
    const assignedRole: 'teacher' | 'university_admin' = match.role === 'university_admin' ? 'university_admin' : 'teacher';
    const verifyRoleCheck = enforceSingleRoleOnServer(cleanEmail, assignedRole, true);
    if (!verifyRoleCheck.ok) {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'ROLE_CONFLICT_BLOCKED',
        actor: cleanEmail,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: `Blocked invitation redemption as ${assignedRole}: ${cleanEmail} already holds ${verifyRoleCheck.existingRole}.`,
      });
      return res.status(verifyRoleCheck.status).json({ error: verifyRoleCheck.error });
    }
    if (!isStrongPassword(newPassword)) {
      return res.status(400).json({
        error: 'Password must be 8-128 characters and include at least one letter and one number to complete activation.',
      });
    }

    if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully) {
      const claimStatus = await recordUsedHashInDb('redeemed_token', match.codeHash);
      if (claimStatus === 'duplicate') {
        redeemedTokenHashes.add(match.codeHash);
        return res.status(401).json({ error: 'This invitation code has already been used.' });
      }
    }

    const usedAtNow = Date.now();
    match.usedAtMs = usedAtNow;
    redeemedTokenHashes.add(match.codeHash);
    redeemedTokenHashes.add(candidateHash1);
    redeemedTokenHashes.add(candidateHash2);
    redeemedTokenHashes.add(candidateHash3);
    for (const inv of invitationStore.values()) {
      if (
        inv.email === cleanEmail &&
        !inv.usedAtMs &&
        (timingSafeHexEqual(candidateHash1, inv.codeHash) ||
          timingSafeHexEqual(candidateHash2, inv.codeHash) ||
          timingSafeHexEqual(candidateHash3, inv.codeHash))
      ) {
        inv.usedAtMs = usedAtNow;
      }
    }
    if (
      adminRecordMatch &&
      !adminRecordMatch.usedAtMs &&
      (timingSafeHexEqual(candidateHash1, adminRecordMatch.tokenHash) ||
        timingSafeHexEqual(candidateHash2, adminRecordMatch.tokenHash) ||
        timingSafeHexEqual(candidateHash3, adminRecordMatch.tokenHash))
    ) {
      adminRecordMatch.usedAtMs = usedAtNow;
    }
    clearAuthAttempts(rateKey);

    const resolvedUid =
      assignedRole === 'university_admin'
        ? (adminRecordMatch?.uid || `usr_ua_${Date.now().toString(36)}`)
        : `usr_teacher_${Date.now().toString(36)}`;

    const account: StoredAuthAccount = {
      uid: resolvedUid,
      email: match.email,
      displayName: typeof displayName === 'string' && displayName.trim() ? displayName.trim() : match.displayName,
      role: assignedRole,
      universityId: match.universityId,
      passwordHash: hashPasswordScrypt(newPassword),
      status: 'active',
      activationStatus: 'active',
    };
    authAccountStore.set(account.email, account);
    savePersistedAuthState();
    if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully) {
      await saveAuthSnapshotToDb(buildAuthSnapshotForDb());
    }

    const wsInvRecord = workspaceData.teacherInvitations.find(
      (inv) =>
        inv.id === match.id ||
        (typeof inv.email === 'string' && inv.email.trim().toLowerCase() === account.email && inv.status !== 'revoked')
    );
    const invAssignedCourses = Array.from(
      new Set([
        ...(Array.isArray(match.assignedCourseIds) ? match.assignedCourseIds : []),
        ...(Array.isArray(wsInvRecord?.assignedCourseIds) ? (wsInvRecord.assignedCourseIds as string[]) : []),
      ].filter((id): id is string => typeof id === 'string' && Boolean(id.trim())))
    );
    const invDepartmentId =
      match.departmentId ||
      (typeof wsInvRecord?.departmentId === 'string' ? wsInvRecord.departmentId : undefined);
    const invAllowedDepts = Array.from(
      new Set([
        ...(invDepartmentId ? [invDepartmentId] : []),
        ...(Array.isArray(match.allowedDepartmentIds) ? match.allowedDepartmentIds : []),
        ...(Array.isArray(wsInvRecord?.allowedDepartmentIds) ? (wsInvRecord.allowedDepartmentIds as string[]) : []),
      ].filter((id): id is string => typeof id === 'string' && Boolean(id.trim())))
    );

    let wsChanged = upsertWorkspaceUserActivation({
      workspaceUsers: workspaceData.users,
      account,
      extras:
        assignedRole === 'teacher'
          ? {
              departmentId: invDepartmentId,
              allowedDepartmentIds: invAllowedDepts,
              designation:
                match.designation ||
                (typeof wsInvRecord?.designation === 'string' ? wsInvRecord.designation : undefined),
              academicId:
                match.facultyCode ||
                (typeof wsInvRecord?.facultyCode === 'string' ? wsInvRecord.facultyCode : undefined),
              assignedCourseIds: invAssignedCourses,
            }
          : undefined,
    }).changed;

    if (assignedRole === 'teacher' && invAssignedCourses.length > 0) {
      const assignedSet = new Set(invAssignedCourses);
      for (const crs of workspaceData.courses) {
        if (
          crs.universityId === account.universityId &&
          typeof crs.id === 'string' &&
          assignedSet.has(crs.id)
        ) {
          if (crs.teacherUid !== account.uid || crs.teacherName !== account.displayName) {
            crs.teacherUid = account.uid;
            crs.teacherName = account.displayName;
            wsChanged = true;
          }
        }
      }
    }
    if (wsInvRecord && wsInvRecord.status === 'pending') {
      wsInvRecord.status = 'accepted';
      wsChanged = true;
    }
    if (wsChanged) {
      persistWorkspaceData();
      if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully) {
        await saveWorkspaceToDb(workspaceData as unknown as Record<string, unknown>);
      }
    }
    void ensureSupabaseAuthUser({
      email: account.email,
      password: newPassword,
      displayName: account.displayName,
      role: account.role,
      universityId: account.universityId,
    });

    const deviceResult = await recordDeviceAndAlertIfNew({
      req,
      email: account.email,
      displayName: account.displayName,
      device,
    });

    logSecurityEvent({
      severity: 'info',
      eventType: assignedRole === 'university_admin' ? 'ADMIN_ACTIVATED' : 'TEACHER_ACTIVATED',
      actor: account.email,
      ip: req.ip || 'local',
      path: req.originalUrl,
      outcome: 'allowed',
      detail: `${assignedRole === 'university_admin' ? 'University administrator' : 'Faculty'} account ${account.email} redeemed one-time invitation code and activated for tenant ${account.universityId}.`,
    });

    const sessionToken = issueServerSessionToken({
      uid: account.uid,
      email: account.email,
      role: account.role,
      universityId: account.universityId,
    });
    setSignedSessionCookie(req, res, sessionToken);
    return res.json({
      ok: true,
      invitationId: match.id,
      sessionToken,
      user: {
        uid: account.uid,
        email: account.email,
        displayName: account.displayName,
        role: account.role,
        universityId: account.universityId,
      },
      newDeviceDetected: deviceResult.newDeviceDetected,
      confirmationEmailSent: deviceResult.confirmationEmailSent,
      emailDispatch: deviceResult.emailDispatch,
      device: deviceResult.device,
    });
  });

  // Controlled Onboarding: Time-Limited Student Activation Token & Revocation
  app.post('/api/auth/student-activation', async (req, res) => {
    const { action = 'issue', uid, universityId, universityName, universityCode, email, displayName } = req.body || {};
    const cleanEmailHint = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const existingHint = cleanEmailHint ? studentActivationStore.get(cleanEmailHint) : undefined;
    const acctHint = cleanEmailHint ? authAccountStore.get(cleanEmailHint) : undefined;
    const existingRecordUni = existingHint?.universityId || acctHint?.universityId;
    const requestedUniId = typeof universityId === 'string' && universityId.trim() ? universityId.trim() : undefined;
    const targetUniId = existingRecordUni || requestedUniId;
    const session = await requireAdminAccess(req, res, ['super_admin', 'university_admin'], targetUniId);
    if (!session) return;

    if (action !== 'issue' && action !== 'revoke') {
      return res.status(400).json({ error: 'Action must be "issue" or "revoke".' });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'A valid student email address is required.' });
    }
    const cleanEmail = stripCrLf(email).toLowerCase();

    if (action === 'revoke') {
      const existing = studentActivationStore.get(cleanEmail);
      const acct = authAccountStore.get(cleanEmail);
      const recordUni = existing?.universityId || acct?.universityId;
      if (recordUni && session.role !== 'super_admin' && recordUni !== session.universityId) {
        return res.status(403).json({ error: '403 Forbidden: Cannot revoke student activation from another university.' });
      }
      if (existing) {
        existing.revoked = true;
        if (existing.tokenHash) {
          redeemedTokenHashes.add(existing.tokenHash);
        }
      }
      if (acct) acct.activationStatus = 'revoked';
      savePersistedAuthState();
      if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully) {
        await saveAuthSnapshotToDb(buildAuthSnapshotForDb());
      }
      return res.json({ ok: true, email: cleanEmail, activationStatus: 'revoked' });
    }

    if (existingRecordUni && session.role !== 'super_admin' && existingRecordUni !== session.universityId) {
      return res.status(403).json({ error: '403 Forbidden: Cannot modify a student account belonging to another university.' });
    }
    if (requestedUniId && session.role !== 'super_admin' && requestedUniId !== session.universityId) {
      return res.status(403).json({ error: '403 Forbidden: Cannot issue activation tokens for another university.' });
    }

    const isCreateMode = req.body?.mode === 'create';
    const studentRoleCheck = enforceSingleRoleOnServer(cleanEmail, 'student', !isCreateMode);
    if (!studentRoleCheck.ok) {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'ROLE_CONFLICT_BLOCKED',
        actor: `${session.role}:${session.email}`,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: `Blocked student activation issue for ${cleanEmail}: already bound to ${studentRoleCheck.existingRole}.`,
      });
      return res.status(studentRoleCheck.status).json({ error: studentRoleCheck.error });
    }

    const resolvedUniId =
      requestedUniId || existingRecordUni || (session.role === 'super_admin' ? '' : session.universityId);
    if (!resolvedUniId) {
      return res.status(400).json({ error: 'universityId is required when issuing a student activation token.' });
    }
    const oneTimeToken = generateSecureCode('ACT');
    const tokenHash = sha256Hex(oneTimeToken);
    const tokenMask = `${oneTimeToken.slice(0, 8)}-••••`;
    const expiresAtMs = Date.now() + 48 * 3600 * 1000;
    const cleanName = typeof displayName === 'string' && displayName.trim() ? stripCrLf(displayName).slice(0, 120) : cleanEmail;
    const cleanUniLabel =
      typeof universityName === 'string' && universityName.trim()
        ? stripCrLf(universityName).slice(0, 140)
        : resolvedUniId;
    const cleanUniCode =
      typeof universityCode === 'string' && universityCode.trim() ? stripCrLf(universityCode).slice(0, 24) : cleanUniLabel;
    const expiresAtIso = new Date(expiresAtMs).toISOString();
    const expiresAtEmail = expiresAtIso.slice(0, 16).replace('T', ' ');

    studentActivationStore.set(cleanEmail, {
      uid: typeof uid === 'string' && uid.trim() ? uid.trim() : `usr_st_${Date.now().toString(36)}`,
      universityId: resolvedUniId,
      email: cleanEmail,
      displayName: cleanName,
      tokenHash,
      tokenMask,
      expiresAtMs,
      usedAtMs: null,
      revoked: false,
    });
    savePersistedAuthState();

    const emailDispatch = await dispatchSystemEmailPayload(
      cleanEmail,
      `AutoQuiz Pro Student Portal Activation — ${cleanUniCode}`,
      [
        `Hello ${cleanName},`,
        '',
        `Your student account at ${cleanUniLabel} is ready on AutoQuiz Pro.`,
        '',
        'To activate your portal and set your password:',
        '1. Open AutoQuiz Pro and click Sign In.',
        '2. Select the "Student Activation" tab.',
        `3. Enter your email (${cleanEmail}) and the one-time activation code below.`,
        '',
        `Activation Code: ${oneTimeToken}`,
        `Expires: ${expiresAtEmail} UTC`,
        '',
        'Regards,',
        'AutoQuiz Pro Team',
      ].join('\n')
    );

    return res.json({
      ok: true,
      email: cleanEmail,
      tokenMask,
      expiresAt: expiresAtIso,
      oneTimeToken,
      emailDispatch,
    });
  });

  app.post('/api/auth/student-activation/complete', async (req, res) => {
    const { email, token, newPassword, device } = req.body || {};
    if (!isValidEmail(email) || !isCleanText(token, 4, 64)) {
      return res.status(400).json({ error: 'Valid student email and activation token are required.' });
    }
    const cleanEmail = email.trim().toLowerCase();
    const cleanToken = token.trim().toUpperCase();
    const rateKey = `st:${cleanEmail || 'anon'}:${req.ip || 'local'}`;

    if (!checkRateLimit(rateKey)) {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'AUTH_RATE_LIMITED',
        actor: cleanEmail || 'anonymous',
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: 'Student activation exceeded retry limit.',
      });
      return res.status(429).json({
        error: 'Too many failed activation attempts. Please wait 15 minutes before retrying.',
      });
    }

    const record = studentActivationStore.get(cleanEmail);
    const submittedTokenHash = sha256Hex(cleanToken);
    if (
      !record ||
      record.revoked ||
      record.usedAtMs ||
      redeemedTokenHashes.has(submittedTokenHash) ||
      redeemedTokenHashes.has(record.tokenHash) ||
      Date.now() > record.expiresAtMs ||
      !timingSafeHexEqual(submittedTokenHash, record.tokenHash)
    ) {
      recordFailedAuthAttempt(rateKey);
      logSecurityEvent({
        severity: 'warning',
        eventType: 'STUDENT_ACTIVATION_FAILED',
        actor: cleanEmail,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'failed',
        detail: 'Invalid or expired student activation token submitted.',
      });
      return res.status(401).json({ error: 'Invalid or expired activation credentials.' });
    }

    const studentCompleteRoleCheck = enforceSingleRoleOnServer(cleanEmail, 'student', true);
    if (!studentCompleteRoleCheck.ok) {
      return res.status(studentCompleteRoleCheck.status).json({ error: studentCompleteRoleCheck.error });
    }

    if (!isStrongPassword(newPassword)) {
      return res.status(400).json({
        error: 'Password must be 8-128 characters and include at least one letter and one number.',
      });
    }

    if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully) {
      const claimStatus = await recordUsedHashInDb('redeemed_token', record.tokenHash);
      if (claimStatus === 'duplicate') {
        redeemedTokenHashes.add(record.tokenHash);
        return res.status(401).json({ error: 'This activation token has already been used.' });
      }
    }

    record.usedAtMs = Date.now();
    redeemedTokenHashes.add(record.tokenHash);
    redeemedTokenHashes.add(submittedTokenHash);
    clearAuthAttempts(rateKey);

    const account: StoredAuthAccount = {
      uid: record.uid,
      email: record.email,
      displayName: record.displayName,
      role: 'student',
      universityId: record.universityId,
      passwordHash: hashPasswordScrypt(newPassword),
      status: 'active',
      activationStatus: 'active',
    };
    authAccountStore.set(account.email, account);
    savePersistedAuthState();
    if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully) {
      await saveAuthSnapshotToDb(buildAuthSnapshotForDb());
    }
    if (upsertWorkspaceUserActivation({ workspaceUsers: workspaceData.users, account })) {
      persistWorkspaceData();
      if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully) {
        await saveWorkspaceToDb(workspaceData as unknown as Record<string, unknown>);
      }
    }
    void ensureSupabaseAuthUser({
      email: account.email,
      password: newPassword,
      displayName: account.displayName,
      role: account.role,
      universityId: account.universityId,
    });

    const deviceResult = await recordDeviceAndAlertIfNew({
      req,
      email: account.email,
      displayName: account.displayName,
      device,
    });

    const sessionToken = issueServerSessionToken({
      uid: account.uid,
      email: account.email,
      role: account.role,
      universityId: account.universityId,
    });
    setSignedSessionCookie(req, res, sessionToken);
    return res.json({
      ok: true,
      sessionToken,
      user: {
        uid: account.uid,
        email: account.email,
        displayName: account.displayName,
        role: account.role,
        universityId: account.universityId,
      },
      newDeviceDetected: deviceResult.newDeviceDetected,
      confirmationEmailSent: deviceResult.confirmationEmailSent,
      emailDispatch: deviceResult.emailDispatch,
      device: deviceResult.device,
    });
  });

  // Returning Activated User Email + Password Sign-In (Scrypt + TimingSafeEqual) + New Device Check
  app.post('/api/auth/login', async (req, res) => {
    const { email, password, device } = req.body || {};
    if (!isValidEmail(email) || typeof password !== 'string' || password.length === 0 || password.length > 128) {
      return res.status(400).json({ error: 'Valid institutional email and password are required.' });
    }
    const cleanEmail = email.trim().toLowerCase();
    const rateKey = `login:${cleanEmail || 'anon'}:${req.ip || 'local'}`;

    if (!checkRateLimit(rateKey)) {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'AUTH_RATE_LIMITED',
        actor: cleanEmail,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: 'Sign-in locked temporarily after repeated failed attempts.',
      });
      return res.status(429).json({
        error: 'Too many failed login attempts. Please try again in 15 minutes.',
      });
    }

    ensureAccountActivatedForEmail(cleanEmail);
    if (!authAccountStore.has(cleanEmail) && ensureWorkspaceAccountsHydrated()) {
      savePersistedAuthState();
    }
    const acct = authAccountStore.get(cleanEmail);
    if (acct && acct.status === 'active' && acct.activationStatus === 'active' && !acct.passwordHash) {
      recordFailedAuthAttempt(rateKey);
      logSecurityEvent({
        severity: 'warning',
        eventType: 'LOGIN_PASSWORD_NOT_SET',
        actor: cleanEmail,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail:
          'Blocked password login attempt on an account without a stored password hash; user must sign in with Google or reset password.',
      });
      return res.status(401).json({
        ok: false,
        code: 'password_reset_required',
        email: acct.email,
        error:
          'No password is set on this account yet. Use "Sign in with Google", "Verify with Google & Set Password", or "Forgot Password" to set one.',
      });
    }
    if (
      !acct ||
      acct.status !== 'active' ||
      acct.activationStatus !== 'active' ||
      !verifyPasswordScrypt(password, acct.passwordHash)
    ) {
      recordFailedAuthAttempt(rateKey);
      logSecurityEvent({
        severity: 'warning',
        eventType: 'LOGIN_FAILED',
        actor: cleanEmail,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'failed',
        detail: 'Invalid credentials or inactive account.',
      });
      return res.status(401).json({ error: 'Invalid credentials or inactive account.' });
    }

    clearAuthAttempts(rateKey);
    const requiresPostSignOutConfirm = consumePendingSignOutConfirm(pendingSignOutConfirmEmails, acct.email);
    if (requiresPostSignOutConfirm) {
      savePersistedDevices();
    }
    const deviceResult = await recordDeviceAndAlertIfNew({
      req,
      email: acct.email,
      displayName: acct.displayName,
      device,
      forceSendAlert: requiresPostSignOutConfirm,
      alertReason: requiresPostSignOutConfirm ? 'post_signout' : 'new_device',
    });
    logSecurityEvent({
      severity: deviceResult.newDeviceDetected || requiresPostSignOutConfirm ? 'warning' : 'info',
      eventType: requiresPostSignOutConfirm
        ? 'POST_SIGNOUT_LOGIN_CONFIRM_SENT'
        : deviceResult.newDeviceDetected
          ? 'NEW_DEVICE_LOGIN_DETECTED'
          : 'LOGIN_SUCCEEDED',
      actor: acct.email,
      ip: req.ip || 'local',
      path: req.originalUrl,
      outcome: 'allowed',
      detail: requiresPostSignOutConfirm
        ? `Authenticated after explicit Settings Sign Out (${deviceResult.device?.deviceLabel || 'unknown browser'}). Sign-in confirmation email triggered.`
        : deviceResult.newDeviceDetected
          ? `Authenticated from new device (${deviceResult.device?.deviceLabel || 'unknown browser'}). Confirmation alert triggered.`
          : `Authenticated successfully as ${acct.role}.`,
    });
    const sessionToken = issueServerSessionToken({
      uid: acct.uid,
      email: acct.email,
      role: acct.role,
      universityId: acct.universityId,
    });
    setSignedSessionCookie(req, res, sessionToken);
    return res.json({
      ok: true,
      sessionToken,
      user: {
        uid: acct.uid,
        email: acct.email,
        displayName: acct.displayName,
        role: acct.role,
        universityId: acct.universityId,
      },
      newDeviceDetected: deviceResult.newDeviceDetected,
      confirmationEmailSent: deviceResult.confirmationEmailSent,
      alertReason: deviceResult.alertReason,
      emailDispatch: deviceResult.emailDispatch,
      device: deviceResult.device,
    });
  });

  // Email-Verified Password Set / Reset for Already-Activated Active Accounts
  app.post('/api/auth/forgot-password/request', async (req, res) => {
    const { email, newPassword } = req.body || {};
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'A valid institutional email address is required.' });
    }
    const cleanEmail = stripCrLf(email).toLowerCase();
    if (
      !checkActionRateLimit(`fpw-ip:${req.ip || 'local'}`, 40, 15 * 60 * 1000) ||
      !checkActionRateLimit(`fpw-email:${cleanEmail}`, 10, 15 * 60 * 1000)
    ) {
      return res.status(429).json({
        error: 'Too many verification code requests. Please wait 15 minutes or use "Verify with Google" below.',
      });
    }
    if (!isStrongPassword(newPassword)) {
      return res.status(400).json({
        error: 'New password must be 8-128 characters and include at least one letter and one number.',
      });
    }

    if (!authAccountStore.has(cleanEmail) && ensureWorkspaceAccountsHydrated()) {
      savePersistedAuthState();
    }
    const acct = authAccountStore.get(cleanEmail);
    if (!acct || acct.activationStatus !== 'active') {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'FORGOT_PASSWORD_BLOCKED_UNACTIVATED',
        actor: cleanEmail,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: 'Rejected password reset request for an unactivated or unknown email.',
      });
      return res.status(403).json({
        error: 'Account must first be activated with an Invitation Code or Student Activation Token.',
      });
    }
    if (acct.status !== 'active') {
      return res.status(403).json({
        error: 'This account has been deactivated. Contact your Super Admin or University Admin.',
      });
    }

    const code = crypto.randomInt(100000, 1000000).toString();
    const expiresAtMs = Date.now() + 15 * 60 * 1000;
    pendingPasswordChanges.set(cleanEmail, {
      email: cleanEmail,
      displayName: acct.displayName || cleanEmail,
      codeHash: sha256Hex(code),
      pendingPasswordHash: hashPasswordScrypt(newPassword),
      expiresAtMs,
    });

    const subject = `AutoQuiz Pro — Verification Code for ${acct.displayName || 'Your Account'}`;
    const body = [
      `Hello ${acct.displayName || cleanEmail},`,
      '',
      'We received a request to set or reset your AutoQuiz Pro account password.',
      '',
      `Your 6-digit verification code is: ${code}`,
      '',
      'Enter this code on the Sign In screen within 15 minutes to activate your new password.',
      'If you did not request this change, you can safely ignore this email.',
    ].join('\n');

    const emailDispatch = await dispatchSystemEmailPayload(cleanEmail, subject, body);
    appendWorkspaceEmailLog(workspaceData.emailLogs, {
      sender: emailDispatch.sender,
      recipient: emailDispatch.recipient,
      subject: emailDispatch.subject,
      status: emailDispatch.status,
      detail: emailDispatch.detail,
      createdAt: emailDispatch.createdAt,
    });
    persistWorkspaceData();

    if (emailDispatch.status === 'failed') {
      pendingPasswordChanges.delete(cleanEmail);
      return res.status(502).json({
        error: `Could not send verification email: ${emailDispatch.detail}. Try "Verify with Google & Set Password" or "Sign in with Google" below.`,
      });
    }
    if (emailDispatch.status !== 'sent') {
      pendingPasswordChanges.delete(cleanEmail);
      return res.status(503).json({
        error: 'Email delivery is not configured on this server. Use "Verify with Google & Set Password" or "Sign in with Google" below.',
      });
    }

    logSecurityEvent({
      severity: 'info',
      eventType: 'FORGOT_PASSWORD_CODE_SENT',
      actor: cleanEmail,
      ip: req.ip || 'local',
      path: req.originalUrl,
      outcome: 'allowed',
      detail: `Dispatched 6-digit password verification code to ${acct.role} (${emailDispatch.detail}).`,
    });

    return res.json({
      ok: true,
      expiresInMinutes: 15,
      emailDispatch,
    });
  });

  app.post('/api/auth/forgot-password/complete', async (req, res) => {
    const { email, confirmationCode, device } = req.body || {};
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'A valid institutional email address is required.' });
    }
    const cleanEmail = stripCrLf(email).toLowerCase();
    const cleanCode = typeof confirmationCode === 'string' ? confirmationCode.trim() : '';
    if (!/^\d{6}$/.test(cleanCode)) {
      return res.status(400).json({ error: 'Verification code must be a 6-digit numeric code.' });
    }
    const rateKey = `fpw-verify:${cleanEmail}:${req.ip || 'local'}`;
    if (!checkRateLimit(rateKey)) {
      return res.status(429).json({
        error: 'Too many invalid verification attempts. Please wait 15 minutes before trying again.',
      });
    }

    if (!authAccountStore.has(cleanEmail) && ensureWorkspaceAccountsHydrated()) {
      savePersistedAuthState();
    }
    const acct = authAccountStore.get(cleanEmail);
    if (!acct || acct.activationStatus !== 'active' || acct.status !== 'active') {
      return res.status(403).json({
        error: 'Account is not active. First-time users must redeem an Invitation Code or Student Activation Token.',
      });
    }

    const pending = pendingPasswordChanges.get(cleanEmail);
    const confirmHash = pending ? sha256Hex(`${cleanEmail}:${pending.codeHash}:${pending.expiresAtMs}`) : '';
    if (
      !pending ||
      pending.used ||
      redeemedTokenHashes.has(confirmHash) ||
      Date.now() > pending.expiresAtMs ||
      !timingSafeHexEqual(sha256Hex(cleanCode), pending.codeHash)
    ) {
      recordFailedAuthAttempt(rateKey);
      logSecurityEvent({
        severity: 'warning',
        eventType: 'FORGOT_PASSWORD_CODE_INVALID',
        actor: cleanEmail,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'failed',
        detail: 'Invalid or expired password reset verification code.',
      });
      return res.status(401).json({ error: 'Invalid or expired verification code.' });
    }

    pending.used = true;
    pendingPasswordChanges.delete(cleanEmail);
    redeemedTokenHashes.add(confirmHash);
    if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully) {
      const claimStatus = await recordUsedHashInDb('redeemed_token', confirmHash);
      if (claimStatus === 'duplicate') {
        return res.status(401).json({ error: 'This verification code has already been used.' });
      }
    }

    clearAuthAttempts(rateKey);
    acct.passwordHash = pending.pendingPasswordHash;
    savePersistedAuthState();
    if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully) {
      await saveAuthSnapshotToDb(buildAuthSnapshotForDb());
    }

    const deviceResult = await recordDeviceAndAlertIfNew({
      req,
      email: acct.email,
      displayName: acct.displayName,
      device,
    });

    logSecurityEvent({
      severity: 'info',
      eventType: 'FORGOT_PASSWORD_COMPLETED',
      actor: acct.email,
      ip: req.ip || 'local',
      path: req.originalUrl,
      outcome: 'allowed',
      detail: `Password set via email verification for ${acct.role} account.`,
    });

    const sessionToken = issueServerSessionToken({
      uid: acct.uid,
      email: acct.email,
      role: acct.role,
      universityId: acct.universityId,
    });
    setSignedSessionCookie(req, res, sessionToken);
    return res.json({
      ok: true,
      sessionToken,
      user: {
        uid: acct.uid,
        email: acct.email,
        displayName: acct.displayName,
        role: acct.role,
        universityId: acct.universityId,
      },
      newDeviceDetected: deviceResult.newDeviceDetected,
      confirmationEmailSent: deviceResult.confirmationEmailSent,
      emailDispatch: deviceResult.emailDispatch,
      device: deviceResult.device,
    });
  });

  // Google-Verified Direct Password Setup for Already-Activated Accounts
  app.post('/api/auth/google-set-password', async (req, res) => {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({ error: '401 Unauthorized: Missing Google verification token.' });
    }
    const rateKey = `google-setpw:${req.ip || 'local'}`;
    if (!checkActionRateLimit(rateKey, 20, 15 * 60 * 1000)) {
      return res.status(429).json({ error: 'Too many requests. Please wait a few minutes and try again.' });
    }

    const fbClaims = await verifySupabaseAccessToken(token);
    if (!fbClaims || !fbClaims.emailVerified) {
      return res.status(401).json({ error: '401 Unauthorized: Google account verification failed.' });
    }
    const cleanEmail = fbClaims.email.trim().toLowerCase();

    const { newPassword, expectedEmail, device } = req.body || {};
    if (
      typeof expectedEmail === 'string' &&
      expectedEmail.trim() &&
      expectedEmail.trim().toLowerCase() !== cleanEmail
    ) {
      return res.status(403).json({
        error: `Google account (${cleanEmail}) does not match ${expectedEmail.trim().toLowerCase()}. Select the matching Google account to set its password.`,
      });
    }

    if (!isStrongPassword(newPassword)) {
      return res.status(400).json({
        error: 'New password must be 8-128 characters and include at least one letter and one number.',
      });
    }

    if (!authAccountStore.has(cleanEmail) && ensureWorkspaceAccountsHydrated()) {
      savePersistedAuthState();
    }
    let acct = authAccountStore.get(cleanEmail);
    if (!acct && cleanEmail === SUPER_ADMIN_EMAIL) {
      acct = {
        uid: fbClaims.uid || 'usr_super_admin_primary',
        email: cleanEmail,
        displayName: 'Platform Owner',
        role: 'super_admin',
        universityId: 'platform',
        passwordHash: '',
        status: 'active',
        activationStatus: 'active',
      };
      authAccountStore.set(cleanEmail, acct);
    }
    if (!acct && cleanEmail !== SUPER_ADMIN_EMAIL && getDbBackendMode() !== 'local_fallback') {
      const dbAcct = await lookupUserProfileInDb(cleanEmail);
      if (dbAcct) {
        const hydratedAcct: StoredAuthAccount = {
          uid: dbAcct.uid,
          email: dbAcct.email,
          displayName: dbAcct.displayName,
          role: dbAcct.role,
          universityId: dbAcct.universityId,
          passwordHash: '',
          status: dbAcct.status,
          activationStatus: dbAcct.activationStatus,
        };
        authAccountStore.set(cleanEmail, hydratedAcct);
        savePersistedAuthState();
        acct = hydratedAcct;
      }
    }

    if (!acct || acct.activationStatus !== 'active') {
      return res.status(403).json({
        error: 'No activated account was found for this email. Redeem an Invitation Code or Student Token first.',
      });
    }
    if (acct.status !== 'active') {
      return res.status(403).json({
        error: 'This account has been deactivated. Contact your Super Admin or University Admin.',
      });
    }

    acct.passwordHash = hashPasswordScrypt(newPassword);
    pendingPasswordChanges.delete(cleanEmail);
    savePersistedAuthState();
    if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully) {
      await saveAuthSnapshotToDb(buildAuthSnapshotForDb());
    }
    void ensureSupabaseAuthUser({
      email: acct.email,
      password: newPassword,
      displayName: acct.displayName,
      role: acct.role,
      universityId: acct.universityId,
    });

    const deviceResult = await recordDeviceAndAlertIfNew({
      req,
      email: acct.email,
      displayName: acct.displayName,
      device,
    });

    logSecurityEvent({
      severity: 'info',
      eventType: 'GOOGLE_VERIFIED_PASSWORD_SET',
      actor: acct.email,
      ip: req.ip || 'local',
      path: req.originalUrl,
      outcome: 'allowed',
      detail: `Password updated after cryptographic Google ID verification for ${acct.role} account.`,
    });

    const sessionToken = issueServerSessionToken({
      uid: acct.uid,
      email: acct.email,
      role: acct.role,
      universityId: acct.universityId,
    });
    setSignedSessionCookie(req, res, sessionToken);
    return res.json({
      ok: true,
      sessionToken,
      user: {
        uid: acct.uid,
        email: acct.email,
        displayName: acct.displayName,
        role: acct.role,
        universityId: acct.universityId,
      },
      newDeviceDetected: deviceResult.newDeviceDetected,
      confirmationEmailSent: deviceResult.confirmationEmailSent,
      emailDispatch: deviceResult.emailDispatch,
      device: deviceResult.device,
    });
  });

  // Google Sign-In Exchange & Activation Gate:
  // Verifies the Firebase ID token cryptographically, requires activation via Invitation Code or Student Token
  // before any non-Super-Admin user can access a portal, and enforces post-Sign-Out confirmation emails.
  app.post('/api/auth/google-session', async (req, res) => {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({ error: '401 Unauthorized: Missing Firebase Google ID token.' });
    }
    const rateKey = `google-session:${req.ip || 'local'}`;
    if (!checkActionRateLimit(rateKey, 30, 15 * 60 * 1000)) {
      return res.status(429).json({ error: 'Too many sign-in attempts. Please wait a few minutes and try again.' });
    }
    const fbClaims = await verifySupabaseAccessToken(token);
    if (!fbClaims || !fbClaims.emailVerified) {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'SUPABASE_SIGNIN_INVALID_TOKEN',
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: 'Rejected invalid or unverified Firebase Google ID token.',
      });
      return res.status(401).json({ error: '401 Unauthorized: Google account token is invalid or email is unverified.' });
    }

    const cleanEmail = fbClaims.email.trim().toLowerCase();
    const pendingInvites: GatePendingInvite[] = [
      ...Array.from(adminActivationStore.values()).map((rec) => ({
        email: rec.email,
        role: 'university_admin' as const,
        revoked: rec.revoked,
        used: Boolean(rec.usedAtMs),
      })),
      ...Array.from(studentActivationStore.values()).map((rec) => ({
        email: rec.email,
        role: 'student' as const,
        revoked: rec.revoked,
        used: Boolean(rec.usedAtMs),
      })),
      ...Array.from(invitationStore.values()).map((rec) => ({
        email: rec.email,
        role: rec.role,
        revoked: rec.revoked,
        used: Boolean(rec.usedAtMs),
      })),
    ];

    ensureAccountActivatedForEmail(cleanEmail);
    if (!authAccountStore.has(cleanEmail) && ensureWorkspaceAccountsHydrated()) {
      savePersistedAuthState();
    }
    let acct = authAccountStore.get(cleanEmail);
    // Persistent Supabase PostgreSQL fallback: survives server restarts, redeploys, and fresh containers.
    if (!acct && cleanEmail !== SUPER_ADMIN_EMAIL && getDbBackendMode() !== 'local_fallback') {
      const dbAcct = await lookupUserProfileInDb(cleanEmail);
      if (dbAcct) {
        const hydratedAcct: StoredAuthAccount = {
          uid: dbAcct.uid,
          email: dbAcct.email,
          displayName: dbAcct.displayName,
          role: dbAcct.role,
          universityId: dbAcct.universityId,
          passwordHash: '',
          status: dbAcct.status,
          activationStatus: dbAcct.activationStatus,
        };
        authAccountStore.set(cleanEmail, hydratedAcct);
        if (hydratedAcct.status === 'active' && hydratedAcct.activationStatus === 'active') {
          upsertWorkspaceUserActivation({ workspaceUsers: workspaceData.users, account: hydratedAcct });
          persistWorkspaceData();
        }
        savePersistedAuthState();
        acct = hydratedAcct;
        logSecurityEvent({
          severity: 'info',
          eventType: 'POSTGRES_DIRECTORY_HYDRATED',
          actor: cleanEmail,
          ip: req.ip || 'local',
          path: req.originalUrl,
          outcome: 'allowed',
          detail: `Rehydrated ${hydratedAcct.role} account from Supabase PostgreSQL user_profiles (${hydratedAcct.status}/${hydratedAcct.activationStatus}).`,
        });
      }
    }
    const clientDisplayName =
      typeof req.body?.displayName === 'string' && req.body.displayName.trim()
        ? stripCrLf(req.body.displayName).slice(0, 120)
        : undefined;

    const decision = evaluateGoogleSignInAccess({
      verifiedEmail: cleanEmail,
      verifiedUid: fbClaims.uid,
      verifiedDisplayName: clientDisplayName,
      superAdminEmail: SUPER_ADMIN_EMAIL,
      account: acct
        ? {
            uid: acct.uid,
            email: acct.email,
            displayName: acct.displayName,
            role: acct.role,
            universityId: acct.universityId,
            status: acct.status,
            activationStatus: acct.activationStatus,
          }
        : undefined,
      pendingInvites,
    });

    if (!decision.allowed) {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'GOOGLE_SIGNIN_BLOCKED',
        actor: cleanEmail,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: `Blocked Google Sign-In (${decision.code})${decision.role ? ` for role ${decision.role}` : ''}.`,
      });
      return res.status(403).json({
        ok: false,
        code: decision.code,
        role: decision.role || null,
        email: cleanEmail,
        error: decision.message,
      });
    }

    const verifiedUser = decision.user;
    const requiresPostSignOutConfirm = consumePendingSignOutConfirm(pendingSignOutConfirmEmails, verifiedUser.email);
    if (requiresPostSignOutConfirm) {
      savePersistedDevices();
    }
    const deviceResult = await recordDeviceAndAlertIfNew({
      req,
      email: verifiedUser.email,
      displayName: verifiedUser.displayName,
      device: req.body?.device,
      forceSendAlert: requiresPostSignOutConfirm,
      alertReason: requiresPostSignOutConfirm ? 'post_signout' : 'new_device',
    });

    logSecurityEvent({
      severity: deviceResult.newDeviceDetected || requiresPostSignOutConfirm ? 'warning' : 'info',
      eventType: requiresPostSignOutConfirm
        ? 'POST_SIGNOUT_LOGIN_CONFIRM_SENT'
        : deviceResult.newDeviceDetected
          ? 'NEW_DEVICE_LOGIN_DETECTED'
          : 'GOOGLE_LOGIN_SUCCEEDED',
      actor: verifiedUser.email,
      ip: req.ip || 'local',
      path: req.originalUrl,
      outcome: 'allowed',
      detail: requiresPostSignOutConfirm
        ? `Google Sign-In after explicit Settings Sign Out (${deviceResult.device?.deviceLabel || 'unknown browser'}). Confirmation email triggered.`
        : `Verified Google Sign-In as ${verifiedUser.role}.`,
    });

    const sessionToken = issueServerSessionToken({
      uid: verifiedUser.uid,
      email: verifiedUser.email,
      role: verifiedUser.role,
      universityId: verifiedUser.universityId,
    });
    setSignedSessionCookie(req, res, sessionToken);

    return res.json({
      ok: true,
      sessionToken,
      user: verifiedUser,
      newDeviceDetected: deviceResult.newDeviceDetected,
      confirmationEmailSent: deviceResult.confirmationEmailSent,
      alertReason: deviceResult.alertReason,
      emailDispatch: deviceResult.emailDispatch,
      device: deviceResult.device,
    });
  });

  // Session Restore & Sliding Refresh for reloads / multi-portal navigation
  app.get('/api/auth/session', async (req, res) => {
    const resolved = await resolveVerifiedSession(req);
    if (resolved.state !== 'ok') {
      clearSignedSessionCookie(req, res);
      return res.status(200).json({
        ok: true,
        authenticated: false,
        user: null,
      });
    }

    const { session } = resolved;
    const cleanEmail = session.email.trim().toLowerCase();
    if (cleanEmail !== SUPER_ADMIN_EMAIL && !authAccountStore.has(cleanEmail) && ensureWorkspaceAccountsHydrated()) {
      savePersistedAuthState();
    }

    if (cleanEmail === SUPER_ADMIN_EMAIL) {
      const saAcct = authAccountStore.get(cleanEmail);
      const user = {
        uid: saAcct?.uid || session.uid || 'usr_super_admin_primary',
        email: cleanEmail,
        displayName: saAcct?.displayName || 'Platform Owner',
        role: 'super_admin' as const,
        universityId: 'platform',
      };
      const sessionToken = issueServerSessionToken({
        uid: user.uid,
        email: user.email,
        role: user.role,
        universityId: user.universityId,
      });
      setSignedSessionCookie(req, res, sessionToken);
      return res.json({ ok: true, authenticated: true, sessionToken, user });
    }

    const acct = authAccountStore.get(cleanEmail);
    if (!acct || acct.status !== 'active' || acct.activationStatus !== 'active') {
      clearSignedSessionCookie(req, res);
      return res.status(200).json({
        ok: true,
        authenticated: false,
        user: null,
      });
    }

    const user = {
      uid: acct.uid,
      email: acct.email,
      displayName: acct.displayName,
      role: acct.role,
      universityId: acct.universityId,
    };
    const sessionToken = issueServerSessionToken({
      uid: user.uid,
      email: user.email,
      role: user.role,
      universityId: user.universityId,
    });
    setSignedSessionCookie(req, res, sessionToken);
    return res.json({ ok: true, authenticated: true, sessionToken, user });
  });

  // Header Log Out: clears the HttpOnly session cookie without requiring email confirmation on next sign-in.
  app.post('/api/auth/logout', (req, res) => {
    clearSignedSessionCookie(req, res);
    return res.json({ ok: true });
  });

  // Explicit Settings Sign Out: marks the account so the next sign-in sends a confirmation email
  // (unlike header Log Out, which only ends the local session and lets the same user log back in with credentials).
  app.post('/api/auth/sign-out', async (req, res) => {
    const session = await requireVerifiedUser(req, res);
    if (!session) return;
    const cleanEmail = markPendingSignOutConfirm(pendingSignOutConfirmEmails, session.email);
    savePersistedDevices();
    clearSignedSessionCookie(req, res);
    logSecurityEvent({
      severity: 'info',
      eventType: 'USER_EXPLICIT_SIGN_OUT',
      actor: `${session.role}:${cleanEmail}`,
      ip: req.ip || 'local',
      path: req.originalUrl,
      outcome: 'allowed',
      detail: 'User completed full Sign Out from Settings. Next login will require email sign-in confirmation.',
    });
    return res.json({ ok: true, confirmationRequiredOnNextLogin: true });
  });

  // Multi-Browser / Device Login Check & Confirmation Email Endpoints
  app.post('/api/auth/device-check', async (req, res) => {
    const session = await requireVerifiedUser(req, res);
    if (!session) return;
    const { email, displayName, device, forceSendAlert } = req.body || {};
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'A valid user email is required for device verification.' });
    }
    const cleanEmail = stripCrLf(email).toLowerCase();
    if (session.email.toLowerCase() !== cleanEmail && session.role !== 'super_admin') {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'ACCESS_DENIED_ROLE',
        actor: `${session.role}:${session.email}`,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: `Denied device-check access for another user (${cleanEmail}).`,
      });
      return res.status(403).json({ error: '403 Forbidden: Cannot manage device alerts for another user.' });
    }
    const clientIp = req.ip || 'local';
    if (!checkActionRateLimit(`devcheck-ip:${clientIp}`, 20, 15 * 60 * 1000)) {
      return res.status(429).json({ error: 'Too many device verification requests. Please wait before trying again.' });
    }
    if (Boolean(forceSendAlert) && !checkActionRateLimit(`devalert-email:${cleanEmail}`, 4, 15 * 60 * 1000)) {
      return res.status(429).json({ error: 'Too many confirmation emails sent to this address. Please wait 15 minutes.' });
    }
    const requiresPostSignOutConfirm =
      session.email.toLowerCase() === cleanEmail &&
      consumePendingSignOutConfirm(pendingSignOutConfirmEmails, cleanEmail);
    if (requiresPostSignOutConfirm) {
      savePersistedDevices();
    }
    const cleanName = typeof displayName === 'string' && displayName.trim() ? stripCrLf(displayName).slice(0, 120) : cleanEmail;
    const result = await recordDeviceAndAlertIfNew({
      req,
      email: cleanEmail,
      displayName: cleanName,
      device,
      forceSendAlert: Boolean(forceSendAlert) || requiresPostSignOutConfirm,
      alertReason: requiresPostSignOutConfirm ? 'post_signout' : 'new_device',
    });
    if (requiresPostSignOutConfirm) {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'POST_SIGNOUT_LOGIN_CONFIRM_SENT',
        actor: cleanEmail,
        ip: clientIp,
        path: req.originalUrl,
        outcome: 'allowed',
        detail: `Post-Sign-Out verification email triggered via device-check (${result.device?.deviceLabel || 'unknown browser'}).`,
      });
    }
    return res.json({ ok: true, ...result });
  });

  app.get('/api/auth/devices', async (req, res) => {
    const session = await requireVerifiedUser(req, res);
    if (!session) return;
    if (!checkActionRateLimit(`devices-list:${req.ip || 'local'}`, 60, 15 * 60 * 1000)) {
      return res.status(429).json({ error: 'Too many device lookup requests. Please try again later.' });
    }
    const email = typeof req.query.email === 'string' ? req.query.email.trim().toLowerCase() : '';
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'A valid email query parameter is required.' });
    }
    if (session.email.toLowerCase() !== email && session.role !== 'super_admin') {
      return res.status(403).json({ error: '403 Forbidden: Cannot view another user\'s recognized devices.' });
    }
    return res.json({
      ok: true,
      devices: userDeviceStore.get(email) || [],
    });
  });

  app.post('/api/auth/devices/confirm', async (req, res) => {
    const session = await requireVerifiedUser(req, res);
    if (!session) return;
    if (!checkActionRateLimit(`devices-act:${req.ip || 'local'}`, 30, 15 * 60 * 1000)) {
      return res.status(429).json({ error: 'Too many device confirmation attempts. Please try again later.' });
    }
    const { email, deviceId } = req.body || {};
    if (!isValidEmail(email) || typeof deviceId !== 'string' || !/^[a-zA-Z0-9_-]{6,64}$/.test(deviceId.trim())) {
      return res.status(400).json({ error: 'Valid email and deviceId are required.' });
    }
    const cleanEmail = email.trim().toLowerCase();
    if (session.email.toLowerCase() !== cleanEmail && session.role !== 'super_admin') {
      return res.status(403).json({ error: '403 Forbidden: Cannot confirm devices belonging to another user.' });
    }
    const list = userDeviceStore.get(cleanEmail) || [];
    const target = list.find((d) => d.deviceId === deviceId.trim());
    if (!target) {
      return res.status(404).json({ error: 'Device record not found.' });
    }
    target.confirmed = true;
    target.revoked = false;
    target.lastSeenAt = new Date().toISOString();
    savePersistedDevices();
    logSecurityEvent({
      severity: 'info',
      eventType: 'DEVICE_CONFIRMED',
      actor: cleanEmail,
      ip: req.ip || 'local',
      path: req.originalUrl,
      outcome: 'allowed',
      detail: `Trusted device ${target.deviceId}.`,
    });
    return res.json({ ok: true, devices: list });
  });

  app.post('/api/auth/devices/revoke', async (req, res) => {
    const session = await requireVerifiedUser(req, res);
    if (!session) return;
    if (!checkActionRateLimit(`devices-act:${req.ip || 'local'}`, 30, 15 * 60 * 1000)) {
      return res.status(429).json({ error: 'Too many device revocation attempts. Please try again later.' });
    }
    const { email, deviceId } = req.body || {};
    if (!isValidEmail(email) || typeof deviceId !== 'string' || !/^[a-zA-Z0-9_-]{6,64}$/.test(deviceId.trim())) {
      return res.status(400).json({ error: 'Valid email and deviceId are required.' });
    }
    const cleanEmail = email.trim().toLowerCase();
    if (session.email.toLowerCase() !== cleanEmail && session.role !== 'super_admin') {
      return res.status(403).json({ error: '403 Forbidden: Cannot revoke devices belonging to another user.' });
    }
    const list = userDeviceStore.get(cleanEmail) || [];
    const target = list.find((d) => d.deviceId === deviceId.trim());
    if (!target) {
      return res.status(404).json({ error: 'Device record not found.' });
    }
    target.revoked = true;
    target.confirmed = false;
    savePersistedDevices();
    logSecurityEvent({
      severity: 'warning',
      eventType: 'DEVICE_REVOKED',
      actor: cleanEmail,
      ip: req.ip || 'local',
      path: req.originalUrl,
      outcome: 'allowed',
      detail: `Revoked device ${target.deviceId}.`,
    });
    return res.json({ ok: true, devices: list });
  });

  app.get('/api/auth/device-confirm', (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    const verified = verifyDeviceToken(token);
    if (!verified) {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'DEVICE_TOKEN_INVALID',
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: 'Invalid or expired email device confirmation token.',
      });
      return res
        .status(400)
        .type('html')
        .send(
          `<!doctype html><html><body style="font-family:system-ui,sans-serif;background:#f8fafc;padding:48px;text-align:center;"><div style="max-width:480px;margin:auto;background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:32px;"><h1 style="color:#b91c1c;margin:0 0 8px;">Invalid or Expired Link</h1><p style="color:#475569;font-size:14px;">This device verification link has expired or is invalid. Please sign in to AutoQuiz Pro to review your active devices.</p></div></body></html>`
        );
    }

    const list = userDeviceStore.get(verified.email) || [];
    const target = list.find((d) => d.deviceId === verified.deviceId);
    if (target) {
      if (verified.action === 'confirm') {
        target.confirmed = true;
        target.revoked = false;
      } else {
        target.revoked = true;
        target.confirmed = false;
      }
      target.lastSeenAt = new Date().toISOString();
      savePersistedDevices();
    }

    const safeEmail = escapeHtml(verified.email);
    const safeDevice = escapeHtml(target?.deviceLabel || verified.deviceId);
    const isConfirm = verified.action === 'confirm';
    logSecurityEvent({
      severity: isConfirm ? 'info' : 'warning',
      eventType: isConfirm ? 'DEVICE_CONFIRMED' : 'DEVICE_REVOKED',
      actor: verified.email,
      ip: req.ip || 'local',
      path: req.originalUrl,
      outcome: 'allowed',
      detail: `Email link ${isConfirm ? 'confirmed' : 'revoked'} device ${verified.deviceId}.`,
    });
    return res
      .status(200)
      .type('html')
      .send(
        `<!doctype html><html><body style="font-family:system-ui,sans-serif;background:#f8fafc;padding:48px;text-align:center;"><div style="max-width:500px;margin:auto;background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:32px;"><h1 style="color:${
          isConfirm ? '#047857' : '#b91c1c'
        };margin:0 0 10px;">${isConfirm ? 'Device Confirmed' : 'Device Revoked'}</h1><p style="color:#334155;font-size:14px;line-height:1.5;">${
          isConfirm
            ? `Your sign-in from <strong>${safeDevice}</strong> for <strong>${safeEmail}</strong> has been confirmed as trusted.`
            : `Access from <strong>${safeDevice}</strong> for <strong>${safeEmail}</strong> has been revoked. Please change your password immediately if you did not authorize this login.`
        }</p><a href="/" style="display:inline-block;margin-top:18px;padding:10px 20px;background:#4f46e5;color:#fff;text-decoration:none;border-radius:8px;font-weight:600;font-size:13px;">Return to AutoQuiz Pro</a></div></body></html>`
      );
  });

  // Super Admin / University Admin: Provision University Admin with One-Time Access Token & Activation Email
  app.post('/api/auth/provision-admin', async (req, res) => {
    const {
      uid,
      universityId,
      universityName,
      displayName,
      email,
    } = req.body || {};

    const cleanUniId = typeof universityId === 'string' && /^[a-zA-Z0-9_-]{2,80}$/.test(universityId.trim()) ? universityId.trim() : 'platform';
    const adminSession = await requireAdminAccess(
      req,
      res,
      ['super_admin', 'university_admin'],
      cleanUniId
    );
    if (!adminSession) return;
    if (cleanUniId === 'platform' && adminSession.role !== 'super_admin') {
      return res.status(403).json({ error: '403 Forbidden: Only Super Admin can provision platform-level administrators.' });
    }

    if (!checkActionRateLimit(`prov-admin:${req.ip || 'local'}`, 10, 15 * 60 * 1000)) {
      return res.status(429).json({ error: 'Too many administrator provisioning requests. Please try again later.' });
    }

    if (!isValidEmail(email) || !isCleanText(displayName, 2, 120)) {
      return res.status(400).json({ error: 'Valid administrator full name (2-120 chars) and email address are required.' });
    }
    const cleanEmail = stripCrLf(email).toLowerCase();
    const cleanName = stripCrLf(displayName).slice(0, 120);
    const cleanUniName =
      typeof universityName === 'string' && universityName.trim() ? stripCrLf(universityName).slice(0, 140) : cleanUniId;

    const existingAdminInvite = adminActivationStore.get(cleanEmail);
    if (
      existingAdminInvite &&
      adminSession.role !== 'super_admin' &&
      existingAdminInvite.universityId !== adminSession.universityId
    ) {
      return res.status(403).json({
        error: '403 Forbidden: Cannot re-provision an administrator belonging to another university.',
      });
    }

    const adminRoleCheck = enforceSingleRoleOnServer(cleanEmail, 'university_admin', false);
    if (!adminRoleCheck.ok) {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'ROLE_CONFLICT_BLOCKED',
        actor: `${adminSession.role}:${adminSession.email}`,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: `Blocked admin provisioning for ${cleanEmail}: already bound to ${adminRoleCheck.existingRole}.`,
      });
      return res.status(adminRoleCheck.status).json({ error: adminRoleCheck.error });
    }

    const resolvedUid =
      typeof uid === 'string' && /^[a-zA-Z0-9_-]{2,80}$/.test(uid.trim())
        ? uid.trim()
        : `usr_ua_${Date.now().toString(36)}`;

    for (const acct of authAccountStore.values()) {
      if (acct.uid === resolvedUid && acct.email !== cleanEmail) {
        return res.status(409).json({
          error: 'Specified user ID conflicts with an existing account.',
        });
      }
    }

    // Revoke any previous unused admin invitations for this email so stale codes cannot remain valid
    for (const inv of invitationStore.values()) {
      if (inv.email === cleanEmail && inv.role === 'university_admin' && !inv.usedAtMs && !inv.revoked) {
        inv.revoked = true;
      }
    }

    const oneTimeCode = generateUniqueInvitationCode();
    const tokenHash = sha256Hex(oneTimeCode);
    const tokenMask = `${oneTimeCode.slice(0, 4)}-••••`;
    const expiresAtMs = Date.now() + 48 * 3600 * 1000;

    const invId = `inv_adm_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    invitationStore.set(invId, {
      id: invId,
      universityId: cleanUniId,
      email: cleanEmail,
      displayName: cleanName,
      role: 'university_admin',
      codeHash: tokenHash,
      codeMask: tokenMask,
      expiresAtMs,
      usedAtMs: null,
      revoked: false,
      resendCount: 0,
    });

    adminActivationStore.set(cleanEmail, {
      uid: resolvedUid,
      universityId: cleanUniId,
      universityName: cleanUniName,
      email: cleanEmail,
      displayName: cleanName,
      tokenHash,
      tokenMask,
      expiresAtMs,
      usedAtMs: null,
      revoked: false,
    });

    const pendingAccount: StoredAuthAccount = {
      uid: resolvedUid,
      email: cleanEmail,
      displayName: cleanName,
      role: 'university_admin',
      universityId: cleanUniId,
      passwordHash: '',
      status: 'active',
      activationStatus: 'pending',
      isInitialUniversityAdmin: Boolean(req.body?.isInitialUniversityAdmin),
    };
    authAccountStore.set(cleanEmail, pendingAccount);
    savePersistedAuthState();
    if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully) {
      await saveAuthSnapshotToDb(buildAuthSnapshotForDb());
    }

    const expiresAtDisplay = `${new Date(expiresAtMs).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
    const emailSubject = `Your AutoQuiz Pro University Admin Invitation Code — ${cleanUniName}`;
    const emailBody = [
      `Hello ${cleanName},`,
      '',
      `You have been appointed as a University Administrator for ${cleanUniName} on AutoQuiz Pro.`,
      '',
      'To activate your account, set your password, and open your University Admin Dashboard:',
      '1. Open AutoQuiz Pro and click Sign In.',
      '2. Select the "Invitation Code" tab.',
      `3. Enter your email (${cleanEmail}), your one-time 8-character invitation code below, and set your password.`,
      '',
      `One-Time Invitation Code: ${oneTimeCode}`,
      `Expires: ${expiresAtDisplay}`,
      '',
      'This one-time invitation code can only be used once. After activation, sign in using your email and the password you set on the Email Sign In tab.',
      '',
      'Regards,',
      'AutoQuiz Pro Platform Administration',
    ].join('\n');

    const emailDispatch = await dispatchSystemEmailPayload(cleanEmail, emailSubject, emailBody);
    logSecurityEvent({
      severity: 'info',
      eventType: 'ADMIN_PROVISIONED',
      actor: cleanEmail,
      ip: req.ip || 'local',
      path: req.originalUrl,
      outcome: 'allowed',
      detail: `Provisioned pending university_admin account with one-time invitation code for tenant ${cleanUniId}.`,
    });

    return res.status(201).json({
      ok: true,
      uid: resolvedUid,
      email: cleanEmail,
      oneTimeCode,
      oneTimeToken: oneTimeCode,
      codeMask: tokenMask,
      tokenMask,
      expiresAt: new Date(expiresAtMs).toISOString(),
      emailDispatch,
    });
  });

  // Super Admin / University Admin: Rotate & Resend University Admin One-Time Invitation Code
  app.post('/api/auth/provision-admin/resend', async (req, res) => {
    const adminSession = await requireAdminAccess(req, res, ['super_admin', 'university_admin']);
    if (!adminSession) return;

    if (!checkActionRateLimit(`resend-admin:${req.ip || 'local'}`, 10, 15 * 60 * 1000)) {
      return res.status(429).json({ error: 'Too many invitation resend requests. Please try again later.' });
    }

    const { email, universityName, uid, displayName, universityId } = req.body || {};
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'A valid administrator email address is required.' });
    }
    const cleanEmail = stripCrLf(email).toLowerCase();
    if (cleanEmail === SUPER_ADMIN_EMAIL) {
      return res.status(403).json({ error: 'Cannot issue a University Admin invitation for the Super Admin email.' });
    }

    const existingAcct = authAccountStore.get(cleanEmail);
    const existingAdminInvite = adminActivationStore.get(cleanEmail);

    const hasFallbackMetadata =
      typeof universityId === 'string' && /^[a-zA-Z0-9_-]{2,80}$/.test(universityId.trim()) && universityId.trim() !== 'platform';

    const adminResendRoleCheck = enforceSingleRoleOnServer(cleanEmail, 'university_admin', true);
    if (!adminResendRoleCheck.ok) {
      return res.status(adminResendRoleCheck.status).json({ error: adminResendRoleCheck.error });
    }

    if (!existingAdminInvite && !existingAcct && !hasFallbackMetadata) {
      return res.status(404).json({
        error: 'No pending administrator invitation was found for this email address.',
      });
    }

    const targetUniId =
      existingAdminInvite?.universityId ||
      existingAcct?.universityId ||
      (hasFallbackMetadata ? (universityId as string).trim() : 'platform');

    if (targetUniId === 'platform' && adminSession.role !== 'super_admin') {
      return res.status(403).json({
        error: '403 Forbidden: Only Super Admin can manage platform-level administrator invitations.',
      });
    }

    if (adminSession.role !== 'super_admin' && targetUniId !== adminSession.universityId) {
      logSecurityEvent({
        severity: 'critical',
        eventType: 'CROSS_TENANT_BLOCKED',
        actor: `${adminSession.role}:${adminSession.email}`,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: `Blocked cross-tenant admin invitation resend for ${targetUniId}.`,
      });
      return res.status(403).json({
        error: '403 Forbidden: Cannot manage administrator invitations for another university.',
      });
    }

    if (existingAcct && existingAcct.status === 'suspended') {
      return res.status(409).json({
        error: 'This administrator account is currently deactivated. Reactivate it before resending an invitation code.',
      });
    }

    if (existingAcct && existingAcct.status === 'active' && existingAcct.activationStatus === 'active') {
      return res.status(409).json({
        error: 'This administrator account is already activated. They can sign in with their email and password.',
      });
    }

    if (existingAdminInvite && existingAdminInvite.usedAtMs) {
      return res.status(409).json({
        error: 'This administrator invitation code has already been redeemed.',
      });
    }

    const resolvedUid =
      existingAdminInvite?.uid ||
      existingAcct?.uid ||
      (typeof uid === 'string' && /^[a-zA-Z0-9_-]{2,80}$/.test(uid.trim())
        ? uid.trim()
        : `usr_ua_${Date.now().toString(36)}`);
    const resolvedName =
      existingAdminInvite?.displayName ||
      existingAcct?.displayName ||
      (isCleanText(displayName, 2, 120) ? stripCrLf(displayName).slice(0, 120) : cleanEmail.split('@')[0]);
    const resolvedUniName =
      typeof universityName === 'string' && universityName.trim()
        ? stripCrLf(universityName).slice(0, 140)
        : existingAdminInvite?.universityName || targetUniId;

    for (const inv of invitationStore.values()) {
      if (inv.email === cleanEmail && inv.role === 'university_admin' && !inv.usedAtMs && !inv.revoked) {
        inv.revoked = true;
      }
    }

    const oneTimeCode = generateUniqueInvitationCode();
    const tokenHash = sha256Hex(oneTimeCode);
    const tokenMask = `${oneTimeCode.slice(0, 4)}-••••`;
    const expiresAtMs = Date.now() + 48 * 3600 * 1000;

    const invId = `inv_adm_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    invitationStore.set(invId, {
      id: invId,
      universityId: targetUniId,
      email: cleanEmail,
      displayName: resolvedName,
      role: 'university_admin',
      codeHash: tokenHash,
      codeMask: tokenMask,
      expiresAtMs,
      usedAtMs: null,
      revoked: false,
      resendCount: 1,
    });

    adminActivationStore.set(cleanEmail, {
      uid: resolvedUid,
      universityId: targetUniId,
      universityName: resolvedUniName,
      email: cleanEmail,
      displayName: resolvedName,
      tokenHash,
      tokenMask,
      expiresAtMs,
      usedAtMs: null,
      revoked: false,
    });

    if (!existingAcct) {
      authAccountStore.set(cleanEmail, {
        uid: resolvedUid,
        email: cleanEmail,
        displayName: resolvedName,
        role: 'university_admin',
        universityId: targetUniId,
        passwordHash: '',
        status: 'active',
        activationStatus: 'pending',
      });
    }
    savePersistedAuthState();
    if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully) {
      await saveAuthSnapshotToDb(buildAuthSnapshotForDb());
    }

    const expiresAtDisplay = `${new Date(expiresAtMs).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
    const emailSubject = `Your AutoQuiz Pro University Admin Invitation Code — ${resolvedUniName}`;
    const emailBody = [
      `Hello ${resolvedName},`,
      '',
      `Here is your refreshed one-time University Administrator invitation code for ${resolvedUniName} on AutoQuiz Pro.`,
      '',
      'To activate your account, set your password, and open your University Admin Dashboard:',
      '1. Open AutoQuiz Pro and click Sign In.',
      '2. Select the "Invitation Code" tab.',
      `3. Enter your email (${cleanEmail}), your one-time 8-character invitation code below, and set your password.`,
      '',
      `One-Time Invitation Code: ${oneTimeCode}`,
      `Expires: ${expiresAtDisplay}`,
      '',
      'Any previous unused invitation code has been revoked. After activation, sign in using your email and the password you set on the Email Sign In tab.',
      '',
      'Regards,',
      'AutoQuiz Pro Platform Administration',
    ].join('\n');

    const emailDispatch = await dispatchSystemEmailPayload(cleanEmail, emailSubject, emailBody);
    logSecurityEvent({
      severity: 'info',
      eventType: 'ADMIN_INVITE_RESENT',
      actor: `${adminSession.role}:${adminSession.email}`,
      ip: req.ip || 'local',
      path: req.originalUrl,
      outcome: emailDispatch.status === 'failed' ? 'failed' : 'allowed',
      detail: `Rotated and dispatched University Admin invitation code for ${cleanEmail} (tenant ${targetUniId}, email status: ${emailDispatch.status}).`,
    });

    return res.json({
      ok: true,
      uid: resolvedUid,
      email: cleanEmail,
      oneTimeCode,
      oneTimeToken: oneTimeCode,
      codeMask: tokenMask,
      tokenMask,
      expiresAt: new Date(expiresAtMs).toISOString(),
      emailDispatch,
    });
  });

  // Super Admin / Initial University Admin: Deactivate or Reactivate a University Admin (frees/uses 1 of 5 seats)
  app.post('/api/auth/admin/status', async (req, res) => {
    const adminSession = await requireAdminAccess(req, res, ['super_admin', 'university_admin']);
    if (!adminSession) return;

    const { email, status, universityId, uid, displayName } = req.body || {};
    if (!isValidEmail(email) || (status !== 'active' && status !== 'suspended')) {
      return res.status(400).json({ error: 'Valid administrator email and status (active or suspended) are required.' });
    }
    const cleanEmail = stripCrLf(email).toLowerCase();
    if (cleanEmail === SUPER_ADMIN_EMAIL) {
      return res.status(403).json({ error: 'The platform Super Admin account cannot be deactivated.' });
    }
    if (status === 'suspended' && cleanEmail === adminSession.email.toLowerCase()) {
      return res.status(400).json({ error: 'You cannot deactivate your own active administrator account.' });
    }

    const existingAcct = authAccountStore.get(cleanEmail);
    const existingInvite = adminActivationStore.get(cleanEmail);
    if (existingAcct && existingAcct.role !== 'university_admin') {
      return res.status(409).json({
        error: `This email address is already assigned to ${formatRoleLabel(existingAcct.role)} and cannot be assigned as University Admin.`,
      });
    }
    const adminStatusRoleCheck = enforceSingleRoleOnServer(cleanEmail, 'university_admin', true);
    if (!adminStatusRoleCheck.ok) {
      return res.status(adminStatusRoleCheck.status).json({ error: adminStatusRoleCheck.error });
    }

    const requestedUniId =
      typeof universityId === 'string' && /^[a-zA-Z0-9_-]{2,80}$/.test(universityId.trim())
        ? universityId.trim()
        : undefined;
    const targetUniId = existingAcct?.universityId || existingInvite?.universityId || requestedUniId;
    if (!targetUniId || targetUniId === 'platform') {
      return res.status(400).json({ error: 'Valid universityId is required.' });
    }

    if (adminSession.role !== 'super_admin') {
      if (targetUniId !== adminSession.universityId) {
        return res.status(403).json({ error: '403 Forbidden: Cannot manage administrators from another university.' });
      }
      const actorAcct = authAccountStore.get(adminSession.email.toLowerCase());
      if (actorAcct && actorAcct.isInitialUniversityAdmin === false) {
        return res.status(403).json({
          error: '403 Forbidden: Only the Initial University Admin or Super Admin can deactivate or reactivate administrators.',
        });
      }
      if (existingAcct?.isInitialUniversityAdmin) {
        return res.status(403).json({
          error: '403 Forbidden: Only the Super Admin can deactivate or reactivate an Initial University Admin.',
        });
      }
    }

    if (status === 'active') {
      const activeForUni = Array.from(authAccountStore.values()).filter(
        (a) =>
          a.universityId === targetUniId &&
          a.role === 'university_admin' &&
          a.status === 'active' &&
          a.email !== cleanEmail
      ).length;
      if (activeForUni >= 5) {
        return res.status(409).json({
          error: 'Seat limit reached (5/5 active University Admins). Deactivate an active admin first.',
        });
      }
    }

    if (existingAcct) {
      existingAcct.status = status;
    } else {
      authAccountStore.set(cleanEmail, {
        uid:
          typeof uid === 'string' && /^[a-zA-Z0-9_-]{2,80}$/.test(uid.trim())
            ? uid.trim()
            : `usr_ua_${Date.now().toString(36)}`,
        email: cleanEmail,
        displayName: isCleanText(displayName, 2, 120) ? stripCrLf(displayName).slice(0, 120) : cleanEmail.split('@')[0],
        role: 'university_admin',
        universityId: targetUniId,
        passwordHash: '',
        status,
        activationStatus: 'pending',
      });
    }

    if (status === 'suspended') {
      if (existingInvite && !existingInvite.usedAtMs) {
        existingInvite.revoked = true;
      }
      for (const inv of invitationStore.values()) {
        if (inv.email === cleanEmail && inv.role === 'university_admin' && !inv.usedAtMs && !inv.revoked) {
          inv.revoked = true;
        }
      }
    }
    savePersistedAuthState();
    if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully) {
      await saveAuthSnapshotToDb(buildAuthSnapshotForDb());
    }

    logSecurityEvent({
      severity: status === 'suspended' ? 'warning' : 'info',
      eventType: status === 'suspended' ? 'ADMIN_DEACTIVATED' : 'ADMIN_REACTIVATED',
      actor: `${adminSession.role}:${adminSession.email}`,
      ip: req.ip || 'local',
      path: req.originalUrl,
      outcome: 'allowed',
      detail: `${status === 'suspended' ? 'Deactivated' : 'Reactivated'} University Admin ${cleanEmail} for tenant ${targetUniId}.`,
    });

    return res.json({
      ok: true,
      email: cleanEmail,
      universityId: targetUniId,
      status,
    });
  });

  // Permanent User Deletion / Reset for Admin Re-invitation
  app.post('/api/auth/admin/delete-user', async (req, res) => {
    const { email, universityId } = req.body || {};
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!isValidEmail(cleanEmail)) {
      return res.status(400).json({ error: 'A valid email address is required.' });
    }
    const cleanUniId = typeof universityId === 'string' ? universityId.trim() : '';
    const session = await requireAdminAccess(
      req,
      res,
      ['super_admin', 'university_admin'],
      cleanUniId || undefined
    );
    if (!session) return;

    if (cleanEmail === SUPER_ADMIN_EMAIL) {
      return res.status(403).json({ error: 'The platform Super Admin account cannot be deleted.' });
    }

    const targetAccount = authAccountStore.get(cleanEmail);
    const targetAdminAct = adminActivationStore.get(cleanEmail);
    const targetStudentAct = studentActivationStore.get(cleanEmail);
    const targetInvites = Array.from(invitationStore.entries()).filter(
      ([, inv]) => inv.email.trim().toLowerCase() === cleanEmail
    );
    const targetWsUsers = workspaceData.users.filter(
      (u) => typeof u.email === 'string' && u.email.trim().toLowerCase() === cleanEmail
    );

    // Enforce tenant isolation and protect Initial University Admins for non-super_admin callers
    if (session.role !== 'super_admin') {
      const targetUniIds = new Set<string>();
      if (targetAccount?.universityId) targetUniIds.add(String(targetAccount.universityId));
      if (targetAdminAct?.universityId) targetUniIds.add(String(targetAdminAct.universityId));
      if (targetStudentAct?.universityId) targetUniIds.add(String(targetStudentAct.universityId));
      for (const [, inv] of targetInvites) {
        if (inv.universityId) targetUniIds.add(String(inv.universityId));
      }
      for (const u of targetWsUsers) {
        if (typeof u.universityId === 'string' && u.universityId.trim()) {
          targetUniIds.add(u.universityId.trim());
        }
      }
      if (
        targetUniIds.size > 0 &&
        (targetUniIds.size > 1 || !targetUniIds.has(session.universityId))
      ) {
        logSecurityEvent({
          severity: 'warning',
          eventType: 'CROSS_TENANT_DELETE_BLOCKED',
          actor: `${session.role}:${session.email}`,
          ip: req.ip || 'local',
          path: req.originalUrl,
          outcome: 'blocked',
          detail: `Blocked cross-tenant deletion attempt for ${cleanEmail} from tenant ${session.universityId}.`,
        });
        return res.status(403).json({ error: 'You cannot delete users belonging to another university.' });
      }
      const isTargetInitialAdmin =
        Boolean(targetAccount?.isInitialUniversityAdmin) ||
        targetWsUsers.some((u) => Boolean(u.isInitialUniversityAdmin));
      if (isTargetInitialAdmin) {
        return res.status(403).json({ error: 'The Initial University Admin account can only be deleted by the Super Admin.' });
      }
    }

    let changed = false;
    if (authAccountStore.has(cleanEmail)) {
      authAccountStore.delete(cleanEmail);
      changed = true;
    }
    if (adminActivationStore.has(cleanEmail)) {
      adminActivationStore.delete(cleanEmail);
      changed = true;
    }
    if (studentActivationStore.has(cleanEmail)) {
      studentActivationStore.delete(cleanEmail);
      changed = true;
    }
    for (const [invId] of targetInvites) {
      invitationStore.delete(invId);
      changed = true;
    }
    const initialWsUsersLen = workspaceData.users.length;
    workspaceData.users = workspaceData.users.filter(
      (u) => typeof u.email !== 'string' || u.email.trim().toLowerCase() !== cleanEmail
    );
    if (workspaceData.users.length !== initialWsUsersLen) {
      changed = true;
    }

    if (changed) {
      savePersistedAuthState();
      persistWorkspaceData();
      if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully) {
        await deleteUserAccountFromDb(cleanEmail);
        await saveWorkspaceToDb(workspaceData as unknown as Record<string, unknown>);
      }
    } else if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully && session.role === 'super_admin') {
      await deleteUserAccountFromDb(cleanEmail);
    }

    logSecurityEvent({
      severity: 'warning',
      eventType: 'USER_PERMANENTLY_DELETED',
      actor: `${session.role}:${session.email}`,
      ip: req.ip || 'local',
      path: req.originalUrl,
      outcome: 'allowed',
      detail: `Permanently deleted user account and activation records for ${cleanEmail} to allow issuing a fresh code.`,
    });

    return res.json({
      ok: true,
      deletedEmail: cleanEmail,
      message: `User ${cleanEmail} has been permanently deleted and reset. You can now issue a new invitation or activation code.`,
    });
  });

  // University Admin One-Time Access Token Redemption & Password Setup
  app.post('/api/auth/admin-activation/complete', async (req, res) => {
    const { email, token, newPassword, device } = req.body || {};
    if (!isValidEmail(email) || !isCleanText(token, 4, 64)) {
      return res.status(400).json({ error: 'Valid administrator email and one-time access token are required.' });
    }
    const cleanEmail = email.trim().toLowerCase();
    const cleanToken = token.trim().toUpperCase();
    const rateKey = `adm:${cleanEmail || 'anon'}:${req.ip || 'local'}`;

    if (!checkRateLimit(rateKey)) {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'AUTH_RATE_LIMITED',
        actor: cleanEmail || 'anonymous',
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: 'Admin activation exceeded retry limit.',
      });
      return res.status(429).json({
        error: 'Too many failed activation attempts. Please wait 15 minutes before retrying.',
      });
    }

    const codeWithHyphen = cleanToken.includes('-')
      ? cleanToken
      : cleanToken.length === 8
      ? `${cleanToken.slice(0, 4)}-${cleanToken.slice(4)}`
      : cleanToken;
    const codeWithoutHyphen = cleanToken.replace(/-/g, '');
    const cand1 = sha256Hex(cleanToken);
    const cand2 = sha256Hex(codeWithHyphen);
    const cand3 = sha256Hex(codeWithoutHyphen);

    const record = adminActivationStore.get(cleanEmail);
    const existingAcctForAct = authAccountStore.get(cleanEmail);
    if (existingAcctForAct && existingAcctForAct.status === 'suspended') {
      return res.status(403).json({
        error: 'This administrator account has been deactivated. Contact your Super Admin or Initial Admin.',
      });
    }
    const isValidMatch =
      record &&
      !record.revoked &&
      !record.usedAtMs &&
      !redeemedTokenHashes.has(record.tokenHash) &&
      !redeemedTokenHashes.has(cand1) &&
      !redeemedTokenHashes.has(cand2) &&
      !redeemedTokenHashes.has(cand3) &&
      Date.now() <= record.expiresAtMs &&
      (timingSafeHexEqual(cand1, record.tokenHash) ||
        timingSafeHexEqual(cand2, record.tokenHash) ||
        timingSafeHexEqual(cand3, record.tokenHash));

    if (!record || !isValidMatch) {
      recordFailedAuthAttempt(rateKey);
      logSecurityEvent({
        severity: 'warning',
        eventType: 'ADMIN_ACTIVATION_FAILED',
        actor: cleanEmail,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'failed',
        detail: 'Invalid, expired, or already-used admin activation token submitted.',
      });
      return res.status(401).json({ error: 'Invalid, expired, or already-used admin access token credentials.' });
    }

    const adminCompleteRoleCheck = enforceSingleRoleOnServer(cleanEmail, 'university_admin', true);
    if (!adminCompleteRoleCheck.ok) {
      return res.status(adminCompleteRoleCheck.status).json({ error: adminCompleteRoleCheck.error });
    }

    if (!isStrongPassword(newPassword)) {
      return res.status(400).json({
        error: 'Password must be 8-128 characters and include at least one letter and one number.',
      });
    }

    if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully) {
      const claimStatus = await recordUsedHashInDb('redeemed_token', record.tokenHash);
      if (claimStatus === 'duplicate') {
        redeemedTokenHashes.add(record.tokenHash);
        return res.status(401).json({ error: 'This admin access token has already been used.' });
      }
    }

    record.usedAtMs = Date.now();
    redeemedTokenHashes.add(record.tokenHash);
    redeemedTokenHashes.add(cand1);
    redeemedTokenHashes.add(cand2);
    redeemedTokenHashes.add(cand3);
    const invMatch = Array.from(invitationStore.values()).find(
      (inv) => inv.email === cleanEmail && inv.role === 'university_admin' && !inv.usedAtMs
    );
    if (invMatch) {
      invMatch.usedAtMs = Date.now();
      if (invMatch.codeHash) {
        redeemedTokenHashes.add(invMatch.codeHash);
      }
    }
    clearAuthAttempts(rateKey);

    const account: StoredAuthAccount = {
      uid: record.uid,
      email: record.email,
      displayName: record.displayName,
      role: 'university_admin',
      universityId: record.universityId,
      passwordHash: hashPasswordScrypt(newPassword),
      status: 'active',
      activationStatus: 'active',
    };
    authAccountStore.set(account.email, account);
    savePersistedAuthState();
    if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully) {
      await saveAuthSnapshotToDb(buildAuthSnapshotForDb());
    }
    if (upsertWorkspaceUserActivation({ workspaceUsers: workspaceData.users, account })) {
      persistWorkspaceData();
      if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully) {
        await saveWorkspaceToDb(workspaceData as unknown as Record<string, unknown>);
      }
    }
    void ensureSupabaseAuthUser({
      email: account.email,
      password: newPassword,
      displayName: account.displayName,
      role: account.role,
      universityId: account.universityId,
    });

    const deviceResult = await recordDeviceAndAlertIfNew({
      req,
      email: account.email,
      displayName: account.displayName,
      device,
    });

    logSecurityEvent({
      severity: 'info',
      eventType: 'ADMIN_ACTIVATED',
      actor: account.email,
      ip: req.ip || 'local',
      path: req.originalUrl,
      outcome: 'allowed',
      detail: `University admin ${account.email} redeemed one-time access token and activated dashboard for tenant ${account.universityId}.`,
    });

    const sessionToken = issueServerSessionToken({
      uid: account.uid,
      email: account.email,
      role: account.role,
      universityId: account.universityId,
    });
    setSignedSessionCookie(req, res, sessionToken);

    return res.json({
      ok: true,
      sessionToken,
      user: {
        uid: account.uid,
        email: account.email,
        displayName: account.displayName,
        role: account.role,
        universityId: account.universityId,
      },
      newDeviceDetected: deviceResult.newDeviceDetected,
      confirmationEmailSent: deviceResult.confirmationEmailSent,
      emailDispatch: deviceResult.emailDispatch,
      device: deviceResult.device,
    });
  });

  // Super Admin First-Run Password Setup (after verified Google Sign-In as SUPER_ADMIN_EMAIL)
  app.get('/api/auth/super-admin/password-status', async (req, res) => {
    const session = await requireVerifiedUser(req, res);
    if (!session) return;
    if (session.email.toLowerCase() !== SUPER_ADMIN_EMAIL || session.role !== 'super_admin') {
      return res.status(403).json({ error: '403 Forbidden: Restricted to the primary Super Admin account.' });
    }
    const acct = authAccountStore.get(SUPER_ADMIN_EMAIL);
    return res.json({
      ok: true,
      email: SUPER_ADMIN_EMAIL,
      needsInitialPassword: !acct || !acct.passwordHash,
    });
  });

  app.post('/api/auth/super-admin/set-initial-password', async (req, res) => {
    const session = await requireVerifiedUser(req, res);
    if (!session) return;
    if (session.email.toLowerCase() !== SUPER_ADMIN_EMAIL || session.role !== 'super_admin') {
      logSecurityEvent({
        severity: 'critical',
        eventType: 'PRIVILEGE_ESCALATION_BLOCKED',
        actor: `${session.role}:${session.email}`,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: 'Blocked unauthorized attempt to set initial Super Admin password.',
      });
      return res.status(403).json({ error: '403 Forbidden: Only the verified primary Super Admin can set this password.' });
    }
    if (!checkActionRateLimit(`sa-initpw:${req.ip || 'local'}`, 10, 15 * 60 * 1000)) {
      return res.status(429).json({ error: 'Too many requests. Please wait before trying again.' });
    }
    const existing = authAccountStore.get(SUPER_ADMIN_EMAIL);
    if (existing && existing.passwordHash) {
      return res.status(409).json({
        error: 'Initial Super Admin password is already set. Use Settings -> Change Password to update it.',
      });
    }
    const { newPassword, displayName } = req.body || {};
    if (!isStrongPassword(newPassword)) {
      return res.status(400).json({
        error: 'Password must be 8-128 characters and include at least one letter and one number.',
      });
    }
    const superAdminAccount: StoredAuthAccount = {
      uid: existing?.uid || session.uid || 'usr_super_admin_primary',
      email: SUPER_ADMIN_EMAIL,
      displayName:
        existing?.displayName ||
        (typeof displayName === 'string' && displayName.trim() ? stripCrLf(displayName).slice(0, 120) : 'Platform Owner'),
      role: 'super_admin',
      universityId: 'platform',
      passwordHash: hashPasswordScrypt(newPassword),
      status: 'active',
      activationStatus: 'active',
    };
    authAccountStore.set(SUPER_ADMIN_EMAIL, superAdminAccount);
    savePersistedAuthState();

    const sessionToken = issueServerSessionToken({
      uid: superAdminAccount.uid,
      email: superAdminAccount.email,
      role: 'super_admin',
      universityId: 'platform',
    });
    setSignedSessionCookie(req, res, sessionToken);
    logSecurityEvent({
      severity: 'info',
      eventType: 'SUPER_ADMIN_INITIAL_PASSWORD_SET',
      actor: SUPER_ADMIN_EMAIL,
      ip: req.ip || 'local',
      path: req.originalUrl,
      outcome: 'allowed',
      detail: 'Primary Super Admin set initial password after verified Google Sign-In.',
    });
    return res.json({
      ok: true,
      sessionToken,
      user: {
        uid: superAdminAccount.uid,
        email: superAdminAccount.email,
        displayName: superAdminAccount.displayName,
        role: 'super_admin',
        universityId: 'platform',
      },
    });
  });

  // Request Password Change with Email Confirmation Code (All Roles — Authenticated Owner or Super Admin)
  app.post('/api/auth/request-password-change', async (req, res) => {
    const session = await requireVerifiedUser(req, res);
    if (!session) return;
    if (!checkActionRateLimit(`pwreq-ip:${req.ip || 'local'}`, 10, 15 * 60 * 1000)) {
      return res.status(429).json({ error: 'Too many password change requests. Please wait 15 minutes.' });
    }
    const { email, newPassword, displayName } = req.body || {};
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'A valid account email is required to send confirmation.' });
    }
    const cleanEmail = stripCrLf(email).toLowerCase();
    if (session.email.toLowerCase() !== cleanEmail && session.role !== 'super_admin') {
      logSecurityEvent({
        severity: 'critical',
        eventType: 'PRIVILEGE_ESCALATION_BLOCKED',
        actor: `${session.role}:${session.email}`,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: `Blocked password-change request targeting another account (${cleanEmail}).`,
      });
      return res.status(403).json({ error: '403 Forbidden: You can only request password changes for your own account.' });
    }
    if (!checkActionRateLimit(`pwreq-email:${cleanEmail}`, 4, 15 * 60 * 1000)) {
      return res.status(429).json({ error: 'Too many verification codes requested for this email. Please wait 15 minutes.' });
    }
    const cleanName = typeof displayName === 'string' && displayName.trim() ? stripCrLf(displayName).slice(0, 120) : cleanEmail;
    if (!isStrongPassword(newPassword)) {
      return res.status(400).json({
        error: 'New password must be 8-128 characters and include at least one letter and one number.',
      });
    }

    const code = crypto.randomInt(100000, 1000000).toString();
    const expiresAtMs = Date.now() + 15 * 60 * 1000;

    pendingPasswordChanges.set(cleanEmail, {
      email: cleanEmail,
      displayName: cleanName,
      codeHash: sha256Hex(code),
      pendingPasswordHash: hashPasswordScrypt(newPassword),
      expiresAtMs,
    });

    const subject = 'Confirm Your AutoQuiz Pro Password Change';
    const body = [
      `Hello ${cleanName},`,
      '',
      'We received a request to change your AutoQuiz Pro account password.',
      '',
      `Your email confirmation code is: ${code}`,
      '',
      'Enter this 6-digit code in your Settings -> Change Password section within 15 minutes to confirm and apply your new password.',
      'If you did not request this password change, please ignore this email.',
    ].join('\n');

    const emailDispatch = await dispatchSystemEmailPayload(cleanEmail, subject, body);

    return res.json({
      ok: true,
      expiresInMinutes: 15,
      emailDispatch,
      previewVerificationCode:
        process.env.NODE_ENV !== 'production' && emailDispatch.status !== 'sent' ? code : undefined,
    });
  });

  // Confirm Email Code & Commit Password Change
  app.post('/api/auth/confirm-password-change', async (req, res) => {
    const session = await requireVerifiedUser(req, res);
    if (!session) return;
    const { email, confirmationCode, role, universityId, displayName } = req.body || {};
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'A valid account email is required.' });
    }
    const cleanEmail = email.trim().toLowerCase();
    if (session.email.toLowerCase() !== cleanEmail && session.role !== 'super_admin') {
      logSecurityEvent({
        severity: 'critical',
        eventType: 'PRIVILEGE_ESCALATION_BLOCKED',
        actor: `${session.role}:${session.email}`,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: `Blocked password-change confirmation targeting another account (${cleanEmail}).`,
      });
      return res.status(403).json({ error: '403 Forbidden: You can only confirm password changes for your own account.' });
    }
    const cleanCode = typeof confirmationCode === 'string' ? confirmationCode.trim() : '';
    if (!/^\d{6}$/.test(cleanCode)) {
      return res.status(400).json({ error: 'Confirmation code must be a 6-digit numeric code.' });
    }
    const rateKey = `pwchg:${cleanEmail || 'anon'}:${req.ip || 'local'}`;

    if (!checkRateLimit(rateKey)) {
      return res.status(429).json({
        error: 'Too many invalid confirmation attempts. Please wait 15 minutes before trying again.',
      });
    }

    const pending = pendingPasswordChanges.get(cleanEmail);
    const confirmHash = pending ? sha256Hex(`${cleanEmail}:${pending.codeHash}:${pending.expiresAtMs}`) : '';
    if (
      !pending ||
      pending.used ||
      redeemedTokenHashes.has(confirmHash) ||
      Date.now() > pending.expiresAtMs ||
      !timingSafeHexEqual(sha256Hex(cleanCode), pending.codeHash)
    ) {
      recordFailedAuthAttempt(rateKey);
      logSecurityEvent({
        severity: 'warning',
        eventType: 'PASSWORD_RESET_CODE_INVALID',
        actor: cleanEmail,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'failed',
        detail: 'Invalid or expired password change confirmation code.',
      });
      return res.status(401).json({ error: 'Invalid or expired email confirmation code.' });
    }

    pending.used = true;
    pendingPasswordChanges.delete(cleanEmail);
    redeemedTokenHashes.add(confirmHash);
    if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully) {
      const claimStatus = await recordUsedHashInDb('redeemed_token', confirmHash);
      if (claimStatus === 'duplicate') {
        return res.status(401).json({ error: 'This confirmation code has already been used.' });
      }
    }

    clearAuthAttempts(rateKey);

    const existing = authAccountStore.get(cleanEmail);
    // Prevent privilege escalation: preserve existing account's role & tenant; never accept privileged roles from request body
    if (!existing && (role === 'super_admin' || role === 'university_admin')) {
      logSecurityEvent({
        severity: 'critical',
        eventType: 'PRIVILEGE_ESCALATION_BLOCKED',
        actor: cleanEmail,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: `Ignored untrusted requested role "${String(role)}" during password confirmation.`,
      });
    }
    const safeRole: StoredAuthAccount['role'] = existing
      ? existing.role
      : cleanEmail === SUPER_ADMIN_EMAIL
        ? 'super_admin'
        : role === 'teacher'
          ? 'teacher'
          : 'student';
    const safeUniversityId = existing
      ? existing.universityId
      : typeof universityId === 'string' && /^[a-zA-Z0-9_-]{2,80}$/.test(universityId.trim())
        ? universityId.trim()
        : 'platform';

    authAccountStore.set(cleanEmail, {
      uid: existing?.uid || `usr_${Date.now().toString(36)}`,
      email: cleanEmail,
      displayName: existing?.displayName || pending.displayName || (typeof displayName === 'string' ? stripCrLf(displayName).slice(0, 120) : cleanEmail),
      role: safeRole,
      universityId: safeUniversityId,
      passwordHash: pending.pendingPasswordHash,
      status: existing?.status || 'active',
      activationStatus: 'active',
    });

    savePersistedAuthState();
    if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully) {
      await saveAuthSnapshotToDb(buildAuthSnapshotForDb());
    }
    logSecurityEvent({
      severity: 'info',
      eventType: 'PASSWORD_CHANGED',
      actor: cleanEmail,
      ip: req.ip || 'local',
      path: req.originalUrl,
      outcome: 'allowed',
      detail: `Password change confirmed for ${safeRole} account.`,
    });

    const emailDispatch = await dispatchSystemEmailPayload(
      cleanEmail,
      'Your AutoQuiz Pro Password Has Been Updated',
      `Hello ${pending.displayName},\n\nYour password change was confirmed via email and is now active on AutoQuiz Pro.`
    );

    return res.json({
      ok: true,
      email: cleanEmail,
      message: 'Password updated successfully after email confirmation.',
      emailDispatch,
    });
  });

  // Super Admin / University Admin: Test live Gemini API connectivity & model latency
  app.post('/api/admin/test-gemini', async (req, res) => {
    const session = await requireAdminAccess(req, res, ['super_admin', 'university_admin']);
    if (!session) return;
    const start = Date.now();
    const requestedModel = typeof req.body?.model === 'string' ? req.body.model : GEMINI_MODEL;
    const allowedModels = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'];
    const targetModel = allowedModels.includes(requestedModel) ? requestedModel : GEMINI_MODEL;

    try {
      const { text: replyText, model: usedModel } = await runGeminiInteractionWithFallback({
        preferredModel: targetModel,
        input: 'Respond with exactly: OK',
        primaryTimeoutMs: 10000,
        fallbackTimeoutMs: 15000,
      });
      res.json({
        ok: true,
        model: usedModel,
        latencyMs: Date.now() - start,
        reply: replyText.slice(0, 60),
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Gemini connectivity test failed';
      res.status(502).json({
        ok: false,
        model: targetModel,
        latencyMs: Date.now() - start,
        error: message,
      });
    }
  });

  // Super Admin: Live Integration and API Connection Verification
  app.post('/api/admin/test-integration', async (req, res) => {
    const session = await requireAdminAccess(req, res, ['super_admin']);
    if (!session) return;
    const start = Date.now();
    const { integrationId } = req.body || {};

    if (!integrationId || typeof integrationId !== 'string') {
      return res.status(400).json({ ok: false, error: 'Integration ID is required.' });
    }

    try {
      if (integrationId === 'int_gemini') {
        const { text: replyText, model: usedModel } = await runGeminiInteractionWithFallback({
          preferredModel: GEMINI_MODEL,
          input: 'Respond with exactly: OK',
          primaryTimeoutMs: 10000,
          fallbackTimeoutMs: 15000,
        });
        const latencyMs = Date.now() - start;
        return res.json({
          ok: true,
          status: 'connected',
          latencyMs,
          message: `Live Gemini connection verified (${usedModel}, ${latencyMs}ms). Output: ${replyText.slice(0, 30)}`,
          endpointOrAccount: `${usedModel} (server-managed key)`,
        });
      }

      if (integrationId === 'int_email') {
        const smtp = getSmtpTransporter();
        const webhookUrl = process.env.EMAIL_WEBHOOK_URL?.trim();
        if (smtp) {
          await smtp.transporter.verify();
          const latencyMs = Date.now() - start;
          return res.json({
            ok: true,
            status: 'connected',
            latencyMs,
            message: `Live SMTP verified (${smtp.host}:${smtp.port}, ${latencyMs}ms). Sender: ${smtp.from}.`,
            endpointOrAccount: smtp.from,
          });
        }
        const sender = 'autoquizproaigenerator2026@gmail.com';
        const latencyMs = Date.now() - start;
        if (webhookUrl) {
          let relayHost = 'configured relay';
          try {
            relayHost = new URL(webhookUrl).host;
          } catch {
            // Keep generic label
          }
          return res.json({
            ok: true,
            status: 'connected',
            latencyMs,
            message: `Email relay active (${relayHost}). Sender verified: ${sender}.`,
            endpointOrAccount: sender,
          });
        }
        return res.json({
          ok: true,
          status: 'configured',
          latencyMs,
          message: `Dispatch queue ready (${sender}). Add SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and SMTP_FROM in Secrets for live SMTP delivery.`,
          endpointOrAccount: `${sender} (SMTP Keys Pending in Secrets)`,
        });
      }

      if (integrationId === 'int_payments') {
        const stripe = getStripeClient();
        const webhookConfigured = Boolean(process.env.STRIPE_WEBHOOK_SECRET?.trim());
        const publishableConfigured = Boolean(process.env.VITE_STRIPE_PUBLISHABLE_KEY?.trim());
        const ledgerCount = billingLedgerStore.size;
        if (stripe) {
          const balance = await stripe.balance.retrieve();
          const latencyMs = Date.now() - start;
          const modeLabel = getStripeModeLabel() === 'live' ? 'Live' : 'Test';
          const availableCurrencies = (balance.available || []).map((b) => b.currency.toUpperCase()).join(', ') || 'USD';
          return res.json({
            ok: true,
            status: 'connected',
            latencyMs,
            message: `Live Stripe API verified (${modeLabel} Mode, ${latencyMs}ms). Balance currencies: ${availableCurrencies}. Webhook secret: ${
              webhookConfigured ? 'configured' : 'pending'
            }, Publishable key: ${publishableConfigured ? 'configured' : 'optional/pending'}. ${ledgerCount} ledger tx.`,
            endpointOrAccount: `Stripe ${modeLabel} Gateway (${webhookConfigured ? 'Webhook Verified' : 'Webhook Secret Pending'})`,
          });
        }
        const latencyMs = Date.now() - start;
        return res.json({
          ok: false,
          status: 'not_configured',
          latencyMs,
          error: 'STRIPE_SECRET_KEY is not configured in server Secrets.',
          message: `Billing receipt ledger ready (${ledgerCount} tx). Add STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET in Secrets to enable live Stripe Checkout.`,
          endpointOrAccount: 'Stripe Ready (Awaiting STRIPE_SECRET_KEY in Secrets)',
        });
      }

      if (integrationId === 'int_gforms') {
        const latencyMs = Date.now() - start;
        return res.json({
          ok: false,
          status: 'not_configured',
          latencyMs,
          error: 'Google Forms direct API push is not connected in this deployment.',
          message: 'Google Forms direct API export is not enabled. Use Word (.docx), PDF, or Moodle XML exports in Teacher Studio instead.',
          endpointOrAccount: 'Not connected',
        });
      }

      if (integrationId === 'int_moodle') {
        const latencyMs = Date.now() - start;
        return res.json({
          ok: true,
          status: 'configured',
          latencyMs,
          message: 'Built-in Moodle XML (.xml) question bank exporter is active in Teacher Portal (Moodle 4.x+ compatible). Live Moodle REST push requires server URL & token.',
          endpointOrAccount: 'Local Moodle XML Exporter Active',
        });
      }

      return res.status(400).json({
        ok: false,
        status: 'error',
        latencyMs: Date.now() - start,
        error: 'Unsupported integration identifier.',
        message: 'Unsupported integration identifier.',
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Connection check failed';
      return res.status(502).json({
        ok: false,
        status: 'error',
        latencyMs: Date.now() - start,
        error: message,
        message: `Connection check failed: ${message}`,
      });
    }
  });

  // System Email Dispatch / Test Email (restricted to Super Admin & University Admin)
  app.post('/api/admin/send-email', async (req, res) => {
    const session = await requireAdminAccess(req, res, ['super_admin', 'university_admin']);
    if (!session) return;
    if (!checkActionRateLimit(`admin-email:${session.email.toLowerCase()}:${req.ip || 'local'}`, 40, 15 * 60 * 1000)) {
      return res.status(429).json({ error: 'Too many email dispatch requests. Please wait before trying again.' });
    }
    const { recipient, subject, body, replyTo } = req.body || {};
    if (!isValidEmail(recipient)) {
      return res.status(400).json({ error: 'A valid recipient email address is required.' });
    }
    if (!isCleanText(subject, 1, 200)) {
      return res.status(400).json({ error: 'Email subject must be between 1 and 200 characters.' });
    }
    if (typeof body === 'string' && body.length > 20000) {
      return res.status(400).json({ error: 'Email body must not exceed 20,000 characters.' });
    }

    const result = await dispatchSystemEmailPayload(
      stripCrLf(recipient),
      stripCrLf(subject),
      typeof body === 'string' ? body : '',
      typeof replyTo === 'string' && isValidEmail(replyTo) ? { replyTo } : undefined
    );
    return res.status(result.httpStatus).json({
      sender: result.sender,
      recipient: result.recipient,
      subject: result.subject,
      status: result.status,
      detail: result.detail,
      createdAt: result.createdAt,
    });
  });

  // Super Admin: Run Live Static Security Analysis across workspace source files & rules
  app.post('/api/admin/security-scan', async (req, res) => {
    const session = await requireAdminAccess(req, res, ['super_admin']);
    if (!session) return;
    if (!checkActionRateLimit(`secscan:${req.ip || 'local'}`, 12, 15 * 60 * 1000)) {
      return res.status(429).json({
        ok: false,
        error: 'Too many security scans requested. Please wait a few minutes before re-running.',
      });
    }
    try {
      const report = runStaticSecurityAnalysis(process.cwd());
      const requestedCategory = typeof req.body?.category === 'string' ? req.body.category.trim() : '';
      const validCategories = new Set<SecurityCategoryId>([
        'secrets',
        'input_handling',
        'auth_patterns',
        'database_queries',
        'user_content',
        'sensitive_exposure',
        'security_controls',
      ]);
      if (requestedCategory && validCategories.has(requestedCategory as SecurityCategoryId)) {
        return res.json({
          ok: true,
          report: {
            ...report,
            findings: report.findings.filter((f) => f.category === requestedCategory),
          },
        });
      }
      logSecurityEvent({
        severity: report.countsBySeverity.critical > 0 ? 'warning' : 'info',
        eventType: 'STATIC_SECURITY_SCAN_RUN',
        actor: session.email,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'allowed',
        detail: `Scanned ${report.filesScanned} files — score ${report.score}/100, ${report.totalFindings} finding(s).`,
      });
      return res.json({ ok: true, report });
    } catch {
      return res.status(500).json({ ok: false, error: 'Static security scan encountered an internal error.' });
    }
  });

  // Super Admin: Tamper-Evident Server Security Event Log & Core Integrity Snapshot
  app.get('/api/admin/security-events', async (req, res) => {
    const session = await requireAdminAccess(req, res, ['super_admin']);
    if (!session) return;
    if (!checkActionRateLimit(`secevents:${req.ip || 'local'}`, 60, 15 * 60 * 1000)) {
      return res.status(429).json({ ok: false, error: 'Too many security event requests.' });
    }
    const rawLimit = Number(req.query.limit ?? 100);
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(250, Math.round(rawLimit))) : 100;
    const snapshot = getSecurityEventsSnapshot(limit);
    const coreIntegrity = computeCoreIntegritySnapshot(process.cwd());
    return res.json({ ok: true, snapshot, coreIntegrity });
  });

  app.post('/api/admin/verify-audit-chain', async (req, res) => {
    const session = await requireAdminAccess(req, res, ['super_admin']);
    if (!session) return;
    if (!checkActionRateLimit(`auditverify:${req.ip || 'local'}`, 30, 15 * 60 * 1000)) {
      return res.status(429).json({ ok: false, error: 'Too many audit verification requests.' });
    }
    const integrity = verifyAuditChainIntegrity();
    logSecurityEvent({
      severity: integrity.intact ? 'info' : 'critical',
      eventType: integrity.intact ? 'AUDIT_CHAIN_VERIFIED' : 'AUDIT_CHAIN_TAMPERED',
      actor: session.email,
      ip: req.ip || 'local',
      path: req.originalUrl,
      outcome: integrity.intact ? 'allowed' : 'blocked',
      detail: integrity.intact
        ? `Verified ${integrity.verifiedEntries} hash-chained security event(s) with intact SHA-256 links.`
        : `Integrity check detected break at sequence #${integrity.brokenAtSeq}.`,
    });
    return res.json({ ok: true, integrity });
  });

  // Super Admin Fresh-Start Reset: wipes all stored universities, users, invites, tokens, and workspace data
  // while keeping only the primary Super Admin account intact.
  app.post('/api/super-admin/reset-all-data', async (req, res) => {
    const session = await requireAdminAccess(req, res, ['super_admin']);
    if (!session) return;
    if (session.email.toLowerCase() !== SUPER_ADMIN_EMAIL) {
      return res.status(403).json({ ok: false, error: 'Only the primary Super Admin can reset the platform database.' });
    }
    const confirmation = typeof req.body?.confirmation === 'string' ? req.body.confirmation.trim() : '';
    if (confirmation !== 'RESET ALL DATA') {
      return res.status(400).json({ ok: false, error: 'Please type RESET ALL DATA to confirm.' });
    }

    const preservedSuperAdmin = authAccountStore.get(SUPER_ADMIN_EMAIL);
    authAccountStore.clear();
    if (preservedSuperAdmin) {
      authAccountStore.set(SUPER_ADMIN_EMAIL, preservedSuperAdmin);
    } else {
      authAccountStore.set(SUPER_ADMIN_EMAIL, {
        uid: session.uid || 'usr_super_admin_primary',
        email: SUPER_ADMIN_EMAIL,
        displayName: 'Platform Owner',
        role: 'super_admin',
        universityId: 'platform',
        passwordHash: '',
        status: 'active',
        activationStatus: 'active',
      });
    }
    invitationStore.clear();
    studentActivationStore.clear();
    adminActivationStore.clear();
    usedInvitationCodeHashes.clear();
    redeemedTokenHashes.clear();
    processedWebhookIds.clear();
    pendingPasswordChanges.clear();
    tenantPlanStore.clear();
    tenantRoleAiLimits.clear();
    tenantUserAiLimitOverrides.clear();
    userDeviceStore.clear();
    pendingSignOutConfirmEmails.clear();
    workspaceData = createEmptyWorkspaceData();

    await resetAllDbTables(SUPER_ADMIN_EMAIL);
    dbHydratedSuccessfully = true;
    savePersistedAuthState();
    savePersistedDevices();
    persistWorkspaceData();
    if (getDbBackendMode() !== 'local_fallback') {
      await Promise.allSettled([
        saveAuthSnapshotToDb(buildAuthSnapshotForDb()),
        saveDevicesSnapshotToDb(buildDevicesSnapshotForDb()),
        saveWorkspaceToDb(workspaceData as unknown as Record<string, unknown>),
      ]);
    }

    logSecurityEvent({
      severity: 'warning',
      eventType: 'PLATFORM_DATABASE_RESET',
      actor: session.email,
      ip: req.ip || 'local',
      path: req.originalUrl,
      outcome: 'allowed',
      detail: 'Primary Super Admin executed a fresh-start platform database reset.',
    });

    return res.json({ ok: true, message: 'All previous server data has been removed.' });
  });

  // Authenticated Workspace Persistence (survives logout, sign-out, browser refresh, and server restart for ALL roles)
  app.get('/api/workspace/state', async (req, res) => {
    const session = await requireVerifiedUser(req, res);
    if (!session) return;
    const response = buildWorkspaceResponseForSession(workspaceData, {
      uid: session.uid,
      email: session.email,
      role: session.role,
      universityId: session.universityId,
    });
    return res.json({ ok: true, ...response });
  });

  app.post('/api/workspace/sync', async (req, res) => {
    const session = await requireVerifiedUser(req, res);
    if (!session) return;
    if (!checkActionRateLimit(`ws-sync:${session.email.toLowerCase()}`, 180, 60 * 1000)) {
      return res.status(429).json({ ok: false, error: 'Too many workspace sync requests. Please slow down.' });
    }
    const payload = (req.body || {}) as WorkspaceSyncPayload;
    const result = mergeWorkspaceSync(workspaceData, payload, {
      uid: session.uid,
      email: session.email,
      role: session.role,
      universityId: session.universityId,
    });
    if (result.changed) {
      persistWorkspaceData();
      let authChanged = false;
      if (Array.isArray(payload?.collections?.universities)) {
        hydrateTenantPlansFromWorkspace(tenantPlanStore, workspaceData.universities);
        authChanged = true;
      }
      if (Array.isArray(payload?.collections?.users) && ensureWorkspaceAccountsHydrated()) {
        authChanged = true;
      }
      if (authChanged) {
        savePersistedAuthState();
      }
      if (getDbBackendMode() !== 'local_fallback' && dbHydratedSuccessfully) {
        const dbWrites: Array<Promise<unknown>> = [
          saveWorkspaceToDb(workspaceData as unknown as Record<string, unknown>),
        ];
        if (authChanged) {
          dbWrites.push(saveAuthSnapshotToDb(buildAuthSnapshotForDb()));
        }
        await Promise.allSettled(dbWrites);
      }
    }
    return res.json({
      ok: true,
      changed: result.changed,
      appliedCount: result.appliedCount,
      version: workspaceData.version,
      updatedAt: workspaceData.updatedAt,
    });
  });

  // Role-Locked Pre-Upload Security Scan (Super Admin, University Admin, Teacher; 403 for Students)
  app.post('/api/uploads/security-scan', async (req, res) => {
    const session = await requireAdminAccess(req, res, ['super_admin', 'university_admin', 'teacher']);
    if (!session) return;

    const { fileName, mimeType, kind = 'lecture', contentBase64 } = req.body || {};
    const validKinds: UploadScanKind[] = ['spreadsheet', 'lecture', 'image', 'pdf'];
    const safeKind: UploadScanKind = validKinds.includes(kind) ? kind : 'lecture';
    if (typeof fileName !== 'string' || !fileName.trim()) {
      return res.status(400).json({ ok: false, error: 'fileName is required.' });
    }
    if (typeof contentBase64 !== 'string' || !contentBase64.trim()) {
      return res.status(400).json({ ok: false, error: 'contentBase64 is required.' });
    }
    const cleanB64 = contentBase64.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
    if (cleanB64.length > 4 * 1024 * 1024) {
      return res.status(413).json({
        ok: false,
        blockedBySecurity: true,
        error: 'Uploaded file payload exceeds the server scan limit (2 MB raw for spreadsheets/scan requests).',
      });
    }
    const bytes = Buffer.from(cleanB64, 'base64');
    const scan = scanUploadedFileBuffer({
      fileName: stripCrLf(fileName).slice(0, 180),
      mimeType: typeof mimeType === 'string' ? mimeType.slice(0, 120) : '',
      bytes,
      kind: safeKind,
    });
    if (!scan.ok) {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'UPLOAD_SECURITY_BLOCKED',
        actor: `${session.role}:${session.email}`,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: `${scan.summary} (file: ${stripCrLf(fileName).slice(0, 80)})`,
      });
      return res.status(400).json({
        ok: false,
        blockedBySecurity: true,
        error: scan.summary,
        findings: scan.findings,
      });
    }
    return res.json({ ok: true, summary: scan.summary, findings: [] });
  });

  // Role-Locked Hardened Spreadsheet Parser (Super Admin & University Admin for grade_scale/bulk_import; Teacher allowed only for lecture_material; 403 for Students)
  app.post('/api/spreadsheets/parse', async (req, res) => {
    const requestedPurpose = typeof req.body?.purpose === 'string' ? req.body.purpose.trim() : 'grade_scale';
    const allowedRoles: Array<'super_admin' | 'university_admin' | 'teacher'> =
      requestedPurpose === 'lecture_material'
        ? ['super_admin', 'university_admin', 'teacher']
        : ['super_admin', 'university_admin'];
    const session = await requireAdminAccess(req, res, allowedRoles);
    if (!session) return;

    const { fileName, mimeType, contentBase64 } = req.body || {};
    if (typeof fileName !== 'string' || !fileName.trim()) {
      return res.status(400).json({ ok: false, error: 'Spreadsheet fileName is required.' });
    }
    if (typeof contentBase64 !== 'string' || !contentBase64.trim()) {
      return res.status(400).json({ ok: false, error: 'Spreadsheet contentBase64 is required.' });
    }
    const cleanB64 = contentBase64.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
    const maxB64Len = Math.ceil((MAX_SPREADSHEET_BYTES * 4) / 3) + 1024;
    if (cleanB64.length > maxB64Len) {
      return res.status(413).json({
        ok: false,
        error: `Spreadsheet exceeds the ${Math.round(MAX_SPREADSHEET_BYTES / (1024 * 1024))} MB maximum size limit.`,
      });
    }
    const bytes = Buffer.from(cleanB64, 'base64');
    if (bytes.length > MAX_SPREADSHEET_BYTES) {
      return res.status(413).json({
        ok: false,
        error: `Spreadsheet exceeds the ${Math.round(MAX_SPREADSHEET_BYTES / (1024 * 1024))} MB maximum size limit.`,
      });
    }

    const safeName = stripCrLf(fileName).slice(0, 180);
    const preScan = scanUploadedFileBuffer({
      fileName: safeName,
      mimeType: typeof mimeType === 'string' ? mimeType.slice(0, 120) : '',
      bytes,
      kind: 'spreadsheet',
    });
    if (!preScan.ok) {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'UPLOAD_SECURITY_BLOCKED',
        actor: `${session.role}:${session.email}`,
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: `${preScan.summary} (file: ${safeName})`,
      });
      return res.status(400).json({
        ok: false,
        blockedBySecurity: true,
        error: preScan.summary,
        findings: preScan.findings,
      });
    }

    const ext = safeName.split('.').pop()?.toLowerCase() || '';
    try {
      const sheets: Array<{ name: string; matrix: string[][]; rows: Record<string, string>[] }> = [];

      if (ext === 'csv') {
        const text = bytes.toString('utf8').replace(/^\uFEFF/, '');
        const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
        if (lines.length > MAX_SPREADSHEET_ROWS + 1) {
          return res.status(413).json({
            ok: false,
            error: `Spreadsheet exceeds the ${MAX_SPREADSHEET_ROWS}-row limit.`,
          });
        }
        const matrix = lines.map((line) =>
          line
            .split(',')
            .slice(0, MAX_SPREADSHEET_COLS)
            .map((cell) => sanitizeSpreadsheetCellValue(cell.replace(/^"|"$/g, '')))
        );
        const flatText = matrix.map((r) => r.join('\t')).join('\n');
        const cellFindings = scanTextForThreats(flatText, 'csv');
        if (cellFindings.length > 0) {
          logSecurityEvent({
            severity: 'warning',
            eventType: 'UPLOAD_SECURITY_BLOCKED',
            actor: `${session.role}:${session.email}`,
            ip: req.ip || 'local',
            path: req.originalUrl,
            outcome: 'blocked',
            detail: `Blocked CSV cell content in ${safeName}: ${cellFindings[0].message}`,
          });
          return res.status(400).json({
            ok: false,
            blockedBySecurity: true,
            error: `Upload blocked for security: ${cellFindings[0].message}`,
            findings: cellFindings,
          });
        }
        const rawHeaders = matrix[0] || [];
        const headers = rawHeaders.filter((h) => isSafeObjectKey(h));
        const rows = headers.length > 0
          ? matrix.slice(1).map((r) => safeMapRowFromHeaders(rawHeaders, r))
          : [];
        sheets.push({ name: 'Sheet1', matrix, rows });
      } else {
        const workbook = XLSX.read(bytes, {
          type: 'buffer',
          cellFormula: false,
          cellHTML: false,
          cellNF: false,
          cellStyles: false,
          sheetRows: MAX_SPREADSHEET_ROWS + 2,
        });
        if (workbook.SheetNames.length > MAX_SPREADSHEET_SHEETS) {
          return res.status(413).json({
            ok: false,
            error: `Workbook exceeds the ${MAX_SPREADSHEET_SHEETS}-sheet limit.`,
          });
        }
        for (const sheetName of workbook.SheetNames) {
          const sheet = workbook.Sheets[sheetName];
          if (!sheet) continue;
          // Strip any residual formula expressions so only resolved cell values are read
          for (const key of Object.keys(sheet)) {
            if (!isSafeObjectKey(key) || key.startsWith('!')) continue;
            const cell = sheet[key] as { f?: unknown } | undefined;
            if (cell && typeof cell === 'object' && 'f' in cell) {
              delete cell.f;
            }
          }
          const rawGrid = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
            header: 1,
            defval: '',
            raw: false,
          });
          const nonEmpty = rawGrid.filter(
            (r) => Array.isArray(r) && r.some((cell) => sanitizeSpreadsheetCellValue(cell).length > 0)
          );
          if (nonEmpty.length > MAX_SPREADSHEET_ROWS + 1) {
            return res.status(413).json({
              ok: false,
              error: `Sheet "${sheetName}" exceeds the ${MAX_SPREADSHEET_ROWS}-row limit.`,
            });
          }
          const matrix = nonEmpty.map((r) =>
            (Array.isArray(r) ? r.slice(0, MAX_SPREADSHEET_COLS) : []).map((cell) =>
              sanitizeSpreadsheetCellValue(cell)
            )
          );
          const flatText = matrix.map((r) => r.join('\t')).join('\n');
          const cellFindings = scanTextForThreats(flatText, 'spreadsheet');
          if (cellFindings.length > 0) {
            logSecurityEvent({
              severity: 'warning',
              eventType: 'UPLOAD_SECURITY_BLOCKED',
              actor: `${session.role}:${session.email}`,
              ip: req.ip || 'local',
              path: req.originalUrl,
              outcome: 'blocked',
              detail: `Blocked spreadsheet cell content in ${safeName}: ${cellFindings[0].message}`,
            });
            return res.status(400).json({
              ok: false,
              blockedBySecurity: true,
              error: `Upload blocked for security: ${cellFindings[0].message}`,
              findings: cellFindings,
            });
          }
          const rawHeaders = matrix[0] || [];
          const rows = matrix.slice(1).map((r) => safeMapRowFromHeaders(rawHeaders, r));
          sheets.push({ name: String(sheetName).slice(0, 80), matrix, rows });
        }
      }

      return res.json({ ok: true, fileName: safeName, sheets });
    } catch (err: unknown) {
      return res.status(400).json({
        ok: false,
        error: err instanceof Error ? `Failed to parse spreadsheet: ${err.message.slice(0, 160)}` : 'Failed to parse spreadsheet.',
      });
    }
  });

  // Server-Side Validation Gate for User & Administrative Actions
  app.post('/api/actions/validate', async (req, res) => {
    const resolvedSession = await resolveVerifiedSession(req);
    if (resolvedSession.state !== 'ok') {
      logSecurityEvent({
        severity: 'warning',
        eventType: resolvedSession.state === 'invalid' ? 'SESSION_TOKEN_INVALID' : 'ACCESS_DENIED_UNAUTH',
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail:
          resolvedSession.state === 'invalid'
            ? 'Rejected invalid Bearer token on action validation endpoint.'
            : 'Rejected unauthenticated request on action validation endpoint.',
      });
      return res.status(401).json({ ok: false, error: '401 Unauthorized: Valid authenticated session required.' });
    }
    if (!checkActionRateLimit(`actions-val:${req.ip || 'local'}`, 120, 15 * 60 * 1000)) {
      return res.status(429).json({ ok: false, error: 'Too many validation requests. Please slow down.' });
    }
    const {
      action,
      targetUniversityId,
      payload,
    } = req.body || {};
    const validRoles = ['super_admin', 'university_admin', 'teacher', 'student'];
    if (typeof action !== 'string' || !action.trim()) {
      return res.status(400).json({ ok: false, error: 'Action identifier is required.' });
    }
    // Derive authoritative role, universityId, and uid strictly from verified session token
    const verifiedClaims = resolvedSession.session;
    const actorRole = verifiedClaims.role;
    const actorUniversityId = verifiedClaims.universityId;
    const actorUid = verifiedClaims.uid;
    if (typeof actorRole !== 'string' || !validRoles.includes(actorRole)) {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'ACCESS_DENIED_ROLE',
        actor: typeof actorRole === 'string' ? actorRole : 'missing',
        ip: req.ip || 'local',
        path: `${req.originalUrl}:${action}`,
        outcome: 'blocked',
        detail: 'Rejected validation request with missing or unauthorized actorRole.',
      });
      return res.status(403).json({ ok: false, error: 'Unauthorized or missing actor role.' });
    }
    if (
      actorRole !== 'super_admin' &&
      actorUniversityId &&
      targetUniversityId &&
      actorUniversityId !== targetUniversityId
    ) {
      logSecurityEvent({
        severity: 'critical',
        eventType: 'CROSS_TENANT_BLOCKED',
        actor: actorRole,
        ip: req.ip || 'local',
        path: `${req.originalUrl}:${action}`,
        outcome: 'blocked',
        detail: `Denied cross-tenant action from ${String(actorUniversityId)} to ${String(targetUniversityId)}.`,
      });
      return res.status(403).json({
        ok: false,
        error: '403 Forbidden: Cross-tenant action on another institution is denied.',
      });
    }

    const denyRole = (error: string) => {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'ACCESS_DENIED_ROLE',
        actor: actorRole,
        ip: req.ip || 'local',
        path: `${req.originalUrl}:${action}`,
        outcome: 'blocked',
        detail: error,
      });
      return res.status(403).json({ ok: false, error });
    };

    const data = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
    const xssField = findXssPayloadPath(data);
    if (xssField) {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'XSS_PAYLOAD_BLOCKED',
        actor: actorRole,
        ip: req.ip || 'local',
        path: `${req.originalUrl}:${action}`,
        outcome: 'blocked',
        detail: `Rejected unsafe payload field "${xssField}".`,
      });
      return res.status(400).json({
        ok: false,
        error: `Rejected unsafe input in "${xssField}": script tags, event handlers, or executable URLs are not allowed.`,
      });
    }

    switch (action) {
      case 'register_university': {
        if (actorRole !== 'super_admin') {
          return denyRole('Only Super Admin can register institutions.');
        }
        if (!isCleanText(data.name, 2, 160) || !isCleanText(data.code, 2, 20)) {
          return res.status(400).json({ ok: false, error: 'Institution name (2-160 chars) and code (2-20 chars) are required.' });
        }
        if (!isValidEmail(data.officialEmail) || !isValidEmail(data.adminEmail)) {
          return res.status(400).json({ ok: false, error: 'Valid official university email and initial admin email are required.' });
        }
        if (!isCleanText(data.adminName, 2, 120)) {
          return res.status(400).json({ ok: false, error: 'Initial administrator full name is required.' });
        }
        if (data.website !== undefined && !isValidHttpUrl(data.website, false)) {
          return res.status(400).json({ ok: false, error: 'Institution website must be a valid http:// or https:// URL.' });
        }
        return res.json({ ok: true });
      }
      case 'create_department': {
        if (!['super_admin', 'university_admin'].includes(actorRole)) {
          return denyRole('403 Forbidden: Only administrators can create departments.');
        }
        if (!isCleanText(data.name, 2, 120)) {
          return res.status(400).json({ ok: false, error: 'Department name must be between 2 and 120 characters.' });
        }
        if (!isCleanText(data.code, 2, 20)) {
          return res.status(400).json({ ok: false, error: 'Department code must be between 2 and 20 characters.' });
        }
        return res.json({ ok: true });
      }
      case 'create_program': {
        if (!['super_admin', 'university_admin'].includes(actorRole)) {
          return denyRole('403 Forbidden: Only administrators can create academic programs.');
        }
        if (!isCleanText(data.name, 2, 140) || !isCleanText(data.code, 2, 20)) {
          return res.status(400).json({ ok: false, error: 'Program name and code are required.' });
        }
        const yrs = Number(data.durationYears);
        if (!Number.isFinite(yrs) || yrs < 1 || yrs > 8) {
          return res.status(400).json({ ok: false, error: 'Program duration must be between 1 and 8 years.' });
        }
        return res.json({ ok: true });
      }
      case 'create_course': {
        if (!['super_admin', 'university_admin'].includes(actorRole)) {
          return denyRole('403 Forbidden: Only administrators can create courses.');
        }
        if (!isCleanText(data.title, 2, 160) || !isCleanText(data.code, 2, 24)) {
          return res.status(400).json({ ok: false, error: 'Course title and code are required.' });
        }
        const credits = Number(data.creditHours);
        if (!Number.isFinite(credits) || credits < 1 || credits > 12) {
          return res.status(400).json({ ok: false, error: 'Credit hours must be between 1 and 12.' });
        }
        return res.json({ ok: true });
      }
      case 'update_university_profile': {
        if (!['super_admin', 'university_admin'].includes(actorRole)) {
          return denyRole('403 Forbidden: Only administrators can edit university settings.');
        }
        if (data.name !== undefined && !isCleanText(data.name, 2, 160)) {
          return res.status(400).json({ ok: false, error: 'University name must be between 2 and 160 characters.' });
        }
        if (data.code !== undefined) {
          const cleanCode = typeof data.code === 'string' ? data.code.trim() : '';
          if (cleanCode.length < 2 || cleanCode.length > 16 || !/^[A-Za-z0-9-]+$/.test(cleanCode)) {
            return res.status(400).json({
              ok: false,
              error: 'University short code must be 2–16 characters using only letters, numbers, or hyphens.',
            });
          }
        }
        if (data.logoText !== undefined) {
          const cleanLogo = typeof data.logoText === 'string' ? data.logoText.trim() : '';
          const isMedia =
            cleanLogo.startsWith('data:image/') || cleanLogo.startsWith('http://') || cleanLogo.startsWith('https://');
          if (isMedia) {
            if (!isSafeMediaOrHttpUrl(cleanLogo, true)) {
              return res.status(400).json({ ok: false, error: 'Invalid badge logo URL.' });
            }
          } else if (cleanLogo.length < 1 || cleanLogo.length > 16) {
            return res.status(400).json({
              ok: false,
              error: 'Badge short text must be between 1 and 16 characters.',
            });
          }
        }
        if (data.location !== undefined && (typeof data.location !== 'string' || data.location.trim().length > 160)) {
          return res.status(400).json({ ok: false, error: 'Location must be 160 characters or fewer.' });
        }
        if (data.officialEmail !== undefined && !isValidEmail(data.officialEmail)) {
          return res.status(400).json({ ok: false, error: 'A valid official university email address is required.' });
        }
        if (data.website !== undefined && !isValidHttpUrl(data.website, false)) {
          return res.status(400).json({ ok: false, error: 'University website must be a valid http:// or https:// URL.' });
        }
        if (data.logoUrl !== undefined && !isSafeMediaOrHttpUrl(data.logoUrl, true)) {
          return res.status(400).json({ ok: false, error: 'University logo must be an http(s) URL or PNG/JPEG/GIF/WebP image.' });
        }
        if (data.gradeScale !== undefined) {
          if (!Array.isArray(data.gradeScale) || data.gradeScale.length > 50) {
            return res.status(400).json({ ok: false, error: 'Grade scale must be an array of at most 50 bands.' });
          }
          for (const rawBand of data.gradeScale) {
            if (!rawBand || typeof rawBand !== 'object') {
              return res.status(400).json({ ok: false, error: 'Each grade scale entry must be an object.' });
            }
            const b = rawBand as Record<string, unknown>;
            const minP = Number(b.minPercent);
            const maxP = Number(b.maxPercent);
            if (!isCleanText(b.grade, 1, 20) || !Number.isFinite(minP) || !Number.isFinite(maxP) || minP < 0 || maxP > 100 || minP > maxP) {
              return res.status(400).json({ ok: false, error: 'Each grade band requires a label (1-20 chars) and valid 0-100 Min/Max range.' });
            }
            if (b.gpa !== undefined && b.gpa !== null && (!Number.isFinite(Number(b.gpa)) || Number(b.gpa) < 0 || Number(b.gpa) > 10)) {
              return res.status(400).json({ ok: false, error: 'GPA value must be between 0 and 10.' });
            }
            if (b.gradePoint !== undefined && b.gradePoint !== null && (!Number.isFinite(Number(b.gradePoint)) || Number(b.gradePoint) < 0 || Number(b.gradePoint) > 100)) {
              return res.status(400).json({ ok: false, error: 'Grade point value must be between 0 and 100.' });
            }
            if (b.remarks !== undefined && (typeof b.remarks !== 'string' || b.remarks.length > 80)) {
              return res.status(400).json({ ok: false, error: 'Grade remarks must be 80 characters or fewer.' });
            }
          }
        }
        if (data.gradeScaleFileName !== undefined && (typeof data.gradeScaleFileName !== 'string' || data.gradeScaleFileName.length > 160)) {
          return res.status(400).json({ ok: false, error: 'Grade scale filename must be 160 characters or fewer.' });
        }
        if (data.gradeScaleUpdatedAt !== undefined && (typeof data.gradeScaleUpdatedAt !== 'string' || data.gradeScaleUpdatedAt.length > 64)) {
          return res.status(400).json({ ok: false, error: 'Grade scale timestamp is invalid.' });
        }
        return res.json({ ok: true });
      }
      case 'update_user_profile': {
        // Users cannot change their role, permissions, tenant, or initial admin status via ordinary profile updates
        if (
          data.role !== undefined ||
          data.permissions !== undefined ||
          data.isInitialUniversityAdmin !== undefined ||
          data.universityId !== undefined
        ) {
          logSecurityEvent({
            severity: 'critical',
            eventType: 'PRIVILEGE_ESCALATION_BLOCKED',
            actor: actorRole,
            ip: req.ip || 'local',
            path: `${req.originalUrl}:${action}`,
            outcome: 'blocked',
            detail: 'Blocked attempt to modify role, permissions, or universityId through profile update.',
          });
          return res.status(403).json({
            ok: false,
            error: '403 Forbidden: Role, permissions, and university assignment cannot be changed through a profile update.',
          });
        }
        if (
          !['super_admin', 'university_admin'].includes(actorRole) &&
          (data.status !== undefined ||
            data.assignedCourseIds !== undefined ||
            data.departmentId !== undefined ||
            data.allowedDepartmentIds !== undefined)
        ) {
          logSecurityEvent({
            severity: 'warning',
            eventType: 'PRIVILEGE_ESCALATION_BLOCKED',
            actor: actorRole,
            ip: req.ip || 'local',
            path: `${req.originalUrl}:${action}`,
            outcome: 'blocked',
            detail: 'Blocked non-admin attempt to modify account status, courses, or departments.',
          });
          return res.status(403).json({
            ok: false,
            error: '403 Forbidden: Only administrators can change account status, courses, or department assignments.',
          });
        }
        if (data.displayName !== undefined && !isCleanText(data.displayName, 2, 120)) {
          return res.status(400).json({ ok: false, error: 'Full name must be between 2 and 120 characters.' });
        }
        if (data.email !== undefined) {
          if (!['super_admin', 'university_admin'].includes(actorRole)) {
            return res.status(403).json({
              ok: false,
              error: '403 Forbidden: Only administrators can change an account email address.',
            });
          }
          if (!isValidEmail(data.email)) {
            return res.status(400).json({ ok: false, error: 'A valid email address is required.' });
          }
        }
        if (data.avatarUrl !== undefined && !isSafeMediaOrHttpUrl(data.avatarUrl, true)) {
          return res.status(400).json({ ok: false, error: 'Profile photo must be an http(s) URL or PNG/JPEG/GIF/WebP image.' });
        }
        if (data.allowedDepartmentIds !== undefined) {
          if (
            !Array.isArray(data.allowedDepartmentIds) ||
            data.allowedDepartmentIds.some((id) => typeof id !== 'string' || !id.trim() || id.length > 80)
          ) {
            return res.status(400).json({ ok: false, error: 'allowedDepartmentIds must be an array of valid department IDs.' });
          }
        }
        return res.json({ ok: true });
      }
      case 'request_teacher_department': {
        if (!['teacher', 'super_admin', 'university_admin'].includes(actorRole)) {
          return denyRole('403 Forbidden: Only teachers can request additional departments.');
        }
        if (!isCleanText(data.departmentId, 2, 80)) {
          return res.status(400).json({ ok: false, error: 'A target department must be selected.' });
        }
        if (!isCleanText(data.reason, 4, 500)) {
          return res.status(400).json({ ok: false, error: 'Please provide a brief reason (4-500 characters) for cross-department access.' });
        }
        return res.json({ ok: true });
      }
      case 'review_teacher_department': {
        if (!['super_admin', 'university_admin'].includes(actorRole)) {
          return denyRole('403 Forbidden: Only administrators can approve or reject cross-department access.');
        }
        if (!isCleanText(data.departmentId, 2, 80)) {
          return res.status(400).json({ ok: false, error: 'A valid departmentId is required.' });
        }
        if (data.decision !== 'approved' && data.decision !== 'rejected') {
          return res.status(400).json({ ok: false, error: 'Decision must be "approved" or "rejected".' });
        }
        return res.json({ ok: true });
      }
      case 'create_module': {
        if (!['super_admin', 'university_admin', 'teacher'].includes(actorRole)) {
          return denyRole('403 Forbidden: Only faculty or administrators can create modules.');
        }
        if (
          actorRole === 'teacher' &&
          Array.isArray(data.assignedCourseIds) &&
          typeof data.courseId === 'string' &&
          !data.assignedCourseIds.includes(data.courseId)
        ) {
          logSecurityEvent({
            severity: 'warning',
            eventType: 'ACCESS_DENIED_COURSE',
            actor: actorRole,
            ip: req.ip || 'local',
            path: `${req.originalUrl}:${action}`,
            outcome: 'blocked',
            detail: `Blocked teacher access to unassigned course "${data.courseId}".`,
          });
          return res.status(403).json({ ok: false, error: '403 Forbidden: Teachers cannot modify courses that are not assigned to them.' });
        }
        if (!isCleanText(data.title, 2, 160)) {
          return res.status(400).json({ ok: false, error: 'Module title must be between 2 and 160 characters.' });
        }
        const threshold = Number(data.passThreshold ?? 75);
        if (!Number.isFinite(threshold) || threshold < 1 || threshold > 100) {
          return res.status(400).json({ ok: false, error: 'Module pass threshold must be between 1% and 100%.' });
        }
        return res.json({ ok: true });
      }
      case 'create_material': {
        if (!['super_admin', 'university_admin', 'teacher'].includes(actorRole)) {
          return denyRole('403 Forbidden: Only faculty or administrators can upload lecture materials.');
        }
        if (
          actorRole === 'teacher' &&
          Array.isArray(data.assignedCourseIds) &&
          typeof data.courseId === 'string' &&
          !data.assignedCourseIds.includes(data.courseId)
        ) {
          return denyRole('403 Forbidden: Teachers cannot upload materials to unassigned courses.');
        }
        if (!isCleanText(data.title, 2, 180)) {
          return res.status(400).json({ ok: false, error: 'Material title must be between 2 and 180 characters.' });
        }
        if (data.sourceUrl !== undefined && !isValidHttpUrl(data.sourceUrl, false)) {
          return res.status(400).json({ ok: false, error: 'Material link must be a valid http:// or https:// URL.' });
        }
        if (data.driveUrl !== undefined && !isValidHttpUrl(data.driveUrl, false)) {
          return res.status(400).json({ ok: false, error: 'Drive link must be a valid http:// or https:// URL.' });
        }
        return res.json({ ok: true });
      }
      case 'create_assessment': {
        if (!['super_admin', 'university_admin', 'teacher'].includes(actorRole)) {
          return denyRole('403 Forbidden: Only faculty or administrators can publish assessments.');
        }
        if (
          actorRole === 'teacher' &&
          Array.isArray(data.assignedCourseIds) &&
          typeof data.courseId === 'string' &&
          !data.assignedCourseIds.includes(data.courseId)
        ) {
          return denyRole('403 Forbidden: Teachers cannot publish assessments for unassigned courses.');
        }
        if (!isCleanText(data.title, 2, 160)) {
          return res.status(400).json({ ok: false, error: 'Assessment title must be between 2 and 160 characters.' });
        }
        const limit = Number(data.timeLimitMinutes);
        if (!Number.isFinite(limit) || limit < 1 || limit > 480) {
          return res.status(400).json({ ok: false, error: 'Assessment time limit must be between 1 and 480 minutes.' });
        }
        if (!Array.isArray(data.questionIds) || data.questionIds.length === 0) {
          return res.status(400).json({ ok: false, error: 'At least 1 question is required to create an assessment.' });
        }
        return res.json({ ok: true });
      }
      case 'save_manual_grade': {
        if (!['super_admin', 'university_admin', 'teacher'].includes(actorRole)) {
          return denyRole('403 Forbidden: Only faculty can submit manual grades.');
        }
        if (
          actorRole === 'teacher' &&
          Array.isArray(data.assignedCourseIds) &&
          typeof data.courseId === 'string' &&
          !data.assignedCourseIds.includes(data.courseId)
        ) {
          return denyRole('403 Forbidden: Teachers cannot grade submissions from unassigned courses.');
        }
        const awarded = Number(data.awardedMarks);
        const total = Number(data.totalMarks);
        if (!Number.isFinite(awarded) || !Number.isFinite(total) || total <= 0 || awarded < 0 || awarded > total) {
          return res.status(400).json({
            ok: false,
            error: `Awarded marks (${awarded}) must be between 0 and total marks (${total}).`,
          });
        }
        return res.json({ ok: true });
      }
      case 'submit_official_attempt': {
        if (!['student', 'super_admin'].includes(actorRole)) {
          return denyRole('403 Forbidden: Only enrolled students can submit official assessments.');
        }
        if (
          actorRole === 'student' &&
          actorUid &&
          typeof data.studentUid === 'string' &&
          data.studentUid.trim() &&
          data.studentUid.trim() !== actorUid
        ) {
          logSecurityEvent({
            severity: 'critical',
            eventType: 'CROSS_STUDENT_BLOCKED',
            actor: actorUid,
            ip: req.ip || 'local',
            path: `${req.originalUrl}:${action}`,
            outcome: 'blocked',
            detail: `Blocked student from submitting attempt on behalf of another student (${data.studentUid}).`,
          });
          return res.status(403).json({
            ok: false,
            error: '403 Forbidden: Students cannot submit or access another student\'s attempts.',
          });
        }
        const qIds = Array.isArray(data.questionIds)
          ? data.questionIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
          : [];
        if (qIds.length === 0) {
          return res.status(400).json({
            ok: false,
            error: 'Assessment submission must contain at least one question.',
          });
        }
        const isAutoSubmitted = isCleanText(data.autoSubmittedReason, 2, 240);
        const isTerminated = Boolean(data.terminatedByProctoring);
        const warnCount = data.warningCount !== undefined ? Number(data.warningCount) : 0;
        if (!Number.isFinite(warnCount) || warnCount < 0 || warnCount > 20) {
          return res.status(400).json({
            ok: false,
            error: 'Invalid proctoring warning count.',
          });
        }
        if (isTerminated && warnCount < 3) {
          return res.status(400).json({
            ok: false,
            error: 'Proctoring termination requires 3 critical warnings.',
          });
        }
        if (data.attemptStatus === 'terminated' && !isTerminated) {
          return res.status(403).json({
            ok: false,
            error: '403 Forbidden: Terminated attempts are locked and cannot be submitted again.',
          });
        }
        if (!isAutoSubmitted && !isTerminated) {
          const ansObj =
            data.answers && typeof data.answers === 'object'
              ? (data.answers as Record<string, unknown>)
              : {};
          const unansweredCount = qIds.filter((qid) => {
            const val = ansObj[qid];
            return typeof val !== 'string' || val.trim().length === 0;
          }).length;
          if (unansweredCount > 0) {
            return res.status(400).json({
              ok: false,
              error: `All questions must be answered before submitting an official assessment (${unansweredCount} unanswered).`,
            });
          }
        }
        return res.json({ ok: true });
      }
      case 'create_question': {
        if (!['super_admin', 'university_admin', 'teacher'].includes(actorRole)) {
          return denyRole('403 Forbidden: Only faculty can create questions.');
        }
        if (
          actorRole === 'teacher' &&
          Array.isArray(data.assignedCourseIds) &&
          typeof data.courseId === 'string' &&
          !data.assignedCourseIds.includes(data.courseId)
        ) {
          return denyRole('403 Forbidden: Teachers cannot add questions to unassigned courses.');
        }
        if (!isCleanText(data.prompt, 4, 2000)) {
          return res.status(400).json({ ok: false, error: 'Question prompt must be between 4 and 2,000 characters.' });
        }
        if (!['mcq', 'short_answer', 'coding'].includes(String(data.type || ''))) {
          return res.status(400).json({ ok: false, error: 'Invalid question type.' });
        }
        const marks = Number(data.marks ?? 5);
        if (!Number.isFinite(marks) || marks < 1 || marks > 100) {
          return res.status(400).json({ ok: false, error: 'Question marks must be between 1 and 100.' });
        }
        return res.json({ ok: true });
      }
      case 'reply_support_ticket': {
        if (data.ticketId !== undefined && !isCleanText(data.ticketId, 2, 80)) {
          return res.status(400).json({ ok: false, error: 'Invalid support ticket identifier.' });
        }
        if (data.replyText !== undefined && !isCleanText(data.replyText, 1, 2000)) {
          return res.status(400).json({ ok: false, error: 'Support reply must be between 1 and 2,000 characters.' });
        }
        if (data.status !== undefined && !['open', 'in_progress', 'resolved', 'closed'].includes(String(data.status))) {
          return res.status(400).json({ ok: false, error: 'Invalid ticket status value.' });
        }
        if (data.priority !== undefined && !['low', 'medium', 'high', 'urgent'].includes(String(data.priority))) {
          return res.status(400).json({ ok: false, error: 'Invalid ticket priority value.' });
        }
        return res.json({ ok: true });
      }
      case 'update_ai_policy': {
        if (actorRole !== 'super_admin') {
          return denyRole('403 Forbidden: Only Super Admin can update global AI policy.');
        }
        const allowedModels = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'];
        if (data.model !== undefined && !allowedModels.includes(String(data.model))) {
          return res.status(400).json({ ok: false, error: 'Unsupported AI model identifier.' });
        }
        const quota = Number(data.teacherCourseDailyQuota ?? 3);
        if (!Number.isFinite(quota) || quota < 0 || quota > 1000) {
          return res.status(400).json({ ok: false, error: 'Teacher daily course quota must be between 0 and 1,000.' });
        }
        const maxQ = Number(data.maxQuestionsPerGen ?? 20);
        if (!Number.isFinite(maxQ) || maxQ < 1 || maxQ > 100) {
          return res.status(400).json({ ok: false, error: 'Max questions per generation must be between 1 and 100.' });
        }
        return res.json({ ok: true });
      }
      case 'update_platform_settings': {
        if (actorRole !== 'super_admin') {
          return denyRole('403 Forbidden: Only Super Admin can update platform settings.');
        }
        if (data.platformName !== undefined && !isCleanText(data.platformName, 2, 120)) {
          return res.status(400).json({ ok: false, error: 'Platform name must be between 2 and 120 characters.' });
        }
        if (data.senderEmail !== undefined && !isValidEmail(data.senderEmail)) {
          return res.status(400).json({ ok: false, error: 'A valid platform sender email is required.' });
        }
        if (data.gracePeriodDays !== undefined) {
          const days = Number(data.gracePeriodDays);
          if (!Number.isFinite(days) || days < 0 || days > 90) {
            return res.status(400).json({ ok: false, error: 'Grace period must be between 0 and 90 days.' });
          }
        }
        return res.json({ ok: true });
      }
      default:
        return res.status(400).json({ ok: false, error: `Unknown validation action "${action}".` });
    }
  });

  // Short-lived, single-use server relay for Google OAuth PKCE callbacks.
  // Needed because Google COOP headers clear window.opener and browsers may partition localStorage between iframe and popup.
  type OAuthRelayEntry = {
    status: 'pending' | 'ready';
    code?: string;
    error?: string;
    clientBindingHash: string;
    expiresAtMs: number;
  };
  const OAUTH_RELAY_COOKIE = 'autoquiz_oauth_relay';
  const readOAuthRelayCookie = (req: express.Request): string | null => {
    const rawHeader = req.headers.cookie;
    if (typeof rawHeader !== 'string' || !rawHeader.trim()) return null;
    const prefix = `${OAUTH_RELAY_COOKIE}=`;
    for (const part of rawHeader.split(';')) {
      const trimmed = part.trim();
      if (trimmed.startsWith(prefix)) {
        const val = trimmed.slice(prefix.length).trim();
        return val || null;
      }
    }
    return null;
  };
  const oauthRelayStore = new Map<string, OAuthRelayEntry>();
  const OAUTH_RELAY_TTL_MS = 5 * 60 * 1000;
  const OAUTH_RELAY_MAX = 500;
  const isValidRelayId = (val: unknown): val is string =>
    typeof val === 'string' && /^[a-f0-9]{64}$/.test(val);
  const pruneOAuthRelays = () => {
    const now = Date.now();
    for (const [key, entry] of oauthRelayStore.entries()) {
      if (entry.expiresAtMs <= now) oauthRelayStore.delete(key);
    }
    while (oauthRelayStore.size >= OAUTH_RELAY_MAX) {
      const oldest = oauthRelayStore.keys().next().value;
      if (!oldest) break;
      oauthRelayStore.delete(oldest);
    }
  };

  app.post('/api/auth/oauth-relay/start', (req, res) => {
    if (!checkActionRateLimit(`oauth-relay-start:${req.ip || 'local'}`, 60, 15 * 60 * 1000)) {
      return res.status(429).json({ ok: false, error: 'Too many sign-in attempts. Please wait a moment.' });
    }
    pruneOAuthRelays();
    const relayId = crypto.randomBytes(32).toString('hex');
    const clientSecret = crypto.randomBytes(32).toString('hex');
    const clientBindingHash = crypto.createHash('sha256').update(clientSecret).digest('hex');
    oauthRelayStore.set(relayId, {
      status: 'pending',
      clientBindingHash,
      expiresAtMs: Date.now() + OAUTH_RELAY_TTL_MS,
    });
    const isHttps = isSecureCookieRequest(req);
    res.cookie(OAUTH_RELAY_COOKIE, clientSecret, {
      httpOnly: true,
      path: '/',
      maxAge: OAUTH_RELAY_TTL_MS,
      sameSite: isHttps ? 'none' : 'lax',
      secure: isHttps,
    });
    return res.json({ ok: true, relayId });
  });

  app.get('/api/auth/oauth-relay/poll', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const relayId = req.query.relay;
    if (!isValidRelayId(relayId)) {
      return res.status(400).json({ ok: false, status: 'invalid' });
    }
    const entry = oauthRelayStore.get(relayId);
    if (!entry || entry.expiresAtMs <= Date.now()) {
      oauthRelayStore.delete(relayId);
      return res.status(404).json({ ok: false, status: 'expired' });
    }
    const clientSecret = readOAuthRelayCookie(req);
    const providedHash = clientSecret
      ? crypto.createHash('sha256').update(clientSecret).digest('hex')
      : '';
    if (!providedHash || !timingSafeHexEqual(providedHash, entry.clientBindingHash)) {
      return res.status(403).json({ ok: false, status: 'forbidden' });
    }
    if (entry.status !== 'ready') {
      return res.json({ ok: true, status: 'pending' });
    }
    oauthRelayStore.delete(relayId); // Single-use
    res.clearCookie(OAUTH_RELAY_COOKIE, { path: '/' });
    return res.json({
      ok: true,
      status: 'ready',
      code: entry.code || null,
      error: entry.error || null,
    });
  });

  // Catch-all for unknown /api/* endpoints so JSON clients never get SPA HTML
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // External script for /auth/callback so strict CSP without 'unsafe-inline' works cleanly
  app.get('/auth/callback.js', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.send(`(function () {
  var payload = {
    type: 'SUPABASE_OAUTH_CALLBACK',
    search: window.location.search || '',
    hash: window.location.hash || ''
  };
  var sent = false;
  try {
    if (window.opener && !window.opener.closed) {
      window.opener.postMessage(payload, window.location.origin);
      sent = true;
    }
  } catch (err) {}
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      var ch = new BroadcastChannel('supabase_oauth_callback');
      ch.postMessage(payload);
      ch.close();
      sent = true;
    }
  } catch (err) {}
  try {
    localStorage.setItem('__supabase_oauth_cb__', JSON.stringify({
      type: payload.type,
      search: payload.search,
      hash: payload.hash,
      ts: Date.now()
    }));
    sent = true;
  } catch (err) {}

  var root = document.getElementById('oauth-cb-root');
  var storedInRelay = root && root.getAttribute('data-stored-relay') === 'true';
  var isPopup = Boolean(
    storedInRelay ||
    window.name === 'supabase_google_oauth' ||
    window.opener
  );
  if (isPopup || sent) {
    try { window.close(); } catch (err) {}
    setTimeout(function () {
      try { window.close(); } catch (err) {}
    }, 250);
    return;
  }
  window.location.replace('/' + (window.location.search || '') + (window.location.hash || ''));
})();`);
  });

  // Lightweight same-origin callback handler for Supabase Google OAuth popups (avoids Google 403 inside iframes and COOP/partitioning issues)
  app.get('/auth/callback', (req, res) => {
    const relayId = req.query.relay;
    const rawCode = typeof req.query.code === 'string' ? req.query.code.trim().slice(0, 512) : '';
    const rawError =
      typeof req.query.error_description === 'string'
        ? req.query.error_description.trim().slice(0, 300)
        : typeof req.query.error === 'string'
          ? req.query.error.trim().slice(0, 200)
          : '';
    let storedInRelay = false;
    if (isValidRelayId(relayId)) {
      const entry = oauthRelayStore.get(relayId);
      const clientSecret = readOAuthRelayCookie(req);
      const providedHash = clientSecret
        ? crypto.createHash('sha256').update(clientSecret).digest('hex')
        : '';
      if (
        entry &&
        entry.expiresAtMs > Date.now() &&
        entry.status === 'pending' &&
        providedHash &&
        timingSafeHexEqual(providedHash, entry.clientBindingHash) &&
        (rawCode || rawError)
      ) {
        entry.status = 'ready';
        if (rawCode) entry.code = rawCode;
        if (rawError) entry.error = rawError;
        storedInRelay = true;
      }
    }

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Sign-In Complete</title>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background: #f8fafc; color: #0f172a; }
      .card { text-align: center; padding: 28px 32px; border-radius: 14px; background: #fff; border: 1px solid #e2e8f0; max-width: 360px; box-shadow: 0 8px 24px rgba(15, 23, 42, 0.06); }
      strong { display: block; font-size: 16px; }
      p { margin: 8px 0 0; font-size: 14px; color: #475569; line-height: 1.5; }
    </style>
  </head>
  <body>
    <div id="oauth-cb-root" class="card" data-stored-relay="${storedInRelay ? 'true' : 'false'}">
      <strong id="title">${rawError ? 'Google Sign-In Failed' : 'Google Sign-In Complete'}</strong>
      <p id="status">${rawError ? 'You can close this window and try again.' : 'Returning you to AutoQuiz Pro. You can close this window.'}</p>
    </div>
    <script src="/auth/callback.js"></script>
  </body>
</html>`);
  });

  // Vite dev middleware vs static production serving
  // Initialize Vite asynchronously so Express binds PORT immediately on cold start without hitting healthcheck timeouts.
  if (process.env.NODE_ENV !== 'production') {
    let cachedViteMiddleware: express.RequestHandler | null = null;
    const viteReadyPromise = createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    })
      .then((vite) => {
        cachedViteMiddleware = vite.middlewares;
        return vite.middlewares;
      })
      .catch((err) => {
        console.error('Failed to initialize Vite dev middleware:', err instanceof Error ? err.message : 'unknown error');
        throw err;
      });
    app.use((req, res, next) => {
      if (cachedViteMiddleware) {
        return cachedViteMiddleware(req, res, next);
      }
      viteReadyPromise
        .then((mw) => mw(req, res, next))
        .catch(next);
    });
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    const indexHtmlPath = path.join(distPath, 'index.html');
    if (fs.existsSync(indexHtmlPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(indexHtmlPath);
      });
    } else {
      app.get('*', (_req, res) => {
        res.json({
          ok: true,
          service: 'AutoQuiz Pro API',
          status: 'running',
          health: '/api/health',
        });
      });
    }
  }

  // Global safe Express error handler (prevents leaking stack traces or internal details)
  app.use((err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const isSyntaxErr =
      err instanceof SyntaxError &&
      typeof (err as { status?: number }).status === 'number' &&
      (err as { status?: number }).status === 400;
    if (isSyntaxErr) {
      logSecurityEvent({
        severity: 'warning',
        eventType: 'MALFORMED_JSON_BODY',
        ip: req.ip || 'local',
        path: req.originalUrl,
        outcome: 'blocked',
        detail: 'Rejected malformed JSON request payload.',
      });
      return res.status(400).json({ ok: false, error: 'Malformed JSON request body.' });
    }
    logSecurityEvent({
      severity: 'critical',
      eventType: 'HTTP_ERROR_5XX',
      ip: req.ip || 'local',
      path: req.originalUrl,
      outcome: 'failed',
      detail: err instanceof Error ? err.message : 'Unhandled server error',
    });
    if (res.headersSent) return;
    return res.status(500).json({ ok: false, error: 'An unexpected server error occurred.' });
  });

  // Hydrate persisted state from Supabase PostgreSQL before accepting traffic
  if (getDbBackendMode() !== 'local_fallback') {
    try {
      const [dbWs, dbAuth, dbDevices] = await Promise.all([
        loadWorkspaceFromDb(),
        loadAuthSnapshotFromDb(),
        loadDevicesSnapshotFromDb(),
      ]);
      if (dbWs) {
        workspaceData = { ...workspaceData, ...dbWs } as typeof workspaceData;
      }
      if (dbAuth) {
        for (const h of dbAuth.usedInvitationCodeHashes) usedInvitationCodeHashes.add(h);
        for (const h of dbAuth.usedRedeemedTokenHashes || []) redeemedTokenHashes.add(h);
        for (const id of dbAuth.processedWebhookIds || []) processedWebhookIds.add(id);
        for (const a of dbAuth.accounts) {
          const email = String(a.email || '').trim().toLowerCase();
          if (email) authAccountStore.set(email, a as unknown as StoredAuthAccount);
        }
        for (const inv of dbAuth.invitations) {
          const id = String(inv.id || '').trim();
          if (id) invitationStore.set(id, inv as unknown as StoredInvitation);
        }
        for (const rec of dbAuth.adminActivations) {
          const email = String(rec.email || '').trim().toLowerCase();
          if (email) adminActivationStore.set(email, rec as unknown as StoredAdminActivation);
        }
        for (const rec of dbAuth.studentActivations) {
          const email = String(rec.email || '').trim().toLowerCase();
          if (email) studentActivationStore.set(email, rec as unknown as StoredStudentActivation);
        }
        for (const [uniId, plan] of dbAuth.tenantPlans) {
          tenantPlanStore.set(uniId, plan as unknown as TenantEntitlement);
        }
        for (const [uniId, limits] of dbAuth.tenantRoleAiLimits) {
          tenantRoleAiLimits.set(uniId, limits);
        }
        for (const [key, ov] of dbAuth.tenantUserAiLimitOverrides) {
          tenantUserAiLimitOverrides.set(key, ov);
        }
      }
      if (dbDevices) {
        for (const [email, list] of Object.entries(dbDevices.devicesByEmail)) {
          userDeviceStore.set(email, list as unknown as StoredDeviceSession[]);
        }
        for (const email of dbDevices.pendingSignOutConfirmEmails) {
          pendingSignOutConfirmEmails.add(email);
        }
      }
      ensureWorkspaceAccountsHydrated();
      dbHydratedSuccessfully = true;
      console.log(`[supabaseDb] Hydrated state from backend mode: ${getDbBackendMode()}`);
    } catch (err) {
      dbHydratedSuccessfully = false;
      console.error(
        '[supabaseDb] Startup hydration error (skipping DB overwrites until restart):',
        err instanceof Error ? err.message.slice(0, 200) : 'unknown error'
      );
    }
  } else {
    console.warn('[supabaseDb] No DATABASE_URL or SUPABASE_SERVICE_ROLE_KEY found; running with local fallback storage.');
  }

  const server = app.listen(PORT, HOST, () => {
    logSecurityEvent({
      severity: 'info',
      eventType: 'SERVER_STARTED',
      actor: 'system',
      ip: '127.0.0.1',
      path: '/server',
      outcome: 'allowed',
      detail: `Server listening on ${HOST}:${PORT} (dbMode=${getDbBackendMode()}) with tamper-evident audit chain, SSRF guard, CSRF guard, and CSP active.`,
    });
    console.log(`AutoQuiz Pro server listening on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  });

  const handleGracefulShutdown = (signal: string) => {
    console.log(`[server] Received ${signal}; flushing pending database writes...`);
    void flushAllPendingDbSyncs().finally(() => {
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 2500).unref();
    });
  };
  process.once('SIGTERM', () => handleGracefulShutdown('SIGTERM'));
  process.once('SIGINT', () => handleGracefulShutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Failed to start server:', err instanceof Error ? err.message.slice(0, 200) : 'unknown error');
  process.exit(1);
});
