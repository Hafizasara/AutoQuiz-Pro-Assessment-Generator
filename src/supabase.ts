import { createClient, type Session, type SupabaseClient, type User } from '@supabase/supabase-js';

export interface SupabaseAuthUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string | null;
  emailVerified: boolean;
}

export interface SupabasePublicConfigResponse {
  provider: 'supabase';
  supabaseUrl: string;
  supabaseAnonKey: string;
  authConfigured: boolean;
  dbConfigured: boolean;
  dbMode: 'postgres' | 'supabase_rest' | 'local_fallback';
}

let supabaseClient: SupabaseClient | null = null;
let initPromise: Promise<SupabaseClient | null> | null = null;
let cachedConfig: SupabasePublicConfigResponse | null = null;
let currentUserCache: SupabaseAuthUser | null = null;
let currentSessionCache: Session | null = null;
const authListeners = new Set<(user: SupabaseAuthUser | null) => void>();

function mapUser(user: User | null): SupabaseAuthUser | null {
  if (!user || !user.email) return null;
  const meta = (user.user_metadata || {}) as Record<string, unknown>;
  const displayName =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    user.email.split('@')[0];
  const photoURL =
    (typeof meta.avatar_url === 'string' && meta.avatar_url.trim()) ||
    (typeof meta.picture === 'string' && meta.picture.trim()) ||
    null;
  return {
    uid: user.id,
    email: user.email.trim().toLowerCase(),
    displayName,
    photoURL,
    emailVerified: Boolean(user.email_confirmed_at || meta.email_verified === true),
  };
}

function notifyAuthListeners(session: Session | null) {
  currentSessionCache = session;
  currentUserCache = mapUser(session?.user || null);
  for (const listener of authListeners) {
    try {
      listener(currentUserCache);
    } catch {
      // Isolate listener errors
    }
  }
}

export async function fetchSupabasePublicConfig(): Promise<SupabasePublicConfigResponse> {
  if (cachedConfig) return cachedConfig;

  const viteEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env || {};
  const fallbackUrl = (viteEnv.VITE_SUPABASE_URL || '').trim();
  const fallbackKey = (
    viteEnv.VITE_SUPABASE_ANON_KEY ||
    viteEnv.VITE_SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();

  // If Vite env vars are already baked in at build time, return immediately without blocking on /api/config/auth
  if (fallbackUrl && fallbackKey) {
    cachedConfig = {
      provider: 'supabase',
      supabaseUrl: fallbackUrl,
      supabaseAnonKey: fallbackKey,
      authConfigured: true,
      dbConfigured: true,
      dbMode: 'supabase_rest',
    };
    return cachedConfig;
  }

  try {
    const res = await fetch('/api/config/auth', { cache: 'no-store' });
    if (res.ok) {
      const data = (await res.json()) as Partial<SupabasePublicConfigResponse>;
      const supabaseUrl = (data.supabaseUrl || fallbackUrl || '').trim();
      const supabaseAnonKey = (data.supabaseAnonKey || fallbackKey || '').trim();
      cachedConfig = {
        provider: 'supabase',
        supabaseUrl,
        supabaseAnonKey,
        authConfigured: Boolean(supabaseUrl && supabaseAnonKey),
        dbConfigured: Boolean(data.dbConfigured),
        dbMode: data.dbMode || 'local_fallback',
      };
      return cachedConfig;
    }
  } catch {
    // Fall back to Vite env vars
  }

  cachedConfig = {
    provider: 'supabase',
    supabaseUrl: fallbackUrl,
    supabaseAnonKey: fallbackKey,
    authConfigured: Boolean(fallbackUrl && fallbackKey),
    dbConfigured: false,
    dbMode: 'local_fallback',
  };
  return cachedConfig;
}

const OAUTH_CHANNEL_NAME = 'supabase_oauth_callback';
const OAUTH_STORAGE_KEY = '__supabase_oauth_cb__';
const OAUTH_POPUP_NAME = 'supabase_google_oauth';

function tryRelayOAuthCallbackToOpener(): boolean {
  if (typeof window === 'undefined') return false;
  const search = window.location.search || '';
  const hash = window.location.hash || '';
  const hasOAuthParams =
    /[?&](code|error|error_description)=/.test(search) ||
    /[#&](access_token|refresh_token|error|error_description)=/.test(hash);
  if (!hasOAuthParams) return false;

  const isPopup = Boolean((window.opener && !window.opener.closed) || window.name === OAUTH_POPUP_NAME);
  if (!isPopup) return false;

  const payload = { type: 'SUPABASE_OAUTH_CALLBACK', search, hash };
  try {
    if (window.opener && !window.opener.closed) {
      window.opener.postMessage(payload, window.location.origin);
    }
  } catch {
    // Ignore COOP errors
  }
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(OAUTH_CHANNEL_NAME);
      ch.postMessage(payload);
      ch.close();
    }
  } catch {
    // Ignore unsupported BroadcastChannel
  }
  try {
    window.localStorage.setItem(OAUTH_STORAGE_KEY, JSON.stringify({ ...payload, ts: Date.now() }));
  } catch {
    // Ignore storage errors
  }
  try {
    window.close();
  } catch {
    // Ignore close errors
  }
  return true;
}

