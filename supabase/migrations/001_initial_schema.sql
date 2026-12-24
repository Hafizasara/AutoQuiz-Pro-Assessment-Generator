-- AutoQuiz Pro — Complete Supabase PostgreSQL Schema
-- Safe to run repeatedly (idempotent). Also executed automatically by server/supabaseDb.ts when DATABASE_URL is set.
-- Security: Row Level Security (RLS) is enabled and direct anon/authenticated privileges are revoked on every table.
-- All reads/writes go through the authenticated Express server using DATABASE_URL or SUPABASE_SERVICE_ROLE_KEY.

create table if not exists public.universities (
  id text primary key,
  name text not null,
  code text not null,
  official_email text not null,
  website text default '',
  location text default '',
  logo_text text default '',
  status text not null default 'active' check (status in ('pending', 'active', 'suspended')),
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
);

create table if not exists public.user_profiles (
  email text primary key,
  uid text not null unique,
  auth_user_id uuid unique,
  display_name text not null,
  role text not null check (role in ('super_admin', 'university_admin', 'teacher', 'student')),
  university_id text not null default 'platform',
  department_id text,
  allowed_department_ids jsonb not null default '[]'::jsonb,
  assigned_course_ids jsonb not null default '[]'::jsonb,
  is_initial_university_admin boolean not null default false,
  permissions jsonb not null default '[]'::jsonb,
  password_hash text not null default '',
  status text not null default 'active' check (status in ('active', 'suspended', 'pending')),
  activation_status text not null default 'active' check (activation_status in ('active', 'pending', 'revoked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_user_profiles_university_id on public.user_profiles (university_id);
create index if not exists idx_user_profiles_role on public.user_profiles (role);
create index if not exists idx_user_profiles_uid on public.user_profiles (uid);

create table if not exists public.invitations (
  id text primary key,
  code_hash text not null unique,
  email text not null,
  display_name text not null default '',
  role text not null check (role in ('super_admin', 'university_admin', 'teacher', 'student')),
  university_id text not null default 'uni_default',
  payload jsonb not null default '{}'::jsonb,
  expires_at_ms bigint not null,
  used_at_ms bigint,
  revoked boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_invitations_email on public.invitations (email);
create index if not exists idx_invitations_university_id on public.invitations (university_id);

create table if not exists public.admin_activations (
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
);

create table if not exists public.student_activations (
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
);

create table if not exists public.used_hashes (
  hash_type text not null check (hash_type in ('password', 'invitation_code')),
  hash_value text not null,
  created_at timestamptz not null default now(),
  primary key (hash_type, hash_value)
);

create table if not exists public.tenant_plans (
  university_id text primary key,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.tenant_role_ai_limits (
  university_id text primary key,
  student_daily_ai_limit integer not null default 20,
  faculty_daily_ai_limit integer not null default 60,
  updated_at timestamptz not null default now()
);

create table if not exists public.tenant_user_ai_limit_overrides (
  override_key text primary key,
  university_id text not null,
  user_uid text not null,
  daily_limit integer not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.device_sessions (
  email text not null,
  device_id text not null,
  payload jsonb not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (email, device_id)
);

create table if not exists public.pending_signout_confirms (
  email text primary key,
  created_at timestamptz not null default now()
);

create table if not exists public.departments (
  id text primary key,
  university_id text not null,
  name text not null,
  code text not null,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists idx_departments_university_id on public.departments (university_id);

create table if not exists public.courses (
  id text primary key,
  university_id text not null,
  department_id text,
  code text not null,
  title text not null,
  teacher_uid text,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists idx_courses_university_id on public.courses (university_id);

create table if not exists public.university_applications (
  id text primary key,
  university_name text not null,
  official_email text not null,
  status text not null default 'Pending',
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.applicant_intakes (
  id text primary key,
  university_id text not null,
  email text not null,
  role_requested text not null,
  status text not null default 'pending',
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists idx_applicant_intakes_university_id on public.applicant_intakes (university_id);

create table if not exists public.billing_transactions (
  id text primary key,
  university_id text not null,
  invoice_number text not null default '',
  status text not null default 'pending',
  amount numeric not null default 0,
  currency text not null default 'USD',
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists idx_billing_transactions_university_id on public.billing_transactions (university_id);

create table if not exists public.audit_logs (
  id text primary key,
  university_id text not null,
  actor_email text not null default '',
  action text not null default '',
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_logs_university_id on public.audit_logs (university_id);

create table if not exists public.app_workspace_state (
  id text primary key default 'primary',
  version bigint not null default 1,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Security Hardening: Enable RLS + revoke direct browser access on all tables.
alter table public.universities enable row level security;
alter table public.user_profiles enable row level security;
alter table public.invitations enable row level security;
alter table public.admin_activations enable row level security;
alter table public.student_activations enable row level security;
alter table public.used_hashes enable row level security;
alter table public.tenant_plans enable row level security;
alter table public.tenant_role_ai_limits enable row level security;
alter table public.tenant_user_ai_limit_overrides enable row level security;
alter table public.device_sessions enable row level security;
alter table public.pending_signout_confirms enable row level security;
alter table public.departments enable row level security;
alter table public.courses enable row level security;
alter table public.university_applications enable row level security;
alter table public.applicant_intakes enable row level security;
alter table public.billing_transactions enable row level security;
alter table public.audit_logs enable row level security;
alter table public.app_workspace_state enable row level security;

revoke all on table public.universities from anon, authenticated;
revoke all on table public.user_profiles from anon, authenticated;
revoke all on table public.invitations from anon, authenticated;
revoke all on table public.admin_activations from anon, authenticated;
revoke all on table public.student_activations from anon, authenticated;
revoke all on table public.used_hashes from anon, authenticated;
revoke all on table public.tenant_plans from anon, authenticated;
revoke all on table public.tenant_role_ai_limits from anon, authenticated;
revoke all on table public.tenant_user_ai_limit_overrides from anon, authenticated;
revoke all on table public.device_sessions from anon, authenticated;
revoke all on table public.pending_signout_confirms from anon, authenticated;
revoke all on table public.departments from anon, authenticated;
revoke all on table public.courses from anon, authenticated;
revoke all on table public.university_applications from anon, authenticated;
revoke all on table public.applicant_intakes from anon, authenticated;
revoke all on table public.billing_transactions from anon, authenticated;
revoke all on table public.audit_logs from anon, authenticated;
revoke all on table public.app_workspace_state from anon, authenticated;
