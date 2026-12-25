import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import pg from 'pg';
import type { AppPortalRole, GateAuthAccount } from './googleAuthGate.js';

const { Pool } = pg;

export type DbBackendMode = 'postgres' | 'supabase_rest' | 'local_fallback';

export interface SupabasePublicConfig {
  provider: 'supabase';
  supabaseUrl: string;
  supabaseAnonKey: string;
  authConfigured: boolean;
  dbConfigured: boolean;
  dbMode: DbBackendMode;
}

export interface VerifiedSupabaseClaims {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName?: string;
  avatarUrl?: string;
  provider?: string;
}

export interface PersistedAuthSnapshot {
  usedPasswordHashes: string[];
  usedInvitationCodeHashes: string[];
  usedRedeemedTokenHashes?: string[];
  processedWebhookIds?: string[];
  accounts: Array<Record<string, unknown>>;
  invitations: Array<Record<string, unknown>>;
  adminActivations: Array<Record<string, unknown>>;
  studentActivations: Array<Record<string, unknown>>;
  tenantPlans: Array<[string, Record<string, unknown>]>;
  tenantRoleAiLimits: Array<[string, { studentDailyAiLimit: number; facultyDailyAiLimit: number }]>;
  tenantUserAiLimitOverrides: Array<[string, { universityId: string; userUid: string; limit: number }]>;
}

export interface PersistedDevicesSnapshot {
  devicesByEmail: Record<string, Array<Record<string, unknown>>>;
  pendingSignOutConfirmEmails: string[];
}