export async function getSupabaseClient(): Promise<SupabaseClient | null> {
  if (tryRelayOAuthCallbackToOpener()) {
    return null;
  }
  if (supabaseClient) return supabaseClient;
  if (!initPromise) {
    initPromise = (async () => {
      const cfg = await fetchSupabasePublicConfig();
      if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
        return null;
      }
      const client = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
        auth: {
          flowType: 'pkce',
          detectSessionInUrl: true,
          persistSession: true,
          autoRefreshToken: true,
        },
      });
      supabaseClient = client;
      client.auth.onAuthStateChange((_event, session) => {
        notifyAuthListeners(session);
      });
      const { data } = await client.auth.getSession();
      notifyAuthListeners(data.session || null);
      return client;
    })();
  }
  return initPromise;
}

export async function getCurrentSupabaseAccessToken(): Promise<string | null> {
  if (currentSessionCache?.access_token) {
    return currentSessionCache.access_token;
  }
  const client = await getSupabaseClient();
  if (!client) return null;
  const { data } = await client.auth.getSession();
  if (data.session?.access_token) {
    currentSessionCache = data.session;
    currentUserCache = mapUser(data.session.user);
    return data.session.access_token;
  }
  return null;
}

export function onSupabaseAuthChange(listener: (user: SupabaseAuthUser | null) => void): () => void {
  authListeners.add(listener);
  void getSupabaseClient().then((client) => {
    if (!client) {
      listener(null);
      return;
    }
    listener(currentUserCache);
  });
  return () => {
    authListeners.delete(listener);
  };
}

