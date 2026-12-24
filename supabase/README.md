# AutoQuiz Pro — Supabase Setup Guide

This application uses **Supabase PostgreSQL** for all persistent storage and **Supabase Auth (Google + Email/Password)** for authentication. All data access goes through the Express backend (`server.ts` / `server/supabaseDb.ts`).

## 1. Required Secrets (AI Studio Settings → Secrets)

Set these secrets (never commit real values to code or `.env`):

| Secret Name | Purpose | Scope |
|---|---|---|
| `DATABASE_URL` | Supabase PostgreSQL connection URI (use the **pooler** URI) | Server-only |
| `SUPABASE_URL` | Your Supabase project URL (`https://<ref>.supabase.co`) | Public |
| `SUPABASE_ANON_KEY` | Your Supabase anon / publishable key | Public |
| `SUPABASE_SERVICE_ROLE_KEY` | Service role key to sync activated users into Supabase Auth and fallback REST queries | Server-only |
| `SUPER_ADMIN_EMAIL` | Google/Email address granted initial Super Admin access | Server-only |

## 2. Database Schema

The server automatically creates and verifies all 18 tables idempotently on first PostgreSQL connection. To inspect or apply the schema manually, paste `supabase/migrations/001_initial_schema.sql` into the **Supabase SQL Editor** and run it.

Every table has **Row Level Security (RLS)** enabled and direct `anon` / `authenticated` privileges revoked so data cannot leak through the browser anon key.

## 3. Authentication Providers

In **Supabase Dashboard → Authentication**:

1. **Providers**: Enable **Google** and **Email**.
2. **URL Configuration → Redirect URLs**: Add both your development URL and your shared/production app URL.

## 4. Persistence Guarantee

- All auth state, user profiles, invitations, activation tokens, device sessions, and workspace data are persisted to PostgreSQL using **non-destructive upserts**.
- Server startup hydrates state from PostgreSQL before accepting requests.
- Critical routes (`sync`, `activation`, `delete-user`, and `reset-all-data`) await database persistence before responding so browser refreshes never lose saved data.