function readEnv(...keys: string[]): string {
  for (const k of keys) {
    const val = process.env[k];
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return '';
}

function sanitizeDbError(err: unknown): string {
  if (!(err instanceof Error)) return 'Database operation failed';
  return err.message
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, 'postgresql://[redacted]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
    .replace(/sb_secret_[A-Za-z0-9_-]+/g, 'sb_secret_[redacted]')
    .slice(0, 240);
}

function assertRestOk(table: string, op: string, error: { message?: string; code?: string } | null | undefined): void {
  if (error) {
    throw new Error(`${table}.${op}: ${error.code ? `${error.code} ` : ''}${error.message || 'Supabase REST error'}`);
  }
}

export function getSupabaseUrl(): string {
  return readEnv('SUPABASE_URL', 'VITE_SUPABASE_URL');
}

export function getSupabaseAnonKey(): string {
  return readEnv(
    'SUPABASE_ANON_KEY',
    'VITE_SUPABASE_ANON_KEY',
    'SUPABASE_PUBLISHABLE_KEY',
    'VITE_SUPABASE_PUBLISHABLE_KEY'
  );
}

export function getSupabaseServiceRoleKey(): string {
  return readEnv('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY');
}

export function getDatabaseUrl(): string {
  return readEnv('DATABASE_URL', 'SUPABASE_DB_URL', 'POSTGRES_URL');
}

export function getDbBackendMode(): DbBackendMode {
  if (getDatabaseUrl()) return 'postgres';
  if (getSupabaseUrl() && getSupabaseServiceRoleKey()) return 'supabase_rest';
  return 'local_fallback';
}

export function getPublicAuthConfig(): SupabasePublicConfig {
  const supabaseUrl = getSupabaseUrl();
  const supabaseAnonKey = getSupabaseAnonKey();
  const dbMode = getDbBackendMode();
  return {
    provider: 'supabase',
    supabaseUrl,
    supabaseAnonKey,
    authConfigured: Boolean(supabaseUrl && supabaseAnonKey),
    dbConfigured: dbMode !== 'local_fallback',
    dbMode,
  };
}

let cachedPool: pg.Pool | null = null;
let cachedPoolUrl = '';
let schemaInitPromise: Promise<void> | null = null;
let cachedAdminClient: SupabaseClient | null = null;
let cachedAdminKey = '';
let cachedAuthClient: SupabaseClient | null = null;
let cachedAuthKey = '';

function getPgPool(): pg.Pool | null {
  const url = getDatabaseUrl();
  if (!url) return null;
  if (cachedPool && cachedPoolUrl === url) return cachedPool;

  const lower = url.toLowerCase();
  const isLocal =
    lower.includes('localhost') || lower.includes('127.0.0.1') || lower.includes('sslmode=disable');

  cachedPool = new Pool({
    connectionString: url,
    ssl: isLocal ? false : { rejectUnauthorized: false },
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 8_000,
  });
  cachedPool.on('error', (err) => {
    console.error('[supabaseDb] PostgreSQL pool error:', sanitizeDbError(err));
  });
  cachedPoolUrl = url;
  schemaInitPromise = null;
  return cachedPool;
}

export function getSupabaseAdminClient(): SupabaseClient | null {
  const url = getSupabaseUrl();
  const key = getSupabaseServiceRoleKey();
  if (!url || !key) return null;
  const sig = `${url}|${key.length}`;
  if (cachedAdminClient && cachedAdminKey === sig) return cachedAdminClient;
  cachedAdminClient = createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  cachedAdminKey = sig;
  return cachedAdminClient;
}

function getSupabaseAuthVerifierClient(): SupabaseClient | null {
  const url = getSupabaseUrl();
  const key = getSupabaseAnonKey() || getSupabaseServiceRoleKey();
  if (!url || !key) return null;
  const sig = `${url}|${key.length}`;
  if (cachedAuthClient && cachedAuthKey === sig) return cachedAuthClient;
  cachedAuthClient = createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  cachedAuthKey = sig;
  return cachedAuthClient;
}

const ALL_TABLES = [
  'universities',
  'user_profiles',
  'invitations',
  'admin_activations',
  'student_activations',
  'used_hashes',
  'tenant_plans',
  'tenant_role_ai_limits',
  'tenant_user_ai_limit_overrides',
  'device_sessions',
  'pending_signout_confirms',
  'departments',
  'courses',
  'university_applications',
  'applicant_intakes',
  'billing_transactions',
  'audit_logs',
  'app_workspace_state',
] as const;

const SCHEMA_STATEMENTS = [
  `create table if not exists public.universities (
    id text primary key,
    name text not null,
    code text not null,
    official_email text not null,
    website text default '',
    location text default '',
    logo_text text default '',
    status text not null default 'active',
    suspension_reason text,
    subscription_tier text not null default 'plan_all_inclusive',
    subscription_status text not null default 'active',
    custom_plan_config jsonb,
    start_date text,
    end_date text,
    active_admin_count integer not null default 0,
    ai_daily_quota integer not null default 1000,
    ai_requests_today integer not null default 0,
    student_daily_ai_limit integer,
    faculty_daily_ai_limit integer,
    grade_scale jsonb,
    grade_scale_file_name text,
    grade_scale_updated_at text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`,
  `create table if not exists public.user_profiles (
    email text primary key,
    uid text not null unique,
    auth_user_id uuid unique,
    display_name text not null,
    role text not null,
    university_id text not null default 'platform',
    department_id text,
    allowed_department_ids jsonb not null default '[]'::jsonb,
    assigned_course_ids jsonb not null default '[]'::jsonb,
    is_initial_university_admin boolean not null default false,
    permissions jsonb not null default '[]'::jsonb,
    password_hash text not null default '',
    status text not null default 'active',
    activation_status text not null default 'active',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`,
  `create index if not exists idx_user_profiles_university_id on public.user_profiles (university_id)`,
  `create index if not exists idx_user_profiles_role on public.user_profiles (role)`,
  `create index if not exists idx_user_profiles_uid on public.user_profiles (uid)`,
  `create table if not exists public.invitations (
    id text primary key,
    code_hash text not null unique,
    email text not null,
    display_name text not null default '',
    role text not null,
    university_id text not null default 'uni_default',
    payload jsonb not null default '{}'::jsonb,
    expires_at_ms bigint not null,
    used_at_ms bigint,
    revoked boolean not null default false,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`,
  `create index if not exists idx_invitations_email on public.invitations (email)`,
  `create table if not exists public.admin_activations (
    email text primary key,
    uid text not null,
    display_name text not null default '',
    university_id text not null,
    code_hash text not null,
    payload jsonb not null default '{}'::jsonb,
    expires_at_ms bigint not null,
    used_at_ms bigint,
    revoked boolean not null default false,
    updated_at timestamptz not null default now()
  )`,
  `create table if not exists public.student_activations (
    email text primary key,
    uid text not null,
    display_name text not null default '',
    university_id text not null,
    token_hash text not null,
    payload jsonb not null default '{}'::jsonb,
    expires_at_ms bigint not null,
    used_at_ms bigint,
    revoked boolean not null default false,
    updated_at timestamptz not null default now()
  )`,
  `create table if not exists public.used_hashes (
    hash_type text not null,
    hash_value text not null,
    created_at timestamptz not null default now(),
    primary key (hash_type, hash_value)
  )`,
  `create table if not exists public.tenant_plans (
    university_id text primary key,
    payload jsonb not null,
    updated_at timestamptz not null default now()
  )`,
  `create table if not exists public.tenant_role_ai_limits (
    university_id text primary key,
    student_daily_ai_limit integer not null default 20,
    faculty_daily_ai_limit integer not null default 60,
    updated_at timestamptz not null default now()
  )`,
  `create table if not exists public.tenant_user_ai_limit_overrides (
    override_key text primary key,
    university_id text not null,
    user_uid text not null,
    daily_limit integer not null,
    updated_at timestamptz not null default now()
  )`,
  `create table if not exists public.device_sessions (
    email text not null,
    device_id text not null,
    payload jsonb not null,
    first_seen_at timestamptz not null default now(),
    last_seen_at timestamptz not null default now(),
    primary key (email, device_id)
  )`,
  `create table if not exists public.pending_signout_confirms (
    email text primary key,
    created_at timestamptz not null default now()
  )`,
  `create table if not exists public.departments (
    id text primary key,
    university_id text not null,
    name text not null,
    code text not null,
    payload jsonb not null default '{}'::jsonb,
    updated_at timestamptz not null default now()
  )`,
  `create table if not exists public.courses (
    id text primary key,
    university_id text not null,
    department_id text,
    code text not null,
    title text not null,
    teacher_uid text,
    payload jsonb not null default '{}'::jsonb,
    updated_at timestamptz not null default now()
  )`,
  `create table if not exists public.university_applications (
    id text primary key,
    university_name text not null,
    official_email text not null,
    status text not null default 'Pending',
    payload jsonb not null default '{}'::jsonb,
    updated_at timestamptz not null default now()
  )`,
  `create table if not exists public.applicant_intakes (
    id text primary key,
    university_id text not null,
    email text not null,
    role_requested text not null,
    status text not null default 'pending',
    payload jsonb not null default '{}'::jsonb,
    updated_at timestamptz not null default now()
  )`,
  `create table if not exists public.billing_transactions (
    id text primary key,
    university_id text not null,
    invoice_number text not null default '',
    status text not null default 'pending',
    amount numeric not null default 0,
    currency text not null default 'USD',
    payload jsonb not null default '{}'::jsonb,
    updated_at timestamptz not null default now()
  )`,
  `create table if not exists public.audit_logs (
    id text primary key,
    university_id text not null,
    actor_email text not null default '',
    action text not null default '',
    payload jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now()
  )`,
  `create table if not exists public.app_workspace_state (
    id text primary key default 'primary',
    version bigint not null default 1,
    data jsonb not null default '{}'::jsonb,
    updated_at timestamptz not null default now()
  )`,
  ...ALL_TABLES.map((t) => `alter table public.${t} enable row level security`),
  ...ALL_TABLES.map((t) => `revoke all on table public.${t} from anon, authenticated`),
];

export async function ensurePostgresSchema(): Promise<boolean> {
  const pool = getPgPool();
  if (!pool) return false;
  if (!schemaInitPromise) {
    schemaInitPromise = (async () => {
      const client = await pool.connect();
      try {
        for (const stmt of SCHEMA_STATEMENTS) {
          await client.query(stmt);
        }
      } finally {
        client.release();
      }
    })().catch((err) => {
      schemaInitPromise = null;
      throw err;
    });
  }
  await schemaInitPromise;
  return true;
}

export async function verifySupabaseAccessToken(token: string): Promise<VerifiedSupabaseClaims | null> {
  const clean = token.trim();
  if (!clean || clean.split('.').length !== 3) return null;

  const client = getSupabaseAuthVerifierClient();
  if (!client) return null;

  try {
    const { data, error } = await client.auth.getUser(clean);
    if (error || !data?.user) return null;

    const u = data.user;
    const rawEmail = u.email;
    if (!rawEmail) return null;
    const email = rawEmail.trim().toLowerCase();
    const meta = (u.user_metadata || {}) as Record<string, unknown>;
    const appMeta = (u.app_metadata || {}) as Record<string, unknown>;
    const emailVerified = Boolean(u.email_confirmed_at || meta.email_verified === true);
    const displayName =
      (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
      (typeof meta.name === 'string' && meta.name.trim()) ||
      undefined;
    const avatarUrl =
      (typeof meta.avatar_url === 'string' && meta.avatar_url.trim()) ||
      (typeof meta.picture === 'string' && meta.picture.trim()) ||
      undefined;
    const provider = typeof appMeta.provider === 'string' ? appMeta.provider : undefined;

    return {
      uid: u.id,
      email,
      emailVerified,
      displayName,
      avatarUrl,
      provider,
    };
  } catch {
    return null;
  }
}

export async function ensureSupabaseAuthUser(params: {
  email: string;
  password?: string;
  displayName?: string;
  role?: AppPortalRole;
  universityId?: string;
}): Promise<{ ok: boolean; authUserId?: string }> {
  const admin = getSupabaseAdminClient();
  if (!admin) return { ok: false };
  const email = params.email.trim().toLowerCase();
  if (!email) return { ok: false };

  try {
    const userMetadata = {
      full_name: params.displayName || email.split('@')[0],
      ...(params.role ? { app_role: params.role } : {}),
      ...(params.universityId ? { university_id: params.universityId } : {}),
    };

    const createPayload: {
      email: string;
      email_confirm: boolean;
      password?: string;
      user_metadata: Record<string, string>;
    } = {
      email,
      email_confirm: true,
      user_metadata: userMetadata,
    };
    if (params.password && params.password.length >= 8) {
      createPayload.password = params.password;
    }

    const { data: created, error: createErr } = await admin.auth.admin.createUser(createPayload);
    if (!createErr && created?.user?.id) {
      return { ok: true, authUserId: created.user.id };
    }

    const { data: listData, error: listErr } = await admin.auth.admin.listUsers({
      page: 1,
      perPage: 1000,
    });
    if (listErr || !listData?.users) return { ok: false };
    const existing = listData.users.find((u) => u.email?.toLowerCase() === email);
    if (!existing) return { ok: false };

    const updatePayload: {
      email_confirm: boolean;
      password?: string;
      user_metadata: Record<string, string>;
    } = {
      email_confirm: true,
      user_metadata: {
        ...(existing.user_metadata as Record<string, string> | undefined),
        ...userMetadata,
      },
    };
    if (params.password && params.password.length >= 8) {
      updatePayload.password = params.password;
    }
    await admin.auth.admin.updateUserById(existing.id, updatePayload);
    return { ok: true, authUserId: existing.id };
  } catch (err) {
    console.warn('[supabaseDb] Auth sync warning:', sanitizeDbError(err));
    return { ok: false };
  }
}

export async function lookupUserProfileInDb(email: string): Promise<GateAuthAccount | null> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return null;

  const pool = getPgPool();
  if (pool) {
    try {
      await ensurePostgresSchema();
      const res = await pool.query(
        `select uid, email, display_name, role, university_id, status, activation_status
         from public.user_profiles
         where email = $1
         limit 1`,
        [cleanEmail]
      );
      if (res.rows.length === 0) return null;
      return mapRowToGateAccount(res.rows[0] as Record<string, unknown>);
    } catch (err) {
      console.error('[supabaseDb] lookupUserProfileInDb (pg):', sanitizeDbError(err));
      return null;
    }
  }

  const admin = getSupabaseAdminClient();
  if (admin) {
    try {
      const { data, error } = await admin
        .from('user_profiles')
        .select('uid,email,display_name,role,university_id,status,activation_status')
        .eq('email', cleanEmail)
        .maybeSingle();
      if (error || !data) return null;
      return mapRowToGateAccount(data as Record<string, unknown>);
    } catch (err) {
      console.error('[supabaseDb] lookupUserProfileInDb (rest):', sanitizeDbError(err));
      return null;
    }
  }

  return null;
}

export async function deleteUserAccountFromDb(email: string): Promise<boolean> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return false;

  const pool = getPgPool();
  if (pool) {
    try {
      await ensurePostgresSchema();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(`delete from public.user_profiles where email = $1`, [cleanEmail]);
        await client.query(`delete from public.invitations where email = $1`, [cleanEmail]);
        await client.query(`delete from public.admin_activations where email = $1`, [cleanEmail]);
        await client.query(`delete from public.student_activations where email = $1`, [cleanEmail]);
        await client.query(`delete from public.device_sessions where email = $1`, [cleanEmail]);
        await client.query(`delete from public.pending_signout_confirms where email = $1`, [cleanEmail]);
        await client.query('COMMIT');
        return true;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    } catch (err) {
      console.error('[supabaseDb] deleteUserAccountFromDb (pg):', sanitizeDbError(err));
      return false;
    }
  }

  const admin = getSupabaseAdminClient();
  if (admin) {
    try {
      await Promise.all([
        admin.from('user_profiles').delete().eq('email', cleanEmail),
        admin.from('invitations').delete().eq('email', cleanEmail),
        admin.from('admin_activations').delete().eq('email', cleanEmail),
        admin.from('student_activations').delete().eq('email', cleanEmail),
        admin.from('device_sessions').delete().eq('email', cleanEmail),
        admin.from('pending_signout_confirms').delete().eq('email', cleanEmail),
      ]);
      return true;
    } catch (err) {
      console.error('[supabaseDb] deleteUserAccountFromDb (rest):', sanitizeDbError(err));
      return false;
    }
  }

  return false;
}

