import { getCurrentSupabaseAccessToken } from '../supabase';

const TAB_AUTH_STORAGE_KEY = 'autoquiz_tab_auth_token';
const TAB_UI_TAB_KEY = 'autoquiz_tab_active_tab';
const TAB_UI_UNI_KEY = 'autoquiz_tab_uni_id';

function readTabStorage(key: string): string | null {
  try {
    const val = window.sessionStorage.getItem(key);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

function writeTabStorage(key: string, val: string | null) {
  try {
    if (val && val.trim()) {
      window.sessionStorage.setItem(key, val.trim());
    } else {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore storage unavailability in restricted contexts
  }
}

let inMemoryServerSessionToken: string | null = readTabStorage(TAB_AUTH_STORAGE_KEY);

export function setServerSessionToken(token: string | null) {
  const clean = token && token.trim() ? token.trim() : null;
  inMemoryServerSessionToken = clean;
  writeTabStorage(TAB_AUTH_STORAGE_KEY, clean);
}

export function getServerSessionToken(): string | null {
  if (inMemoryServerSessionToken) return inMemoryServerSessionToken;
  const restored = readTabStorage(TAB_AUTH_STORAGE_KEY);
  if (restored) inMemoryServerSessionToken = restored;
  return inMemoryServerSessionToken;
}

export function saveTabSessionUi(patch: { activeTab?: string | null; selectedUniId?: string | null }) {
  if (patch.activeTab !== undefined) {
    writeTabStorage(TAB_UI_TAB_KEY, patch.activeTab);
  }
  if (patch.selectedUniId !== undefined) {
    writeTabStorage(TAB_UI_UNI_KEY, patch.selectedUniId);
  }
}

export function getSavedTabSessionUi(): { activeTab: string | null; selectedUniId: string | null } {
  return {
    activeTab: readTabStorage(TAB_UI_TAB_KEY),
    selectedUniId: readTabStorage(TAB_UI_UNI_KEY),
  };
}

export function clearTabSessionUi() {
  writeTabStorage(TAB_UI_TAB_KEY, null);
  writeTabStorage(TAB_UI_UNI_KEY, null);
}

/**
 * Build Authorization headers using the server-issued HMAC session token when present,
 * falling back to the active Supabase Auth access token for Google/Email sessions.
 */
export async function getAuthHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...(extra || {}) };
  const token = getServerSessionToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
    return headers;
  }
  try {
    const idToken = await getCurrentSupabaseAccessToken();
    if (idToken) {
      headers.Authorization = `Bearer ${idToken}`;
    }
  } catch {
    // Proceed without Authorization header; protected endpoints will fail closed.
  }
  return headers;
}
