export const FRESH_START_MIGRATION_KEY = 'autoquiz_fresh_start_v2';

const PRESERVED_LOCAL_KEYS = new Set<string>([
  'autoquiz_dark_theme',
  FRESH_START_MIGRATION_KEY,
]);

export function clearAllAutoQuizLocalStorage(): number {
  let removed = 0;
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith('autoquiz_') && !PRESERVED_LOCAL_KEYS.has(k)) {
        keys.push(k);
      }
    }
    for (const k of keys) {
      localStorage.removeItem(k);
      removed += 1;
    }
  } catch {
    // Ignore storage access errors in restricted frames
  }
  return removed;
}