export async function deleteStaleUserProfileEmailFromDb(
  oldEmail: string,
  uid: string
): Promise<boolean> {
  const cleanOld = oldEmail.trim().toLowerCase();
  const cleanUid = uid.trim();
  if (!cleanOld || !cleanUid) return false;

  const pool = getPgPool();
  if (pool) {
    try {
      await ensurePostgresSchema();
      await pool.query(
        `delete from public.user_profiles where email = $1 and uid = $2`,
        [cleanOld, cleanUid]
      );
      return true;
    } catch (err) {
      console.error('[supabaseDb] deleteStaleUserProfileEmailFromDb (pg):', sanitizeDbError(err));
      return false;
    }
  }

  const admin = getSupabaseAdminClient();
  if (admin) {
    try {
      const { error } = await admin
        .from('user_profiles')
        .delete()
        .eq('email', cleanOld)
        .eq('uid', cleanUid);
      assertRestOk('user_profiles', 'delete(staleEmail)', error);
      return true;
    } catch (err) {
      console.error('[supabaseDb] deleteStaleUserProfileEmailFromDb (rest):', sanitizeDbError(err));
      return false;
    }
  }

  return false;
}

function mapRowToGateAccount(r: Record<string, unknown>): GateAuthAccount | null {
  const role = String(r.role || '') as AppPortalRole;
  if (role !== 'super_admin' && role !== 'university_admin' && role !== 'teacher' && role !== 'student') {
    return null;
  }
  const email = String(r.email || '').trim().toLowerCase();
  const uid = String(r.uid || '').trim();
  const universityId = String(r.university_id || 'platform').trim();
  if (!email || !uid) return null;
  return {
    uid,
    email,
    displayName: String(r.display_name || email.split('@')[0]),
    role,
    universityId,
    status: r.status === 'suspended' ? 'suspended' : 'active',
    activationStatus:
      r.activation_status === 'revoked'
        ? 'revoked'
        : r.activation_status === 'pending'
          ? 'pending'
          : 'active',
  };
}

export async function loadAuthSnapshotFromDb(): Promise<PersistedAuthSnapshot | null> {
  const pool = getPgPool();
  if (pool) {
    try {
      await ensurePostgresSchema();
      const [accountsRes, invRes, admRes, stuRes, hashesRes, plansRes, limitsRes, overridesRes] =
        await Promise.all([
          pool.query(
            `select uid, email, display_name, role, university_id, password_hash, status, activation_status
             from public.user_profiles`
          ),
          pool.query(`select payload from public.invitations`),
          pool.query(`select payload from public.admin_activations`),
          pool.query(`select payload from public.student_activations`),
          pool.query(`select hash_type, hash_value from public.used_hashes`),
          pool.query(`select university_id, payload from public.tenant_plans`),
          pool.query(
            `select university_id, student_daily_ai_limit, faculty_daily_ai_limit from public.tenant_role_ai_limits`
          ),
          pool.query(
            `select override_key, university_id, user_uid, daily_limit from public.tenant_user_ai_limit_overrides`
          ),
        ]);

      const usedPasswordHashes: string[] = [];
      const usedInvitationCodeHashes: string[] = [];
      const usedRedeemedTokenHashes: string[] = [];
      const processedWebhookIds: string[] = [];
      for (const row of hashesRes.rows as Array<{ hash_type: string; hash_value: string }>) {
        if (row.hash_type === 'password') usedPasswordHashes.push(row.hash_value);
        else if (row.hash_type === 'invitation_code') usedInvitationCodeHashes.push(row.hash_value);
        else if (row.hash_type === 'redeemed_token') usedRedeemedTokenHashes.push(row.hash_value);
        else if (row.hash_type === 'stripe_webhook_event') processedWebhookIds.push(row.hash_value);
      }

      return {
        usedPasswordHashes,
        usedInvitationCodeHashes,
        usedRedeemedTokenHashes,
        processedWebhookIds,
        accounts: accountsRes.rows.map((r: Record<string, unknown>) => ({
          uid: r.uid,
          email: r.email,
          displayName: r.display_name,
          role: r.role,
          universityId: r.university_id,
          passwordHash: r.password_hash || '',
          status: r.status,
          activationStatus: r.activation_status,
        })),
        invitations: invRes.rows.map((r: { payload: Record<string, unknown> }) => r.payload),
        adminActivations: admRes.rows.map((r: { payload: Record<string, unknown> }) => r.payload),
        studentActivations: stuRes.rows.map((r: { payload: Record<string, unknown> }) => r.payload),
        tenantPlans: plansRes.rows.map((r: { university_id: string; payload: Record<string, unknown> }) => [
          r.university_id,
          r.payload,
        ]),
        tenantRoleAiLimits: limitsRes.rows.map(
          (r: { university_id: string; student_daily_ai_limit: number; faculty_daily_ai_limit: number }) => [
            r.university_id,
            {
              studentDailyAiLimit: Number(r.student_daily_ai_limit),
              facultyDailyAiLimit: Number(r.faculty_daily_ai_limit),
            },
          ]
        ),
        tenantUserAiLimitOverrides: overridesRes.rows.map(
          (r: { override_key: string; university_id: string; user_uid: string; daily_limit: number }) => [
            r.override_key,
            {
              universityId: r.university_id,
              userUid: r.user_uid,
              limit: Number(r.daily_limit),
            },
          ]
        ),
      };
    } catch (err) {
      console.error('[supabaseDb] loadAuthSnapshotFromDb (pg):', sanitizeDbError(err));
      return null;
    }
  }

  const admin = getSupabaseAdminClient();
  if (admin) {
    try {
      const [accountsRes, invRes, admRes, stuRes, hashesRes, plansRes, limitsRes, overridesRes] =
        await Promise.all([
          admin
            .from('user_profiles')
            .select('uid,email,display_name,role,university_id,password_hash,status,activation_status'),
          admin.from('invitations').select('payload'),
          admin.from('admin_activations').select('payload'),
          admin.from('student_activations').select('payload'),
          admin.from('used_hashes').select('hash_type,hash_value'),
          admin.from('tenant_plans').select('university_id,payload'),
          admin
            .from('tenant_role_ai_limits')
            .select('university_id,student_daily_ai_limit,faculty_daily_ai_limit'),
          admin
            .from('tenant_user_ai_limit_overrides')
            .select('override_key,university_id,user_uid,daily_limit'),
        ]);

      if (accountsRes.error) {
        console.error('[supabaseDb] loadAuthSnapshotFromDb (rest):', sanitizeDbError(accountsRes.error));
        return null;
      }

      const usedPasswordHashes: string[] = [];
      const usedInvitationCodeHashes: string[] = [];
      const usedRedeemedTokenHashes: string[] = [];
      const processedWebhookIds: string[] = [];
      for (const row of (hashesRes.data || []) as Array<{ hash_type: string; hash_value: string }>) {
        if (row.hash_type === 'password') usedPasswordHashes.push(row.hash_value);
        else if (row.hash_type === 'invitation_code') usedInvitationCodeHashes.push(row.hash_value);
        else if (row.hash_type === 'redeemed_token') usedRedeemedTokenHashes.push(row.hash_value);
        else if (row.hash_type === 'stripe_webhook_event') processedWebhookIds.push(row.hash_value);
      }

      return {
        usedPasswordHashes,
        usedInvitationCodeHashes,
        usedRedeemedTokenHashes,
        processedWebhookIds,
        accounts: ((accountsRes.data || []) as Array<Record<string, unknown>>).map((r) => ({
          uid: r.uid,
          email: r.email,
          displayName: r.display_name,
          role: r.role,
          universityId: r.university_id,
          passwordHash: r.password_hash || '',
          status: r.status,
          activationStatus: r.activation_status,
        })),
        invitations: ((invRes.data || []) as Array<{ payload: Record<string, unknown> }>).map((r) => r.payload),
        adminActivations: ((admRes.data || []) as Array<{ payload: Record<string, unknown> }>).map(
          (r) => r.payload
        ),
        studentActivations: ((stuRes.data || []) as Array<{ payload: Record<string, unknown> }>).map(
          (r) => r.payload
        ),
        tenantPlans: (
          (plansRes.data || []) as Array<{ university_id: string; payload: Record<string, unknown> }>
        ).map((r) => [r.university_id, r.payload]),
        tenantRoleAiLimits: (
          (limitsRes.data || []) as Array<{
            university_id: string;
            student_daily_ai_limit: number;
            faculty_daily_ai_limit: number;
          }>
        ).map((r) => [
          r.university_id,
          {
            studentDailyAiLimit: Number(r.student_daily_ai_limit),
            facultyDailyAiLimit: Number(r.faculty_daily_ai_limit),
          },
        ]),
        tenantUserAiLimitOverrides: (
          (overridesRes.data || []) as Array<{
            override_key: string;
            university_id: string;
            user_uid: string;
            daily_limit: number;
          }>
        ).map((r) => [
          r.override_key,
          {
            universityId: r.university_id,
            userUid: r.user_uid,
            limit: Number(r.daily_limit),
          },
        ]),
      };
    } catch (err) {
      console.error('[supabaseDb] loadAuthSnapshotFromDb (rest):', sanitizeDbError(err));
      return null;
    }
  }

  return null;
}

