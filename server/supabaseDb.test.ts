import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getDbBackendMode,
  getPublicAuthConfig,
  verifySupabaseAccessToken,
} from './supabaseDb.ts';

test('getDbBackendMode prefers postgres, then supabase_rest, then local_fallback', () => {
  const prevDb = process.env.DATABASE_URL;
  const prevUrl = process.env.SUPABASE_URL;
  const prevRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
  try {
    delete process.env.DATABASE_URL;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    assert.equal(getDbBackendMode(), 'local_fallback');

    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'role-key';
    assert.equal(getDbBackendMode(), 'supabase_rest');

    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/postgres';
    assert.equal(getDbBackendMode(), 'postgres');
  } finally {
    if (prevDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDb;
    if (prevUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = prevUrl;
    if (prevRole === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevRole;
  }
});

test('getPublicAuthConfig never leaks service role key or DATABASE_URL', () => {
  const prevDb = process.env.DATABASE_URL;
  const prevRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const prevUrl = process.env.SUPABASE_URL;
  const prevAnon = process.env.SUPABASE_ANON_KEY;
  try {
    process.env.DATABASE_URL = 'postgresql://secret:supersecret@db.example/postgres';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'super_secret_service_role_key';
    process.env.SUPABASE_URL = 'https://demo.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'public_anon_key';

    const cfg = getPublicAuthConfig() as unknown as Record<string, unknown>;
    assert.equal(cfg.provider, 'supabase');
    assert.equal(cfg.supabaseUrl, 'https://demo.supabase.co');
    assert.equal(cfg.supabaseAnonKey, 'public_anon_key');
    assert.equal(cfg.authConfigured, true);
    assert.equal(cfg.dbConfigured, true);
    assert.equal(cfg.dbMode, 'postgres');
    const serialized = JSON.stringify(cfg);
    assert.equal(serialized.includes('supersecret'), false);
    assert.equal(serialized.includes('super_secret_service_role_key'), false);
  } finally {
    if (prevDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDb;
    if (prevRole === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevRole;
    if (prevUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = prevUrl;
    if (prevAnon === undefined) delete process.env.SUPABASE_ANON_KEY;
    else process.env.SUPABASE_ANON_KEY = prevAnon;
  }
});

test('verifySupabaseAccessToken rejects malformed non-JWT tokens safely', async () => {
  assert.equal(await verifySupabaseAccessToken(''), null);
  assert.equal(await verifySupabaseAccessToken('not-a-jwt'), null);
  assert.equal(await verifySupabaseAccessToken('a.b'), null);
});
