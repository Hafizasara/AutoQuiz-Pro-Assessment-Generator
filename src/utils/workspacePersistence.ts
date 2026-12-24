export const WORKSPACE_STORAGE_PREFIX = 'autoquiz_ws_v2_';

export const PERSISTED_ARRAY_STORAGE_KEYS = {
  universities: 'autoquiz_universities',
  uniApplications: 'autoquiz_applications',
  applicantIntakes: `${WORKSPACE_STORAGE_PREFIX}applicant_intakes`,
  users: 'autoquiz_users',
  departments: `${WORKSPACE_STORAGE_PREFIX}departments`,
  programs: `${WORKSPACE_STORAGE_PREFIX}programs`,
  courses: `${WORKSPACE_STORAGE_PREFIX}courses`,
  teacherInvitations: `${WORKSPACE_STORAGE_PREFIX}teacher_invitations`,
  modules: 'autoquiz_modules',
  materials: 'autoquiz_materials',
  questions: `${WORKSPACE_STORAGE_PREFIX}questions`,
  assessments: `${WORKSPACE_STORAGE_PREFIX}assessments`,
  attempts: `${WORKSPACE_STORAGE_PREFIX}attempts`,
  billing: `${WORKSPACE_STORAGE_PREFIX}billing`,
  auditLogs: `${WORKSPACE_STORAGE_PREFIX}audit_logs`,
  aiLogs: `${WORKSPACE_STORAGE_PREFIX}ai_logs`,
  tickets: `${WORKSPACE_STORAGE_PREFIX}tickets`,
  integrations: `${WORKSPACE_STORAGE_PREFIX}integrations`,
  emailLogs: `${WORKSPACE_STORAGE_PREFIX}email_logs`,
  jobs: `${WORKSPACE_STORAGE_PREFIX}jobs`,
  exportHistory: `${WORKSPACE_STORAGE_PREFIX}export_history`,
  teacherNotifications: `${WORKSPACE_STORAGE_PREFIX}teacher_notifications`,
  proctoringEvents: `${WORKSPACE_STORAGE_PREFIX}proctoring_events`,
  studentNotifications: `${WORKSPACE_STORAGE_PREFIX}student_notifications`,
  reassessmentAuthorizations: `${WORKSPACE_STORAGE_PREFIX}reassessment_authorizations`,
} as const;

export type PersistedArrayKey = keyof typeof PERSISTED_ARRAY_STORAGE_KEYS;

export const PERSISTED_OBJECT_STORAGE_KEYS = {
  aiPolicy: `${WORKSPACE_STORAGE_PREFIX}ai_policy`,
  platformSettings: `${WORKSPACE_STORAGE_PREFIX}platform_settings`,
  teacherPreferences: `${WORKSPACE_STORAGE_PREFIX}teacher_preferences`,
  studentPreferences: `${WORKSPACE_STORAGE_PREFIX}student_preferences`,
} as const;

export type PersistedObjectKey = keyof typeof PERSISTED_OBJECT_STORAGE_KEYS;

export function loadPersistedArray<T>(storageKey: string, fallback: T[]): T[] {
  try {
    const saved = localStorage.getItem(storageKey);
    if (!saved) return fallback;
    const parsed = JSON.parse(saved);
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

export function loadPersistedObject<T>(storageKey: string, fallback: T): T {
  try {
    const saved = localStorage.getItem(storageKey);
    if (!saved) return fallback;
    const parsed = JSON.parse(saved);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { ...fallback, ...(parsed as Partial<T>) };
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export function savePersistedJson(storageKey: string, value: unknown): boolean {
  try {
    localStorage.setItem(storageKey, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function mergeById<T extends Record<string, any>>(
  localItems: T[],
  serverItems: T[],
  idKey: string = 'id'
): T[] {
  const map = new Map<string, T>();
  for (const item of localItems) {
    const id = typeof item?.[idKey] === 'string' ? item[idKey] : '';
    if (id) map.set(id, item);
  }
  for (const item of serverItems) {
    const id = typeof item?.[idKey] === 'string' ? item[idKey] : '';
    if (id) map.set(id, item);
  }
  return Array.from(map.values());
}

export function findRemovedIds<T extends Record<string, any>>(
  previousItems: T[],
  nextItems: T[],
  idKey: string = 'id'
): string[] {
  const nextSet = new Set<string>();
  for (const item of nextItems) {
    const id = typeof item?.[idKey] === 'string' ? item[idKey] : '';
    if (id) nextSet.add(id);
  }
  const removed: string[] = [];
  for (const item of previousItems) {
    const id = typeof item?.[idKey] === 'string' ? item[idKey] : '';
    if (id && !nextSet.has(id)) removed.push(id);
  }
  return removed;
}