/**
 * Non-destructive UPSERT sync of auth state into PostgreSQL.
 * Never deletes rows implicitly — explicit deletions use deleteUserAccountFromDb() or resetAllDbTables().
 */
export async function saveAuthSnapshotToDb(snapshot: PersistedAuthSnapshot): Promise<boolean> {
  const pool = getPgPool();
  if (pool) {
    try {
      await ensurePostgresSchema();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        for (const a of snapshot.accounts) {
          const email = String(a.email || '').trim().toLowerCase();
          if (!email) continue;
          await client.query(
            `insert into public.user_profiles
               (email, uid, display_name, role, university_id, password_hash, status, activation_status, updated_at)
             values ($1, $2, $3, $4, $5, $6, $7, $8, now())
             on conflict (email) do update set
               uid = excluded.uid,
               display_name = excluded.display_name,
               role = excluded.role,
               university_id = excluded.university_id,
               password_hash = case when excluded.password_hash <> '' then excluded.password_hash else public.user_profiles.password_hash end,
               status = excluded.status,
               activation_status = excluded.activation_status,
               updated_at = now()`,
            [
              email,
              String(a.uid || `usr_${Date.now()}`),
              String(a.displayName || email.split('@')[0]),
              String(a.role || 'student'),
              String(a.universityId || 'platform'),
              String(a.passwordHash || ''),
              String(a.status || 'active'),
              String(a.activationStatus || 'active'),
            ]
          );
        }

        for (const inv of snapshot.invitations) {
          const id = String(inv.id || '').trim();
          const codeHash = String(inv.codeHash || '').trim();
          const email = String(inv.email || '').trim().toLowerCase();
          if (!id || !codeHash || !email) continue;
          await client.query(
            `insert into public.invitations
               (id, code_hash, email, display_name, role, university_id, payload, expires_at_ms, used_at_ms, revoked, updated_at)
             values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, now())
             on conflict (id) do update set
               code_hash = excluded.code_hash,
               email = excluded.email,
               display_name = excluded.display_name,
               role = excluded.role,
               university_id = excluded.university_id,
               payload = excluded.payload,
               expires_at_ms = excluded.expires_at_ms,
               used_at_ms = excluded.used_at_ms,
               revoked = excluded.revoked,
               updated_at = now()`,
            [
              id,
              codeHash,
              email,
              String(inv.displayName || ''),
              String(inv.role || 'teacher'),
              String(inv.universityId || 'uni_default'),
              JSON.stringify(inv),
              Number(inv.expiresAtMs || 0),
              inv.usedAtMs ? Number(inv.usedAtMs) : null,
              Boolean(inv.revoked),
            ]
          );
        }

        for (const rec of snapshot.adminActivations) {
          const email = String(rec.email || '').trim().toLowerCase();
          if (!email) continue;
          await client.query(
            `insert into public.admin_activations
               (email, uid, display_name, university_id, code_hash, payload, expires_at_ms, used_at_ms, revoked, updated_at)
             values ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, now())
             on conflict (email) do update set
               uid = excluded.uid,
               display_name = excluded.display_name,
               university_id = excluded.university_id,
               code_hash = excluded.code_hash,
               payload = excluded.payload,
               expires_at_ms = excluded.expires_at_ms,
               used_at_ms = excluded.used_at_ms,
               revoked = excluded.revoked,
               updated_at = now()`,
            [
              email,
              String(rec.uid || `usr_admin_${Date.now()}`),
              String(rec.displayName || ''),
              String(rec.universityId || 'uni_default'),
              String(rec.codeHash || ''),
              JSON.stringify(rec),
              Number(rec.expiresAtMs || 0),
              rec.usedAtMs ? Number(rec.usedAtMs) : null,
              Boolean(rec.revoked),
            ]
          );
        }

        for (const rec of snapshot.studentActivations) {
          const email = String(rec.email || '').trim().toLowerCase();
          if (!email) continue;
          await client.query(
            `insert into public.student_activations
               (email, uid, display_name, university_id, token_hash, payload, expires_at_ms, used_at_ms, revoked, updated_at)
             values ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, now())
             on conflict (email) do update set
               uid = excluded.uid,
               display_name = excluded.display_name,
               university_id = excluded.university_id,
               token_hash = excluded.token_hash,
               payload = excluded.payload,
               expires_at_ms = excluded.expires_at_ms,
               used_at_ms = excluded.used_at_ms,
               revoked = excluded.revoked,
               updated_at = now()`,
            [
              email,
              String(rec.uid || `usr_student_${Date.now()}`),
              String(rec.displayName || ''),
              String(rec.universityId || 'uni_default'),
              String(rec.tokenHash || ''),
              JSON.stringify(rec),
              Number(rec.expiresAtMs || 0),
              rec.usedAtMs ? Number(rec.usedAtMs) : null,
              Boolean(rec.revoked),
            ]
          );
        }

        for (const h of snapshot.usedPasswordHashes) {
          await client.query(
            `insert into public.used_hashes (hash_type, hash_value) values ('password', $1) on conflict do nothing`,
            [h]
          );
        }
        for (const h of snapshot.usedInvitationCodeHashes) {
          await client.query(
            `insert into public.used_hashes (hash_type, hash_value) values ('invitation_code', $1) on conflict do nothing`,
            [h]
          );
        }
        for (const h of snapshot.usedRedeemedTokenHashes || []) {
          await client.query(
            `insert into public.used_hashes (hash_type, hash_value) values ('redeemed_token', $1) on conflict do nothing`,
            [h]
          );
        }
        for (const h of snapshot.processedWebhookIds || []) {
          await client.query(
            `insert into public.used_hashes (hash_type, hash_value) values ('stripe_webhook_event', $1) on conflict do nothing`,
            [h]
          );
        }

        for (const [uniId, plan] of snapshot.tenantPlans) {
          await client.query(
            `insert into public.tenant_plans (university_id, payload, updated_at)
             values ($1, $2::jsonb, now())
             on conflict (university_id) do update set payload = excluded.payload, updated_at = now()`,
            [uniId, JSON.stringify(plan)]
          );
        }

        for (const [uniId, limits] of snapshot.tenantRoleAiLimits) {
          await client.query(
            `insert into public.tenant_role_ai_limits (university_id, student_daily_ai_limit, faculty_daily_ai_limit, updated_at)
             values ($1, $2, $3, now())
             on conflict (university_id) do update set
               student_daily_ai_limit = excluded.student_daily_ai_limit,
               faculty_daily_ai_limit = excluded.faculty_daily_ai_limit,
               updated_at = now()`,
            [uniId, Number(limits.studentDailyAiLimit || 20), Number(limits.facultyDailyAiLimit || 60)]
          );
        }

        for (const [key, ov] of snapshot.tenantUserAiLimitOverrides) {
          await client.query(
            `insert into public.tenant_user_ai_limit_overrides (override_key, university_id, user_uid, daily_limit, updated_at)
             values ($1, $2, $3, $4, now())
             on conflict (override_key) do update set
               university_id = excluded.university_id,
               user_uid = excluded.user_uid,
               daily_limit = excluded.daily_limit,
               updated_at = now()`,
            [key, ov.universityId, ov.userUid, Number(ov.limit)]
          );
        }

        await client.query('COMMIT');
        return true;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    } catch (err) {
      console.error('[supabaseDb] saveAuthSnapshotToDb (pg):', sanitizeDbError(err));
      return false;
    }
  }

  const admin = getSupabaseAdminClient();
  if (admin) {
    try {
      const withPwRows: Array<Record<string, unknown>> = [];
      const withoutPwRows: Array<Record<string, unknown>> = [];
      for (const a of snapshot.accounts) {
        const email = String(a.email || '').trim().toLowerCase();
        if (!email) continue;
        const baseRow = {
          email,
          uid: String(a.uid || `usr_${Date.now()}`),
          display_name: String(a.displayName || email.split('@')[0]),
          role: String(a.role || 'student'),
          university_id: String(a.universityId || 'platform'),
          status: String(a.status || 'active'),
          activation_status: String(a.activationStatus || 'active'),
          updated_at: new Date().toISOString(),
        };
        const pwHash = String(a.passwordHash || '');
        if (pwHash) {
          withPwRows.push({ ...baseRow, password_hash: pwHash });
        } else {
          withoutPwRows.push(baseRow);
        }
      }
      if (withPwRows.length > 0) {
        const { error } = await admin.from('user_profiles').upsert(withPwRows, { onConflict: 'email' });
        assertRestOk('user_profiles', 'upsert(withPw)', error);
      }
      if (withoutPwRows.length > 0) {
        const { error } = await admin.from('user_profiles').upsert(withoutPwRows, { onConflict: 'email' });
        assertRestOk('user_profiles', 'upsert(withoutPw)', error);
      }
      if (snapshot.invitations.length > 0) {
        const invRows = snapshot.invitations
          .map((inv) => ({
            id: String(inv.id || '').trim(),
            code_hash: String(inv.codeHash || '').trim(),
            email: String(inv.email || '').trim().toLowerCase(),
            display_name: String(inv.displayName || ''),
            role: String(inv.role || 'teacher'),
            university_id: String(inv.universityId || 'uni_default'),
            payload: inv,
            expires_at_ms: Number(inv.expiresAtMs || 0),
            used_at_ms: inv.usedAtMs ? Number(inv.usedAtMs) : null,
            revoked: Boolean(inv.revoked),
            updated_at: new Date().toISOString(),
          }))
          .filter((r) => r.id && r.code_hash && r.email);
        if (invRows.length > 0) {
          const { error } = await admin.from('invitations').upsert(invRows, { onConflict: 'id' });
          assertRestOk('invitations', 'upsert', error);
        }
      }
      if (snapshot.adminActivations.length > 0) {
        const admRows = snapshot.adminActivations
          .map((rec) => ({
            email: String(rec.email || '').trim().toLowerCase(),
            uid: String(rec.uid || `usr_admin_${Date.now()}`),
            display_name: String(rec.displayName || ''),
            university_id: String(rec.universityId || 'uni_default'),
            code_hash: String(rec.codeHash || ''),
            payload: rec,
            expires_at_ms: Number(rec.expiresAtMs || 0),
            used_at_ms: rec.usedAtMs ? Number(rec.usedAtMs) : null,
            revoked: Boolean(rec.revoked),
            updated_at: new Date().toISOString(),
          }))
          .filter((r) => Boolean(r.email));
        if (admRows.length > 0) {
          const { error } = await admin.from('admin_activations').upsert(admRows, { onConflict: 'email' });
          assertRestOk('admin_activations', 'upsert', error);
        }
      }
      if (snapshot.studentActivations.length > 0) {
        const stuRows = snapshot.studentActivations
          .map((rec) => ({
            email: String(rec.email || '').trim().toLowerCase(),
            uid: String(rec.uid || `usr_student_${Date.now()}`),
            display_name: String(rec.displayName || ''),
            university_id: String(rec.universityId || 'uni_default'),
            token_hash: String(rec.tokenHash || ''),
            payload: rec,
            expires_at_ms: Number(rec.expiresAtMs || 0),
            used_at_ms: rec.usedAtMs ? Number(rec.usedAtMs) : null,
            revoked: Boolean(rec.revoked),
            updated_at: new Date().toISOString(),
          }))
          .filter((r) => Boolean(r.email));
        if (stuRows.length > 0) {
          const { error } = await admin.from('student_activations').upsert(stuRows, { onConflict: 'email' });
          assertRestOk('student_activations', 'upsert', error);
        }
      }
      const usedHashRows = [
        ...snapshot.usedPasswordHashes.filter(Boolean).map((h) => ({ hash_type: 'password', hash_value: h })),
        ...snapshot.usedInvitationCodeHashes
          .filter(Boolean)
          .map((h) => ({ hash_type: 'invitation_code', hash_value: h })),
        ...(snapshot.usedRedeemedTokenHashes || [])
          .filter(Boolean)
          .map((h) => ({ hash_type: 'redeemed_token', hash_value: h })),
        ...(snapshot.processedWebhookIds || [])
          .filter(Boolean)
          .map((h) => ({ hash_type: 'stripe_webhook_event', hash_value: h })),
      ];
      if (usedHashRows.length > 0) {
        const { error } = await admin
          .from('used_hashes')
          .upsert(usedHashRows, { onConflict: 'hash_type,hash_value', ignoreDuplicates: true });
        assertRestOk('used_hashes', 'upsert', error);
      }
      if (snapshot.tenantPlans.length > 0) {
        const planRows = snapshot.tenantPlans.map(([uniId, plan]) => ({
          university_id: uniId,
          payload: plan,
          updated_at: new Date().toISOString(),
        }));
        const { error } = await admin.from('tenant_plans').upsert(planRows, { onConflict: 'university_id' });
        assertRestOk('tenant_plans', 'upsert', error);
      }
      if (snapshot.tenantRoleAiLimits.length > 0) {
        const roleLimitRows = snapshot.tenantRoleAiLimits.map(([uniId, limits]) => ({
          university_id: uniId,
          student_daily_ai_limit: Number(limits.studentDailyAiLimit || 20),
          faculty_daily_ai_limit: Number(limits.facultyDailyAiLimit || 60),
          updated_at: new Date().toISOString(),
        }));
        const { error } = await admin
          .from('tenant_role_ai_limits')
          .upsert(roleLimitRows, { onConflict: 'university_id' });
        assertRestOk('tenant_role_ai_limits', 'upsert', error);
      }
      if (snapshot.tenantUserAiLimitOverrides.length > 0) {
        const overrideRows = snapshot.tenantUserAiLimitOverrides.map(([key, ov]) => ({
          override_key: key,
          university_id: ov.universityId,
          user_uid: ov.userUid,
          daily_limit: Number(ov.limit),
          updated_at: new Date().toISOString(),
        }));
        const { error } = await admin
          .from('tenant_user_ai_limit_overrides')
          .upsert(overrideRows, { onConflict: 'override_key' });
        assertRestOk('tenant_user_ai_limit_overrides', 'upsert', error);
      }
      return true;
    } catch (err) {
      console.error('[supabaseDb] saveAuthSnapshotToDb (rest):', sanitizeDbError(err));
      return false;
    }
  }

  return false;
}