export async function signInWithGoogleSupabase(): Promise<{ ok: boolean; error?: string }> {
  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;

  // Outside an iframe (e.g. localhost or standalone tab), use a normal full-page redirect
  // to avoid popup/COOP errors such as "Google sign-in window was closed before completing."
  if (!isInIframe) {
    const client = await getSupabaseClient();
    if (!client) {
      return {
        ok: false,
        error:
          'Supabase Auth is not configured yet. Set SUPABASE_URL and SUPABASE_ANON_KEY in Settings → Secrets.',
      };
    }
    const { data, error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin,
        queryParams: {
          prompt: 'select_account',
        },
      },
    });
    if (error) {
      return { ok: false, error: error.message || 'Unable to start Google sign-in.' };
    }
    if (data?.url) {
      window.location.assign(data.url);
    }
    return { ok: true };
  }

  const width = 520;
  const height = 640;
  const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
  const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
  const popupFeatures = `popup=yes,width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`;

  // Open popup synchronously inside the user click gesture to prevent popup blocking
  const popup = window.open('about:blank', OAUTH_POPUP_NAME, popupFeatures);

  const client = await getSupabaseClient();
  if (!client) {
    popup?.close();
    return {
      ok: false,
      error:
        'Supabase Auth is not configured yet. Set SUPABASE_URL and SUPABASE_ANON_KEY in Settings → Secrets.',
    };
  }

  // Create a short-lived single-use server relay so callbacks work even when COOP clears window.opener or iframe storage is partitioned
  let relayId: string | null = null;
  try {
    const relayRes = await fetch('/api/auth/oauth-relay/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    if (relayRes.ok) {
      const relayData = (await relayRes.json()) as { ok?: boolean; relayId?: string };
      if (relayData.ok && typeof relayData.relayId === 'string') {
        relayId = relayData.relayId;
      }
    }
  } catch {
    // Continue with client channels as fallback
  }

  const callbackUrl = relayId
    ? `${window.location.origin}/auth/callback?relay=${encodeURIComponent(relayId)}`
    : `${window.location.origin}/auth/callback`;

  const { data, error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: callbackUrl,
      skipBrowserRedirect: true,
      queryParams: {
        prompt: 'select_account',
      },
    },
  });
  if (error || !data?.url) {
    popup?.close();
    return { ok: false, error: error?.message || 'Unable to start Google sign-in.' };
  }

  if (!popup) {
    if (!isInIframe) {
      window.location.assign(data.url);
      return { ok: true };
    }
    return {
      ok: false,
      error: 'Popup window was blocked by your browser. Please allow popups for this site and try Sign in with Google again.',
    };
  }

  try {
    popup.location.replace(data.url);
    popup.focus();
  } catch {
    popup.close();
    return {
      ok: false,
      error: 'Could not open the Google sign-in popup window. Please allow popups and try again.',
    };
  }

  return await new Promise<{ ok: boolean; error?: string }>((resolve) => {
    let settled = false;
    let handling = false;
    let broadcastChannel: BroadcastChannel | null = null;

    const cleanup = () => {
      window.removeEventListener('message', onWindowMessage);
      window.removeEventListener('storage', onStorageEvent);
      if (broadcastChannel) {
        try {
          broadcastChannel.close();
        } catch {
          // Ignore close errors
        }
        broadcastChannel = null;
      }
      window.clearInterval(closedPoll);
      if (relayPoll !== null) window.clearInterval(relayPoll);
      window.clearTimeout(timeoutId);
      try {
        window.localStorage.removeItem(OAUTH_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
    };

    const finish = (result: { ok: boolean; error?: string }) => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        if (!popup.closed) popup.close();
      } catch {
        // Ignore cross-origin close errors
      }
      resolve(result);
    };

    const handleCodeOrTokens = async (params: {
      code?: string | null;
      accessToken?: string | null;
      refreshToken?: string | null;
      oauthError?: string | null;
    }) => {
      if (settled || handling) return;
      handling = true;
      try {
        if (params.oauthError) {
          finish({ ok: false, error: params.oauthError });
          return;
        }
        if (params.code) {
          const { data: exchData, error: exchError } = await client.auth.exchangeCodeForSession(params.code);
          if (exchError || !exchData?.session) {
            finish({ ok: false, error: exchError?.message || 'Google sign-in session exchange failed.' });
            return;
          }
          notifyAuthListeners(exchData.session);
          finish({ ok: true });
          return;
        }
        if (params.accessToken && params.refreshToken) {
          const { data: sessData, error: sessError } = await client.auth.setSession({
            access_token: params.accessToken,
            refresh_token: params.refreshToken,
          });
          if (sessError || !sessData?.session) {
            finish({ ok: false, error: sessError?.message || 'Could not establish Google sign-in session.' });
            return;
          }
          notifyAuthListeners(sessData.session);
          finish({ ok: true });
          return;
        }
        handling = false;
      } catch (err) {
        finish({
          ok: false,
          error: err instanceof Error ? err.message : 'Google sign-in failed. Please try again.',
        });
      }
    };

    const processCallbackPayload = (msg: { type?: string; search?: string; hash?: string } | null) => {
      if (!msg || msg.type !== 'SUPABASE_OAUTH_CALLBACK' || settled || handling) return;
      const searchParams = new URLSearchParams(msg.search || '');
      const hashParams = new URLSearchParams((msg.hash || '').replace(/^#/, ''));
      const oauthError =
        searchParams.get('error_description') ||
        hashParams.get('error_description') ||
        searchParams.get('error') ||
        hashParams.get('error');
      void handleCodeOrTokens({
        code: searchParams.get('code'),
        accessToken: hashParams.get('access_token'),
        refreshToken: hashParams.get('refresh_token'),
        oauthError,
      });
    };

    const onWindowMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      processCallbackPayload(event.data as { type?: string; search?: string; hash?: string } | null);
    };

    const onStorageEvent = (event: StorageEvent) => {
      if (event.key !== OAUTH_STORAGE_KEY || !event.newValue) return;
      try {
        processCallbackPayload(JSON.parse(event.newValue) as { type?: string; search?: string; hash?: string });
      } catch {
        // Ignore invalid JSON
      }
    };

    const pollRelayOnce = async (): Promise<boolean> => {
      if (!relayId || settled || handling) return false;
      try {
        const res = await fetch(`/api/auth/oauth-relay/poll?relay=${encodeURIComponent(relayId)}`, {
          cache: 'no-store',
        });
        if (!res.ok) return false;
        const body = (await res.json()) as {
          ok?: boolean;
          status?: string;
          code?: string | null;
          error?: string | null;
        };
        if (body.ok && body.status === 'ready') {
          await handleCodeOrTokens({ code: body.code, oauthError: body.error });
          return true;
        }
      } catch {
        // Ignore transient network poll errors
      }
      return false;
    };

    window.addEventListener('message', onWindowMessage);
    window.addEventListener('storage', onStorageEvent);
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        broadcastChannel = new BroadcastChannel(OAUTH_CHANNEL_NAME);
        broadcastChannel.onmessage = (event) => {
          processCallbackPayload(event.data as { type?: string; search?: string; hash?: string } | null);
        };
      }
    } catch {
      // Ignore unsupported BroadcastChannel
    }

    const relayPoll = relayId
      ? window.setInterval(() => {
          void pollRelayOnce();
        }, 800)
      : null;

    const closedPoll = window.setInterval(() => {
      if (popup.closed && !settled && !handling) {
        // Do one final relay poll in case the popup closed right after hitting /auth/callback
        void pollRelayOnce().then((gotResult) => {
          if (!gotResult && !settled && !handling) {
            finish({ ok: false, error: 'Google sign-in window was closed before completing.' });
          }
        });
      }
    }, 500);

    const timeoutId = window.setTimeout(() => {
      finish({ ok: false, error: 'Google sign-in timed out. Please try again.' });
    }, 180000);
  });
}

export async function signInWithEmailSupabase(
  email: string,
  password: string
): Promise<{ ok: boolean; accessToken?: string; user?: SupabaseAuthUser; error?: string }> {
  const client = await getSupabaseClient();
  if (!client) {
    return { ok: false, error: 'Supabase Auth is not configured.' };
  }
  const { data, error } = await client.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error || !data.session) {
    return { ok: false, error: error?.message || 'Invalid email or password.' };
  }
  notifyAuthListeners(data.session);
  const mapped = mapUser(data.user);
  return {
    ok: true,
    accessToken: data.session.access_token,
    user: mapped || undefined,
  };
}

export async function signOutSupabase(): Promise<void> {
  const client = await getSupabaseClient();
  if (!client) {
    notifyAuthListeners(null);
    return;
  }
  try {
    await client.auth.signOut();
  } finally {
    notifyAuthListeners(null);
  }
}