export async function recordUsedHashInDb(
  hashType: 'redeemed_token' | 'stripe_webhook_event' | 'invitation_code',
  hashValue: string
): Promise<'claimed' | 'duplicate' | 'skipped'> {
  const cleanType = String(hashType || '').trim();
  const cleanValue = String(hashValue || '').trim();
  if (!cleanType || !cleanValue) return 'skipped';

  const pool = getPgPool();
  if (pool) {
    try {
      await ensurePostgresSchema();
      const res = await pool.query(
        `insert into public.used_hashes (hash_type, hash_value)
         values ($1, $2)
         on conflict (hash_type, hash_value) do nothing
         returning hash_value`,
        [cleanType, cleanValue]
      );
      return res.rowCount && res.rowCount > 0 ? 'claimed' : 'duplicate';
    } catch (err) {
      console.error('[supabaseDb] recordUsedHashInDb (pg):', sanitizeDbError(err));
      return 'skipped';
    }
  }

  const admin = getSupabaseAdminClient();
  if (admin) {
    try {
      const existing = await admin
        .from('used_hashes')
        .select('hash_value')
        .eq('hash_type', cleanType)
        .eq('hash_value', cleanValue)
        .maybeSingle();
      if (existing.error) {
        console.error('[supabaseDb] recordUsedHashInDb (rest select):', sanitizeDbError(existing.error));
        return 'skipped';
      }
      if (existing.data) return 'duplicate';
      const ins = await admin
        .from('used_hashes')
        .insert({ hash_type: cleanType, hash_value: cleanValue });
      if (ins.error) {
        const code = String((ins.error as { code?: string }).code || '');
        if (code === '23505') return 'duplicate';
        console.error('[supabaseDb] recordUsedHashInDb (rest insert):', sanitizeDbError(ins.error));
        return 'skipped';
      }
      return 'claimed';
    } catch (err) {
      console.error('[supabaseDb] recordUsedHashInDb (rest):', sanitizeDbError(err));
      return 'skipped';
    }
  }

  return 'skipped';
}

export async function loadDevicesSnapshotFromDb(): Promise<PersistedDevicesSnapshot | null> {
  const pool = getPgPool();
  if (pool) {
    try {
      await ensurePostgresSchema();
      const [devRes, confirmRes] = await Promise.all([
        pool.query(`select email, payload from public.device_sessions`),
        pool.query(`select email from public.pending_signout_confirms`),
      ]);
      const devicesByEmail: Record<string, Array<Record<string, unknown>>> = {};
      for (const row of devRes.rows as Array<{ email: string; payload: Record<string, unknown> }>) {
        if (!devicesByEmail[row.email]) devicesByEmail[row.email] = [];
        devicesByEmail[row.email].push(row.payload);
      }
      return {
        devicesByEmail,
        pendingSignOutConfirmEmails: confirmRes.rows.map((r: { email: string }) => r.email),
      };
    } catch (err) {
      console.error('[supabaseDb] loadDevicesSnapshotFromDb (pg):', sanitizeDbError(err));
      return null;
    }
  }

  const admin = getSupabaseAdminClient();
  if (admin) {
    try {
      const [devRes, confirmRes] = await Promise.all([
        admin.from('device_sessions').select('email,payload'),
        admin.from('pending_signout_confirms').select('email'),
      ]);
      if (devRes.error) return null;
      const devicesByEmail: Record<string, Array<Record<string, unknown>>> = {};
      for (const row of (devRes.data || []) as Array<{ email: string; payload: Record<string, unknown> }>) {
        if (!devicesByEmail[row.email]) devicesByEmail[row.email] = [];
        devicesByEmail[row.email].push(row.payload);
      }
      return {
        devicesByEmail,
        pendingSignOutConfirmEmails: ((confirmRes.data || []) as Array<{ email: string }>).map((r) => r.email),
      };
    } catch {
      return null;
    }
  }

  return null;
}

export async function saveDevicesSnapshotToDb(snapshot: PersistedDevicesSnapshot): Promise<boolean> {
  const pool = getPgPool();
  if (pool) {
    try {
      await ensurePostgresSchema();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        for (const [email, list] of Object.entries(snapshot.devicesByEmail)) {
          const cleanEmail = email.trim().toLowerCase();
          for (const d of list) {
            const devId = String(d.deviceId || '').trim();
            if (!cleanEmail || !devId) continue;
            await client.query(
              `insert into public.device_sessions (email, device_id, payload, last_seen_at)
               values ($1, $2, $3::jsonb, now())
               on conflict (email, device_id) do update set
                 payload = excluded.payload,
                 last_seen_at = now()`,
              [cleanEmail, devId, JSON.stringify(d)]
            );
          }
        }
        for (const email of snapshot.pendingSignOutConfirmEmails) {
          await client.query(
            `insert into public.pending_signout_confirms (email) values ($1) on conflict do nothing`,
            [email.trim().toLowerCase()]
          );
        }
        await client.query('COMMIT');
        return true;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    } catch (err) {
      console.error('[supabaseDb] saveDevicesSnapshotToDb (pg):', sanitizeDbError(err));
      return false;
    }
  }

  const admin = getSupabaseAdminClient();
  if (admin) {
    try {
      const rows: Array<Record<string, unknown>> = [];
      for (const [email, list] of Object.entries(snapshot.devicesByEmail)) {
        const cleanEmail = email.trim().toLowerCase();
        for (const d of list) {
          const devId = String(d.deviceId || '').trim();
          if (!cleanEmail || !devId) continue;
          rows.push({
            email: cleanEmail,
            device_id: devId,
            payload: d,
            last_seen_at: new Date().toISOString(),
          });
        }
      }
      if (rows.length > 0) {
        const { error } = await admin.from('device_sessions').upsert(rows, { onConflict: 'email,device_id' });
        assertRestOk('device_sessions', 'upsert', error);
      }
      return true;
    } catch (err) {
      console.error('[supabaseDb] saveDevicesSnapshotToDb (rest):', sanitizeDbError(err));
      return false;
    }
  }

  return false;
}

export async function loadWorkspaceFromDb(): Promise<Record<string, unknown> | null> {
  const pool = getPgPool();
  if (pool) {
    try {
      await ensurePostgresSchema();
      const res = await pool.query(
        `select data from public.app_workspace_state where id = 'primary' limit 1`
      );
      if (res.rows.length === 0) return null;
      const d = (res.rows[0] as { data: unknown }).data;
      return d && typeof d === 'object' ? (d as Record<string, unknown>) : null;
    } catch (err) {
      console.error('[supabaseDb] loadWorkspaceFromDb (pg):', sanitizeDbError(err));
      return null;
    }
  }

  const admin = getSupabaseAdminClient();
  if (admin) {
    try {
      const { data, error } = await admin
        .from('app_workspace_state')
        .select('data')
        .eq('id', 'primary')
        .maybeSingle();
      if (error || !data?.data) return null;
      return typeof data.data === 'object' ? (data.data as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }

  return null;
}

export async function saveWorkspaceToDb(workspaceData: Record<string, unknown>): Promise<boolean> {
  const version = Number(workspaceData.version || 1);
  const listOf = (key: string): Array<Record<string, unknown>> =>
    Array.isArray(workspaceData[key]) ? (workspaceData[key] as Array<Record<string, unknown>>) : [];

  const universities = listOf('universities');
  const departments = listOf('departments');
  const courses = listOf('courses');
  const applications = listOf('uniApplications');
  const intakes = listOf('applicantIntakes');
  const billing = listOf('billing');
  const auditLogs = listOf('auditLogs');

  const pool = getPgPool();
  if (pool) {
    try {
      await ensurePostgresSchema();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `insert into public.app_workspace_state (id, version, data, updated_at)
           values ('primary', $1, $2::jsonb, now())
           on conflict (id) do update set
             version = excluded.version,
             data = excluded.data,
             updated_at = now()`,
          [version, JSON.stringify(workspaceData)]
        );

        for (const u of universities) {
          const id = String(u.id || '').trim();
          const name = String(u.name || '').trim();
          const code = String(u.code || '').trim();
          if (!id || !name || !code) continue;
          await client.query(
            `insert into public.universities
               (id, name, code, official_email, website, location, logo_text, status, suspension_reason,
                subscription_tier, subscription_status, custom_plan_config, start_date, end_date,
                active_admin_count, ai_daily_quota, ai_requests_today, student_daily_ai_limit,
                faculty_daily_ai_limit, grade_scale, grade_scale_file_name, grade_scale_updated_at, updated_at)
             values
               ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14,$15,$16,$17,$18,$19,$20::jsonb,$21,$22,now())
             on conflict (id) do update set
               name = excluded.name,
               code = excluded.code,
               official_email = excluded.official_email,
               website = excluded.website,
               location = excluded.location,
               logo_text = excluded.logo_text,
               status = excluded.status,
               suspension_reason = excluded.suspension_reason,
               subscription_tier = excluded.subscription_tier,
               subscription_status = excluded.subscription_status,
               custom_plan_config = excluded.custom_plan_config,
               start_date = excluded.start_date,
               end_date = excluded.end_date,
               active_admin_count = excluded.active_admin_count,
               ai_daily_quota = excluded.ai_daily_quota,
               ai_requests_today = excluded.ai_requests_today,
               student_daily_ai_limit = excluded.student_daily_ai_limit,
               faculty_daily_ai_limit = excluded.faculty_daily_ai_limit,
               grade_scale = excluded.grade_scale,
               grade_scale_file_name = excluded.grade_scale_file_name,
               grade_scale_updated_at = excluded.grade_scale_updated_at,
               updated_at = now()`,
            [
              id,
              name,
              code,
              String(u.officialEmail || `${code.toLowerCase()}@institution.edu`),
              String(u.website || ''),
              String(u.location || ''),
              String(u.logoText || code),
              u.status === 'suspended' ? 'suspended' : u.status === 'pending' ? 'pending' : 'active',
              u.suspensionReason ? String(u.suspensionReason) : null,
              String(u.subscriptionTier || 'plan_all_inclusive'),
              String(u.subscriptionStatus || 'active'),
              u.customPlanConfig ? JSON.stringify(u.customPlanConfig) : null,
              u.startDate ? String(u.startDate) : null,
              u.endDate ? String(u.endDate) : null,
              Number(u.activeAdminCount || 0),
              Number(u.aiDailyQuota || 1000),
              Number(u.aiRequestsToday || 0),
              typeof u.studentDailyAiLimit === 'number' ? u.studentDailyAiLimit : null,
              typeof u.facultyDailyAiLimit === 'number' ? u.facultyDailyAiLimit : null,
              Array.isArray(u.gradeScale) ? JSON.stringify(u.gradeScale) : null,
              u.gradeScaleFileName ? String(u.gradeScaleFileName) : null,
              u.gradeScaleUpdatedAt ? String(u.gradeScaleUpdatedAt) : null,
            ]
          );
        }

        for (const d of departments) {
          const id = String(d.id || '').trim();
          const uniId = String(d.universityId || '').trim();
          if (!id || !uniId) continue;
          await client.query(
            `insert into public.departments (id, university_id, name, code, payload, updated_at)
             values ($1, $2, $3, $4, $5::jsonb, now())
             on conflict (id) do update set
               university_id = excluded.university_id,
               name = excluded.name,
               code = excluded.code,
               payload = excluded.payload,
               updated_at = now()`,
            [id, uniId, String(d.name || ''), String(d.code || ''), JSON.stringify(d)]
          );
        }

        for (const c of courses) {
          const id = String(c.id || '').trim();
          const uniId = String(c.universityId || '').trim();
          if (!id || !uniId) continue;
          await client.query(
            `insert into public.courses (id, university_id, department_id, code, title, teacher_uid, payload, updated_at)
             values ($1, $2, $3, $4, $5, $6, $7::jsonb, now())
             on conflict (id) do update set
               university_id = excluded.university_id,
               department_id = excluded.department_id,
               code = excluded.code,
               title = excluded.title,
               teacher_uid = excluded.teacher_uid,
               payload = excluded.payload,
               updated_at = now()`,
            [
              id,
              uniId,
              c.departmentId ? String(c.departmentId) : null,
              String(c.code || ''),
              String(c.title || ''),
              c.teacherUid ? String(c.teacherUid) : null,
              JSON.stringify(c),
            ]
          );
        }

        for (const app of applications) {
          const id = String(app.id || '').trim();
          if (!id) continue;
          await client.query(
            `insert into public.university_applications (id, university_name, official_email, status, payload, updated_at)
             values ($1, $2, $3, $4, $5::jsonb, now())
             on conflict (id) do update set
               university_name = excluded.university_name,
               official_email = excluded.official_email,
               status = excluded.status,
               payload = excluded.payload,
               updated_at = now()`,
            [
              id,
              String(app.universityName || ''),
              String(app.officialEmail || ''),
              String(app.status || 'Pending'),
              JSON.stringify(app),
            ]
          );
        }

        for (const intake of intakes) {
          const id = String(intake.id || '').trim();
          const uniId = String(intake.universityId || '').trim();
          if (!id || !uniId) continue;
          await client.query(
            `insert into public.applicant_intakes (id, university_id, email, role_requested, status, payload, updated_at)
             values ($1, $2, $3, $4, $5, $6::jsonb, now())
             on conflict (id) do update set
               university_id = excluded.university_id,
               email = excluded.email,
               role_requested = excluded.role_requested,
               status = excluded.status,
               payload = excluded.payload,
               updated_at = now()`,
            [
              id,
              uniId,
              String(intake.email || ''),
              String(intake.roleRequested || 'student'),
              String(intake.status || 'pending'),
              JSON.stringify(intake),
            ]
          );
        }

        for (const tx of billing) {
          const id = String(tx.id || '').trim();
          const uniId = String(tx.universityId || '').trim();
          if (!id || !uniId) continue;
          await client.query(
            `insert into public.billing_transactions (id, university_id, invoice_number, status, amount, currency, payload, updated_at)
             values ($1, $2, $3, $4, $5, $6, $7::jsonb, now())
             on conflict (id) do update set
               university_id = excluded.university_id,
               invoice_number = excluded.invoice_number,
               status = excluded.status,
               amount = excluded.amount,
               currency = excluded.currency,
               payload = excluded.payload,
               updated_at = now()`,
            [
              id,
              uniId,
              String(tx.invoiceNumber || ''),
              String(tx.status || 'pending'),
              Number(tx.amount || 0),
              String(tx.currency || 'USD'),
              JSON.stringify(tx),
            ]
          );
        }

        for (const log of auditLogs.slice(0, 200)) {
          const id = String(log.id || '').trim();
          const uniId = String(log.universityId || 'platform').trim();
          if (!id) continue;
          await client.query(
            `insert into public.audit_logs (id, university_id, actor_email, action, payload)
             values ($1, $2, $3, $4, $5::jsonb)
             on conflict (id) do nothing`,
            [id, uniId, String(log.actorEmail || ''), String(log.action || ''), JSON.stringify(log)]
          );
        }

        await client.query('COMMIT');
        return true;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    } catch (err) {
      console.error('[supabaseDb] saveWorkspaceToDb (pg):', sanitizeDbError(err));
      return false;
    }
  }

  const admin = getSupabaseAdminClient();
  if (admin) {
    try {
      const nowIso = new Date().toISOString();
      const { error: wsErr } = await admin.from('app_workspace_state').upsert(
        {
          id: 'primary',
          version,
          data: workspaceData,
          updated_at: nowIso,
        },
        { onConflict: 'id' }
      );
      assertRestOk('app_workspace_state', 'upsert', wsErr);

      // Keep normalized relational tables synced in supabase_rest mode too
      const uniRows = universities
        .map((u) => {
          const id = String(u.id || '').trim();
          const name = String(u.name || '').trim();
          const code = String(u.code || '').trim();
          if (!id || !name || !code) return null;
          return {
            id,
            name,
            code,
            official_email: String(u.officialEmail || ''),
            website: String(u.website || ''),
            location: String(u.location || ''),
            logo_text: String(u.logoText || code),
            status: u.status === 'suspended' ? 'suspended' : u.status === 'pending' ? 'pending' : 'active',
            suspension_reason: u.suspensionReason ? String(u.suspensionReason) : null,
            subscription_tier: String(u.subscriptionTier || 'plan_all_inclusive'),
            subscription_status: String(u.subscriptionStatus || 'active'),
            custom_plan_config: u.customPlanConfig ?? null,
            start_date: u.startDate ? String(u.startDate) : null,
            end_date: u.endDate ? String(u.endDate) : null,
            active_admin_count: Number(u.activeAdminCount || 0),
            ai_daily_quota: Number(u.aiDailyQuota || 1000),
            ai_requests_today: Number(u.aiRequestsToday || 0),
            student_daily_ai_limit: typeof u.studentDailyAiLimit === 'number' ? u.studentDailyAiLimit : null,
            faculty_daily_ai_limit: typeof u.facultyDailyAiLimit === 'number' ? u.facultyDailyAiLimit : null,
            grade_scale: Array.isArray(u.gradeScale) ? u.gradeScale : null,
            grade_scale_file_name: u.gradeScaleFileName ? String(u.gradeScaleFileName) : null,
            grade_scale_updated_at: u.gradeScaleUpdatedAt ? String(u.gradeScaleUpdatedAt) : null,
            updated_at: nowIso,
          };
        })
        .filter((r): r is NonNullable<typeof r> => r !== null);
      if (uniRows.length > 0) {
        const { error } = await admin.from('universities').upsert(uniRows, { onConflict: 'id' });
        assertRestOk('universities', 'upsert', error);
      }

      const deptRows = departments
        .map((d) => {
          const id = String(d.id || '').trim();
          const uniId = String(d.universityId || '').trim();
          if (!id || !uniId) return null;
          return { id, university_id: uniId, name: String(d.name || ''), code: String(d.code || ''), payload: d, updated_at: nowIso };
        })
        .filter((r): r is NonNullable<typeof r> => r !== null);
      if (deptRows.length > 0) {
        const { error } = await admin.from('departments').upsert(deptRows, { onConflict: 'id' });
        assertRestOk('departments', 'upsert', error);
      }

      const courseRows = courses
        .map((c) => {
          const id = String(c.id || '').trim();
          const uniId = String(c.universityId || '').trim();
          if (!id || !uniId) return null;
          return {
            id,
            university_id: uniId,
            department_id: c.departmentId ? String(c.departmentId) : null,
            code: String(c.code || ''),
            title: String(c.title || ''),
            teacher_uid: c.teacherUid ? String(c.teacherUid) : null,
            payload: c,
            updated_at: nowIso,
          };
        })
        .filter((r): r is NonNullable<typeof r> => r !== null);
      if (courseRows.length > 0) {
        const { error } = await admin.from('courses').upsert(courseRows, { onConflict: 'id' });
        assertRestOk('courses', 'upsert', error);
      }

      const appRows = applications
        .map((app) => {
          const id = String(app.id || '').trim();
          if (!id) return null;
          return {
            id,
            university_name: String(app.universityName || ''),
            official_email: String(app.officialEmail || ''),
            status: String(app.status || 'Pending'),
            payload: app,
            updated_at: nowIso,
          };
        })
        .filter((r): r is NonNullable<typeof r> => r !== null);
      if (appRows.length > 0) {
        const { error } = await admin.from('university_applications').upsert(appRows, { onConflict: 'id' });
        assertRestOk('university_applications', 'upsert', error);
      }

      const intakeRows = intakes
        .map((intake) => {
          const id = String(intake.id || '').trim();
          const uniId = String(intake.universityId || '').trim();
          if (!id || !uniId) return null;
          return {
            id,
            university_id: uniId,
            email: String(intake.email || ''),
            role_requested: String(intake.roleRequested || 'student'),
            status: String(intake.status || 'pending'),
            payload: intake,
            updated_at: nowIso,
          };
        })
        .filter((r): r is NonNullable<typeof r> => r !== null);
      if (intakeRows.length > 0) {
        const { error } = await admin.from('applicant_intakes').upsert(intakeRows, { onConflict: 'id' });
        assertRestOk('applicant_intakes', 'upsert', error);
      }

      const billingRows = billing
        .map((tx) => {
          const id = String(tx.id || '').trim();
          const uniId = String(tx.universityId || '').trim();
          if (!id || !uniId) return null;
          return {
            id,
            university_id: uniId,
            invoice_number: String(tx.invoiceNumber || ''),
            status: String(tx.status || 'pending'),
            amount: Number(tx.amount || 0),
            currency: String(tx.currency || 'USD'),
            payload: tx,
            updated_at: nowIso,
          };
        })
        .filter((r): r is NonNullable<typeof r> => r !== null);
      if (billingRows.length > 0) {
        const { error } = await admin.from('billing_transactions').upsert(billingRows, { onConflict: 'id' });
        assertRestOk('billing_transactions', 'upsert', error);
      }

      const auditRows = auditLogs
        .slice(0, 200)
        .map((log) => {
          const id = String(log.id || '').trim();
          if (!id) return null;
          return {
            id,
            university_id: String(log.universityId || 'platform').trim(),
            actor_email: String(log.actorEmail || ''),
            action: String(log.action || ''),
            payload: log,
          };
        })
        .filter((r): r is NonNullable<typeof r> => r !== null);
      if (auditRows.length > 0) {
        const { error } = await admin.from('audit_logs').upsert(auditRows, { onConflict: 'id', ignoreDuplicates: true });
        assertRestOk('audit_logs', 'upsert', error);
      }

      return true;
    } catch (err) {
      console.error('[supabaseDb] saveWorkspaceToDb (rest):', sanitizeDbError(err));
      return false;
    }
  }

  return false;
}

export async function resetAllDbTables(preservedSuperAdminEmail: string): Promise<boolean> {
  const cleanSuper = preservedSuperAdminEmail.trim().toLowerCase();
  const pool = getPgPool();
  if (pool) {
    try {
      await ensurePostgresSchema();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(`delete from public.user_profiles where email <> $1`, [cleanSuper]);
        await client.query('delete from public.audit_logs');
        await client.query('delete from public.billing_transactions');
        await client.query('delete from public.applicant_intakes');
        await client.query('delete from public.university_applications');
        await client.query('delete from public.courses');
        await client.query('delete from public.departments');
        await client.query('delete from public.invitations');
        await client.query('delete from public.admin_activations');
        await client.query('delete from public.student_activations');
        await client.query('delete from public.used_hashes');
        await client.query('delete from public.tenant_plans');
        await client.query('delete from public.tenant_role_ai_limits');
        await client.query('delete from public.tenant_user_ai_limit_overrides');
        await client.query('delete from public.pending_signout_confirms');
        await client.query('delete from public.universities');
        await client.query('delete from public.app_workspace_state');
        await client.query(`delete from public.device_sessions where email <> $1`, [cleanSuper]);
        await client.query('COMMIT');
        return true;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    } catch (err) {
      console.error('[supabaseDb] resetAllDbTables (pg):', sanitizeDbError(err));
      return false;
    }
  }

  const admin = getSupabaseAdminClient();
  if (admin) {
    try {
      const results = await Promise.all([
        admin.from('user_profiles').delete().neq('email', cleanSuper),
        admin.from('universities').delete().neq('id', ''),
        admin.from('invitations').delete().neq('id', ''),
        admin.from('admin_activations').delete().neq('email', ''),
        admin.from('student_activations').delete().neq('email', ''),
        admin.from('used_hashes').delete().neq('hash_value', ''),
        admin.from('tenant_plans').delete().neq('university_id', ''),
        admin.from('tenant_role_ai_limits').delete().neq('university_id', ''),
        admin.from('tenant_user_ai_limit_overrides').delete().neq('override_key', ''),
        admin.from('device_sessions').delete().neq('email', cleanSuper),
        admin.from('pending_signout_confirms').delete().neq('email', ''),
        admin.from('departments').delete().neq('id', ''),
        admin.from('courses').delete().neq('id', ''),
        admin.from('university_applications').delete().neq('id', ''),
        admin.from('applicant_intakes').delete().neq('id', ''),
        admin.from('billing_transactions').delete().neq('id', ''),
        admin.from('audit_logs').delete().neq('id', ''),
        admin.from('app_workspace_state').delete().eq('id', 'primary'),
      ]);
      const tableNames = [
        'user_profiles', 'universities', 'invitations', 'admin_activations', 'student_activations',
        'used_hashes', 'tenant_plans', 'tenant_role_ai_limits', 'tenant_user_ai_limit_overrides',
        'device_sessions', 'pending_signout_confirms', 'departments', 'courses',
        'university_applications', 'applicant_intakes', 'billing_transactions', 'audit_logs', 'app_workspace_state',
      ];
      for (let i = 0; i < results.length; i++) {
        assertRestOk(tableNames[i], 'delete', results[i].error);
      }
      return true;
    } catch (err) {
      console.error('[supabaseDb] resetAllDbTables (rest):', sanitizeDbError(err));
      return false;
    }
  }

  return false;
}
