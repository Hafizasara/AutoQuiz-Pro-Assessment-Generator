import fs from 'fs';
import path from 'path';
import type { QuestionItem } from '../src/types.js';
import { evaluateQuestionAnswer } from '../src/utils/rubricGrader.js';
import { verifyPracticeQuizToken } from './securityControls.js';

export type WorkspaceRole = 'super_admin' | 'university_admin' | 'teacher' | 'student';

export interface WorkspaceSession {
  uid: string;
  email: string;
  role: WorkspaceRole;
  universityId: string;
}

export type AnyRecord = Record<string, unknown>;

export const WORKSPACE_ARRAY_KEYS = [
  'universities',
  'uniApplications',
  'applicantIntakes',
  'users',
  'departments',
  'programs',
  'courses',
  'teacherInvitations',
  'modules',
  'materials',
  'questions',
  'assessments',
  'attempts',
  'billing',
  'auditLogs',
  'aiLogs',
  'tickets',
  'integrations',
  'emailLogs',
  'jobs',
  'exportHistory',
  'teacherNotifications',
  'proctoringEvents',
  'studentNotifications',
  'reassessmentAuthorizations',
] as const;

export type WorkspaceArrayKey = (typeof WORKSPACE_ARRAY_KEYS)[number];

export const WORKSPACE_SINGLETON_KEYS = [
  'aiPolicy',
  'platformSettings',
] as const;

export type WorkspaceSingletonKey = (typeof WORKSPACE_SINGLETON_KEYS)[number];

export const WORKSPACE_PREF_KEYS = [
  'teacherPreferences',
  'studentPreferences',
] as const;

export type WorkspacePrefKey = (typeof WORKSPACE_PREF_KEYS)[number];

export interface WorkspaceData {
  version: number;
  updatedAt: string;
  universities: AnyRecord[];
  uniApplications: AnyRecord[];
  applicantIntakes: AnyRecord[];
  users: AnyRecord[];
  departments: AnyRecord[];
  programs: AnyRecord[];
  courses: AnyRecord[];
  teacherInvitations: AnyRecord[];
  modules: AnyRecord[];
  materials: AnyRecord[];
  questions: AnyRecord[];
  assessments: AnyRecord[];
  attempts: AnyRecord[];
  billing: AnyRecord[];
  auditLogs: AnyRecord[];
  aiLogs: AnyRecord[];
  tickets: AnyRecord[];
  integrations: AnyRecord[];
  emailLogs: AnyRecord[];
  jobs: AnyRecord[];
  exportHistory: AnyRecord[];
  teacherNotifications: AnyRecord[];
  proctoringEvents: AnyRecord[];
  studentNotifications: AnyRecord[];
  reassessmentAuthorizations: AnyRecord[];
  aiPolicy: AnyRecord | null;
  platformSettings: AnyRecord | null;
  teacherPreferencesByUser: Record<string, AnyRecord>;
  studentPreferencesByUser: Record<string, AnyRecord>;
}

export interface WorkspaceSyncPayload {
  collections?: Partial<Record<WorkspaceArrayKey, unknown>>;
  aiPolicy?: unknown;
  platformSettings?: unknown;
  teacherPreferences?: unknown;
  studentPreferences?: unknown;
  deletedIds?: Partial<Record<WorkspaceArrayKey, unknown>>;
}

export interface WorkspaceReadResponse {
  version: number;
  updatedAt: string;
  collections: Partial<Record<WorkspaceArrayKey, AnyRecord[]>>;
  aiPolicy?: AnyRecord | null;
  platformSettings?: AnyRecord | null;
  teacherPreferences?: AnyRecord | null;
  studentPreferences?: AnyRecord | null;
}

const MAX_ITEMS_PER_COLLECTION = 5000;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const UNI_ADMIN_WRITABLE_ARRAYS = new Set<WorkspaceArrayKey>([
  'universities',
  'applicantIntakes',
  'users',
  'departments',
  'programs',
  'courses',
  'teacherInvitations',
  'modules',
  'materials',
  'questions',
  'assessments',
  'attempts',
  'auditLogs',
  'aiLogs',
  'tickets',
  'emailLogs',
  'jobs',
  'exportHistory',
  'teacherNotifications',
  'proctoringEvents',
  'studentNotifications',
  'reassessmentAuthorizations',
]);

const TEACHER_WRITABLE_ARRAYS = new Set<WorkspaceArrayKey>([
  'modules',
  'materials',
  'questions',
  'assessments',
  'attempts',
  'reassessmentAuthorizations',
  'exportHistory',
  'teacherNotifications',
  'aiLogs',
  'jobs',
  'auditLogs',
  'tickets',
  'emailLogs',
  'users',
  'studentNotifications',
]);

const STUDENT_WRITABLE_ARRAYS = new Set<WorkspaceArrayKey>([
  'attempts',
  'proctoringEvents',
  'reassessmentAuthorizations',
  'studentNotifications',
  'aiLogs',
  'auditLogs',
  'tickets',
  'emailLogs',
  'users',
]);

const UNI_SCOPED_ARRAYS = new Set<WorkspaceArrayKey>([
  'applicantIntakes',
  'users',
  'departments',
  'programs',
  'courses',
  'teacherInvitations',
  'modules',
  'materials',
  'questions',
  'assessments',
  'attempts',
  'billing',
  'auditLogs',
  'aiLogs',
  'tickets',
  'exportHistory',
  'teacherNotifications',
  'proctoringEvents',
  'studentNotifications',
  'reassessmentAuthorizations',
]);

export function createEmptyWorkspaceData(): WorkspaceData {
  return {
    version: 1,
    updatedAt: new Date(0).toISOString(),
    universities: [],
    uniApplications: [],
    applicantIntakes: [],
    users: [],
    departments: [],
    programs: [],
    courses: [],
    teacherInvitations: [],
    modules: [],
    materials: [],
    questions: [],
    assessments: [],
    attempts: [],
    billing: [],
    auditLogs: [],
    aiLogs: [],
    tickets: [],
    integrations: [],
    emailLogs: [],
    jobs: [],
    exportHistory: [],
    teacherNotifications: [],
    proctoringEvents: [],
    studentNotifications: [],
    reassessmentAuthorizations: [],
    aiPolicy: null,
    platformSettings: null,
    teacherPreferencesByUser: {},
    studentPreferencesByUser: {},
  };
}

export function getPrimaryIdKey(key: WorkspaceArrayKey): string {
  return key === 'users' ? 'uid' : 'id';
}

export function sanitizePlainValue(value: unknown, depth = 0): unknown {
  if (depth > 10) return null;
  if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 1000).map((item) => sanitizePlainValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: AnyRecord = {};
    for (const [k, v] of Object.entries(value as AnyRecord)) {
      if (FORBIDDEN_KEYS.has(k)) continue;
      if (v === undefined) continue;
      out[k] = sanitizePlainValue(v, depth + 1);
    }
    return out;
  }
  return null;
}

function asRecord(value: unknown): AnyRecord | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return sanitizePlainValue(value) as AnyRecord;
}

function norm(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function getRecordId(key: WorkspaceArrayKey, rec: AnyRecord): string {
  const idField = getPrimaryIdKey(key);
  const raw = rec[idField] ?? rec.id ?? rec.uid;
  return typeof raw === 'string' ? raw.trim() : '';
}

function matchesTenant(rec: AnyRecord, uniId: string): boolean {
  if (!uniId) return false;
  return typeof rec.universityId === 'string' && rec.universityId.trim() === uniId;
}

function sanitizeUserForStudentView(rec: AnyRecord): AnyRecord {
  return {
    uid: rec.uid,
    displayName: rec.displayName,
    role: rec.role,
    universityId: rec.universityId,
    departmentId: rec.departmentId,
    status: rec.status,
    assignedCourseIds: rec.assignedCourseIds,
    createdAt: rec.createdAt,
  };
}

function sanitizeUserForApi(rec: AnyRecord): AnyRecord {
  const { passwordHash: _ph, ...rest } = rec;
  return rest;
}

function getUserAssignedCourseIds(store: WorkspaceData | undefined, uid: string, email: string, uniId: string): Set<string> {
  const set = new Set<string>();
  if (!store) return set;
  const userRec = store.users.find(
    (u) => matchesTenant(u, uniId) && (u.uid === uid || norm(u.email) === email)
  );
  if (Array.isArray(userRec?.assignedCourseIds)) {
    for (const cid of userRec.assignedCourseIds) {
      if (typeof cid === 'string' && cid.trim()) set.add(cid.trim());
    }
  }
  for (const crs of store.courses) {
    if (matchesTenant(crs, uniId) && crs.teacherUid === uid) {
      const cid = getRecordId('courses', crs);
      if (cid) set.add(cid);
    }
  }
  return set;
}

function isFutureStartTime(rawStart: unknown): boolean {
  if (typeof rawStart !== 'string' || !rawStart.trim()) return false;
  const trimmed = rawStart.trim();
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? Date.parse(`${trimmed}T00:00:00.000Z`)
    : Date.parse(trimmed);
  return Number.isFinite(ms) && Date.now() + 60_000 < ms;
}

function isPastDueDate(rawDue: unknown, graceMs = 60_000): boolean {
  if (typeof rawDue !== 'string' || !rawDue.trim()) return false;
  const trimmed = rawDue.trim();
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? Date.parse(`${trimmed}T23:59:59.999Z`)
    : Date.parse(trimmed);
  return Number.isFinite(ms) && Date.now() > ms + graceMs;
}

function filterArrayForSession(
  key: WorkspaceArrayKey,
  items: AnyRecord[],
  session: WorkspaceSession,
  store: WorkspaceData
): AnyRecord[] {
  const email = norm(session.email);
  const uid = session.uid;
  const uniId = session.universityId;

  if (session.role === 'super_admin') {
    if (key === 'universities') {
      return items.map(({ geminiApiKey: _gk, ...rest }) => rest);
    }
    if (key === 'users') {
      return items.map(sanitizeUserForApi);
    }
    return items;
  }

  if (key === 'universities') {
    return items
      .filter((u) => getRecordId('universities', u) === uniId)
      .map(({ geminiApiKey: _gk, ...rest }) => rest);
  }
  if (key === 'uniApplications') {
    return session.role === 'university_admin'
      ? items.filter((a) => norm(a.officialEmail) === email)
      : [];
  }
  if (key === 'integrations') {
    return items.map((i) => ({
      id: i.id,
      name: i.name,
      category: i.category,
      status: i.status,
      lastChecked: i.lastChecked,
    }));
  }
  if (key === 'jobs') {
    if (session.role !== 'university_admin' && session.role !== 'teacher') return [];
    const uniName = norm(store.universities.find((u) => getRecordId('universities', u) === uniId)?.name);
    return items.filter(
      (j) => matchesTenant(j, uniId) || (uniName && norm(j.universityName) === uniName)
    );
  }
  if (key === 'emailLogs') {
    if (session.role === 'university_admin') {
      const tenantEmails = new Set<string>([email]);
      for (const u of store.users) {
        if (matchesTenant(u, uniId) && norm(u.email)) tenantEmails.add(norm(u.email));
      }
      for (const inv of store.teacherInvitations) {
        if (matchesTenant(inv, uniId) && norm(inv.email)) tenantEmails.add(norm(inv.email));
      }
      for (const intake of store.applicantIntakes) {
        if (matchesTenant(intake, uniId) && norm(intake.email)) tenantEmails.add(norm(intake.email));
      }
      return items.filter((e) => matchesTenant(e, uniId) || tenantEmails.has(norm(e.recipient)));
    }
    return items.filter((e) => norm(e.recipient) === email);
  }

  if (session.role === 'university_admin') {
    if (UNI_SCOPED_ARRAYS.has(key)) {
      if (key === 'auditLogs') {
        return items.filter((l) => matchesTenant(l, uniId) || norm(l.actorEmail) === email);
      }
      if (key === 'tickets') {
        return items.filter((t) => matchesTenant(t, uniId) || norm(t.submitterEmail) === email);
      }
      if (key === 'users') {
        return items.filter((rec) => matchesTenant(rec, uniId)).map(sanitizeUserForApi);
      }
      return items.filter((rec) => matchesTenant(rec, uniId));
    }
    return [];
  }

  if (session.role === 'teacher') {
    if (key === 'teacherInvitations' || key === 'billing' || key === 'applicantIntakes' || key === 'studentNotifications' || key === 'proctoringEvents') {
      return key === 'proctoringEvents' ? items.filter((rec) => matchesTenant(rec, uniId)) : [];
    }
    if (key === 'tickets') {
      return items.filter((t) => matchesTenant(t, uniId) && norm(t.submitterEmail) === email);
    }
    if (key === 'auditLogs') {
      return items.filter((l) => matchesTenant(l, uniId) && norm(l.actorEmail) === email);
    }
    if (key === 'users') {
      return items.filter((rec) => matchesTenant(rec, uniId)).map(sanitizeUserForApi);
    }
    return items.filter((rec) => matchesTenant(rec, uniId));
  }

  // student
  if (key === 'users') {
    return items
      .filter((u) => matchesTenant(u, uniId))
      .map((u) => {
        if (norm(u.email) === email || u.uid === uid) return sanitizeUserForApi(u);
        return sanitizeUserForStudentView(u);
      });
  }
  if (key === 'departments' || key === 'programs' || key === 'courses') {
    return items.filter((rec) => matchesTenant(rec, uniId));
  }
  if (key === 'modules' || key === 'materials' || key === 'assessments') {
    const assignedCourses = getUserAssignedCourseIds(store, uid, email, uniId);
    return items.filter((rec) => {
      if (!matchesTenant(rec, uniId)) return false;
      if (key === 'materials' && rec.visibility !== 'shared') return false;
      if (key === 'assessments' && rec.status === 'draft') return false;
      const cid = typeof rec.courseId === 'string' ? rec.courseId.trim() : '';
      if (cid) return assignedCourses.has(cid);
      return assignedCourses.size === 0;
    });
  }
  if (key === 'questions') {
    const studentUser = store.users.find(
      (u) => matchesTenant(u, uniId) && (u.uid === uid || norm(u.email) === email)
    );
    const assignedCourses = Array.isArray(studentUser?.assignedCourseIds)
      ? new Set(
        studentUser.assignedCourseIds
          .map((c) => (typeof c === 'string' ? c.trim() : ''))
          .filter(Boolean)
      )
      : new Set<string>();
    const releasedAttemptQids = new Set<string>();
    const unreleasedOfficialQids = new Set<string>();
    for (const asmt of store.assessments) {
      if (!matchesTenant(asmt, uniId)) continue;
      const asmtId = getRecordId('assessments', asmt);
      const qids = Array.isArray(asmt.questionIds)
        ? asmt.questionIds.filter((q): q is string => typeof q === 'string' && q.trim().length > 0).map((q) => q.trim())
        : [];
      const hasSubmitted = store.attempts.some(
        (att) =>
          matchesTenant(att, uniId) &&
          att.assessmentId === asmtId &&
          (att.studentUid === uid || norm(att.studentEmail) === email) &&
          ['submitted', 'awaiting_review', 'graded', 'returned', 'terminated'].includes(norm(att.submissionStatus))
      );
      if (asmt.resultsReleased && asmt.showAnswerKeyOnRelease !== false && hasSubmitted) {
        for (const qid of qids) releasedAttemptQids.add(qid);
      } else {
        for (const qid of qids) unreleasedOfficialQids.add(qid);
      }
    }

    return items
      .filter((q) => {
        if (!matchesTenant(q, uniId)) return false;
        const status = norm(q.status) || 'approved';
        if (status !== 'approved') return false;
        const cid = typeof q.courseId === 'string' ? q.courseId.trim() : '';
        return assignedCourses.size > 0 && cid !== '' && assignedCourses.has(cid);
      })
      .map((q) => {
        const qid = getRecordId('questions', q);
        const scope = norm(q.poolScope);
        const shouldHideKey =
          (scope === 'official' || scope === '' || scope === 'both' || unreleasedOfficialQids.has(qid)) &&
          !releasedAttemptQids.has(qid);
        if (shouldHideKey) {
          const { explanation: _exp, ...rest } = q;
          return { ...rest, correctAnswer: '' };
        }
        return q;
      });
  }
  if (key === 'attempts' || key === 'proctoringEvents' || key === 'reassessmentAuthorizations') {
    return items.filter(
      (rec) => matchesTenant(rec, uniId) && (rec.studentUid === uid || norm(rec.studentEmail) === email)
    );
  }
  if (key === 'studentNotifications') {
    return items.filter((rec) => matchesTenant(rec, uniId) && (!rec.studentUid || rec.studentUid === uid));
  }
  if (key === 'aiLogs') {
    return items.filter((l) => matchesTenant(l, uniId) && (l.actorUid === uid || norm(l.actorName) === email));
  }
  if (key === 'tickets') {
    return items.filter((t) => matchesTenant(t, uniId) && norm(t.submitterEmail) === email);
  }
  return [];
}

export function buildWorkspaceResponseForSession(
  store: WorkspaceData,
  session: WorkspaceSession
): WorkspaceReadResponse {
  const collections: Partial<Record<WorkspaceArrayKey, AnyRecord[]>> = {};
  for (const key of WORKSPACE_ARRAY_KEYS) {
    collections[key] = filterArrayForSession(key, store[key], session, store);
  }

  const emailKey = norm(session.email) || session.uid;
  const response: WorkspaceReadResponse = {
    version: store.version,
    updatedAt: store.updatedAt,
    collections,
    aiPolicy: store.aiPolicy,
    platformSettings: store.platformSettings,
  };

  if (session.role === 'teacher' || session.role === 'super_admin') {
    response.teacherPreferences = store.teacherPreferencesByUser[emailKey] || null;
  }
  if (session.role === 'student' || session.role === 'super_admin') {
    response.studentPreferences = store.studentPreferencesByUser[emailKey] || null;
  }

  return response;
}

function canWriteRecord(
  key: WorkspaceArrayKey,
  incoming: AnyRecord,
  existing: AnyRecord | undefined,
  session: WorkspaceSession,
  store?: WorkspaceData
): boolean {
  const uniId = session.universityId;
  const email = norm(session.email);
  const uid = session.uid;

  if (key === 'users') {
    delete incoming.passwordHash;
    if (existing && typeof existing.passwordHash === 'string' && existing.passwordHash) {
      incoming.passwordHash = existing.passwordHash;
    }
    if (existing && norm(existing.role)) {
      incoming.role = existing.role;
    }
    if (store) {
      const incomingEmail = norm(incoming.email);
      const existingId = existing ? getRecordId(key, existing) : '';
      if (
        incomingEmail &&
        store.users.some((u) => {
          if (norm(u.email) !== incomingEmail) return false;
          return !existing || getRecordId(key, u) !== existingId;
        })
      ) {
        return false;
      }
    }
  }

  if (key === 'teacherInvitations' && !existing && store && norm(incoming.status) !== 'revoked') {
    const incomingEmail = norm(incoming.email);
    if (incomingEmail) {
      const hasConflictingUser = store.users.some((u) => norm(u.email) === incomingEmail);
      if (hasConflictingUser) return false;
    }
  }

  if (key === 'universities') {
    delete incoming.geminiApiKey;
  }

  if (session.role === 'super_admin') return true;

  if (session.role === 'university_admin') {
    if (!UNI_ADMIN_WRITABLE_ARRAYS.has(key)) return false;
    if (key === 'universities') {
      const id = getRecordId(key, incoming);
      if (id !== uniId) return false;
      if (existing) {
        // Prevent tenant admin from self-mutating subscription status, tier, or custom plan quotas
        incoming.subscriptionTier = existing.subscriptionTier;
        incoming.subscriptionStatus = existing.subscriptionStatus;
        incoming.status = existing.status;
        if (existing.customPlanConfig !== undefined) {
          incoming.customPlanConfig = existing.customPlanConfig;
        } else {
          delete incoming.customPlanConfig;
        }
        incoming.aiDailyQuota = existing.aiDailyQuota;
        incoming.startDate = existing.startDate;
        incoming.endDate = existing.endDate;
      }
      return true;
    }
    if (key === 'users') {
      if (norm(incoming.role) === 'super_admin') return false;
      if (existing && (norm(existing.role) === 'super_admin' || (existing.universityId && existing.universityId !== uniId))) {
        return false;
      }
      return incoming.universityId === uniId;
    }
    if (key === 'emailLogs') {
      if (existing) return false;
      return !incoming.universityId || matchesTenant(incoming, uniId);
    }
    if (key === 'jobs') {
      const uniName = norm(store?.universities.find((u) => getRecordId('universities', u) === uniId)?.name);
      return matchesTenant(incoming, uniId) || (Boolean(uniName) && norm(incoming.universityName) === uniName);
    }
    if (key === 'auditLogs') {
      if (existing && !matchesTenant(existing, uniId) && norm(existing.actorEmail) !== email) return false;
      return incoming.universityId === uniId || norm(incoming.actorEmail) === email;
    }
    if (key === 'tickets') {
      if (existing && !matchesTenant(existing, uniId) && norm(existing.submitterEmail) !== email) return false;
      return matchesTenant(incoming, uniId) || norm(incoming.submitterEmail) === email;
    }
    if (existing && existing.universityId && existing.universityId !== uniId) return false;
    return matchesTenant(incoming, uniId);
  }

  if (session.role === 'teacher') {
    if (!TEACHER_WRITABLE_ARRAYS.has(key)) return false;
    if (key === 'users') {
      const isSelf = existing && (existing.uid === uid || norm(existing.email) === email);
      if (!isSelf) return false;
      incoming.email = existing.email;
      incoming.activationStatus = existing.activationStatus;
      incoming.role = existing.role;
      incoming.status = existing.status;
      incoming.universityId = existing.universityId;
      incoming.assignedCourseIds = existing.assignedCourseIds;
      incoming.allowedDepartmentIds = existing.allowedDepartmentIds;
      return true;
    }
    if (key === 'jobs') {
      const uniName = norm(store?.universities.find((u) => getRecordId('universities', u) === uniId)?.name);
      if (existing && !matchesTenant(existing, uniId) && (!uniName || norm(existing.universityName) !== uniName)) {
        return false;
      }
      return matchesTenant(incoming, uniId) || (Boolean(uniName) && norm(incoming.universityName) === uniName);
    }
    if (key === 'emailLogs') {
      if (existing) return false;
      return !incoming.universityId || matchesTenant(incoming, uniId);
    }
    if (key === 'tickets') {
      if (existing && (!matchesTenant(existing, uniId) || norm(existing.submitterEmail) !== email)) return false;
      return matchesTenant(incoming, uniId) && norm(incoming.submitterEmail) === email;
    }
    if (key === 'auditLogs') {
      if (existing && (!matchesTenant(existing, uniId) || norm(existing.actorEmail) !== email)) return false;
      return matchesTenant(incoming, uniId) && norm(incoming.actorEmail) === email;
    }
    if (
      key === 'modules' ||
      key === 'materials' ||
      key === 'questions' ||
      key === 'assessments' ||
      key === 'attempts' ||
      key === 'reassessmentAuthorizations'
    ) {
      if (!matchesTenant(incoming, uniId)) return false;
      if (existing && !matchesTenant(existing, uniId)) return false;
      const assignedCourses = getUserAssignedCourseIds(store, uid, email, uniId);
      const resolveCourseId = (rec: AnyRecord | undefined): string => {
        if (!rec) return '';
        if (typeof rec.courseId === 'string' && rec.courseId.trim()) return rec.courseId.trim();
        if (key === 'reassessmentAuthorizations' && typeof rec.assessmentId === 'string' && store) {
          const asmt = store.assessments.find(
            (a) => matchesTenant(a, uniId) && getRecordId('assessments', a) === rec.assessmentId
          );
          if (typeof asmt?.courseId === 'string' && asmt.courseId.trim()) return asmt.courseId.trim();
        }
        return '';
      };
      const incCid = resolveCourseId(incoming);
      const exCid = resolveCourseId(existing);
      if (exCid && !assignedCourses.has(exCid)) return false;
      if (incCid && !assignedCourses.has(incCid)) return false;
      if (!incCid && store && store.users.some((u) => matchesTenant(u, uniId) && (u.uid === uid || norm(u.email) === email))) {
        return false;
      }
      return true;
    }
    if (existing && existing.universityId && existing.universityId !== uniId) return false;
    return matchesTenant(incoming, uniId);
  }

  // student
  if (!STUDENT_WRITABLE_ARRAYS.has(key)) return false;
  if (key === 'users') {
    const isSelf = existing && (existing.uid === uid || norm(existing.email) === email);
    if (!isSelf) return false;
    incoming.email = existing.email;
    incoming.activationStatus = existing.activationStatus;
    incoming.role = existing.role;
    incoming.status = existing.status;
    incoming.universityId = existing.universityId;
    incoming.assignedCourseIds = existing.assignedCourseIds;
    return true;
  }
  if (key === 'attempts') {
    if (!matchesTenant(incoming, uniId)) return false;
    if (existing) {
      if (!matchesTenant(existing, uniId)) return false;
      if (existing.studentUid !== uid && norm(existing.studentEmail) !== email) return false;
      const lockedStatuses = new Set(['submitted', 'awaiting_review', 'graded', 'expired', 'terminated']);
      if (existing.mode === 'official' && lockedStatuses.has(norm(existing.submissionStatus))) {
        return false;
      }
    }
    if (incoming.studentUid !== uid && norm(incoming.studentEmail) !== email) return false;

    const hasAssessmentId = typeof incoming.assessmentId === 'string' && incoming.assessmentId.trim().length > 0;
    const isOfficialAttempt =
      existing?.mode === 'official' ||
      hasAssessmentId ||
      norm(incoming.mode) === 'official';

    if (isOfficialAttempt) {
      incoming.mode = 'official';
      incoming.attemptMode = 'OFFICIAL_ASSESSMENT';
      const asmtId =
        (typeof incoming.assessmentId === 'string' && incoming.assessmentId.trim()) ||
        (typeof existing?.assessmentId === 'string' && existing.assessmentId.trim()) ||
        '';
      const asmt = store
        ? store.assessments.find((a) => matchesTenant(a, uniId) && getRecordId('assessments', a) === asmtId)
        : undefined;

      // Preserve server-controlled flags so students cannot forge reopened or startedAtMs
      if (existing) {
        if (existing.reopened !== undefined) incoming.reopened = existing.reopened;
        else delete incoming.reopened;
        if (existing.reassessmentGrantId !== undefined) {
          incoming.reassessmentGrantId = existing.reassessmentGrantId;
        } else {
          delete incoming.reassessmentGrantId;
        }
        if (typeof existing.startedAtMs === 'number' && Number.isFinite(existing.startedAtMs)) {
          incoming.startedAtMs = existing.startedAtMs;
        } else {
          incoming.startedAtMs = Date.now();
        }
      } else {
        delete incoming.reopened;
        delete incoming.reassessmentGrantId;
        incoming.startedAtMs = Date.now();
      }

      if (!existing && store) {
        if (!asmtId || !asmt) {
          return false;
        }
        if (norm(asmt.status) === 'closed' || norm(asmt.status) === 'draft') {
          return false;
        }
        const assignedCourses = getUserAssignedCourseIds(store, uid, email, uniId);
        const asmtCourseId = typeof asmt.courseId === 'string' ? asmt.courseId.trim() : '';
        if (!asmtCourseId || !assignedCourses.has(asmtCourseId)) {
          return false;
        }
        if (isFutureStartTime(asmt.startTime)) {
          return false;
        }
          const unusedGrant = store.reassessmentAuthorizations.find(
            (r) =>
              matchesTenant(r, uniId) &&
              r.assessmentId === asmtId &&
              r.studentUid === uid &&
              !r.consumed
          );
          // Teacher-authorized retake is allowed even after dueDate
          if (isPastDueDate(asmt.dueDate, 60_000) && !unusedGrant) {
            return false;
          }
            const hasPriorOfficial = store.attempts.some(
              (att) =>
                matchesTenant(att, uniId) &&
                att.mode === 'official' &&
                att.assessmentId === asmtId &&
                (att.studentUid === uid || norm(att.studentEmail) === email) &&
                getRecordId('attempts', att) !== getRecordId('attempts', incoming)
            );
            if (hasPriorOfficial) {
              if (!unusedGrant) return false;
              // Auto-consume the grant server-side so one grant cannot be reused for multiple attempts
              unusedGrant.consumed = true;
              unusedGrant.consumedAttemptId = getRecordId('attempts', incoming);
              incoming.reassessmentGrantId = getRecordId('reassessmentAuthorizations', unusedGrant);
            } else if (unusedGrant && isPastDueDate(asmt.dueDate, 60_000)) {
              unusedGrant.consumed = true;
              unusedGrant.consumedAttemptId = getRecordId('attempts', incoming);
              incoming.reassessmentGrantId = getRecordId('reassessmentAuthorizations', unusedGrant);
            }
          }

          const nextStatus = norm(incoming.submissionStatus);
          const isFinalizing = ['submitted', 'awaiting_review', 'graded', 'terminated'].includes(nextStatus);
          if (isFinalizing && store) {
              const isReopenedOrGranted =
                existing?.reopened === true ||
                typeof existing?.reassessmentGrantId === 'string' ||
                typeof incoming.reassessmentGrantId === 'string';
              // Reject late submissions past dueDate unless authorized by reopen/reassessment grant
              if (asmt && isPastDueDate(asmt.dueDate, 5 * 60_000) && !isReopenedOrGranted) {
                return false;
              }
              const timeLimitMin =
                typeof asmt?.timeLimitMinutes === 'number' && Number.isFinite(asmt.timeLimitMinutes)
                  ? asmt.timeLimitMinutes
                  : 0;
              const startedMs =
                typeof incoming.startedAtMs === 'number' && Number.isFinite(incoming.startedAtMs)
                  ? incoming.startedAtMs
                  : Date.now();
              const isExpiredByTimeLimit =
                timeLimitMin > 0 && Date.now() - startedMs > timeLimitMin * 60_000 + 90_000;
              const answers =
                incoming.answers && typeof incoming.answers === 'object' && !Array.isArray(incoming.answers)
                  ? (incoming.answers as Record<string, string>)
                  : {};
              const qids = Array.isArray(incoming.questionIds)
                ? (incoming.questionIds.filter((x): x is string => typeof x === 'string') as string[])
                : Array.isArray(existing?.questionIds)
                  ? (existing.questionIds.filter((x): x is string => typeof x === 'string') as string[])
                  : [];
              const authoritativeQids =
                Array.isArray(asmt?.questionIds) && asmt.questionIds.length > 0
                  ? (asmt.questionIds.filter((x): x is string => typeof x === 'string') as string[])
                  : qids;
              let totalMarks = 0;
              let awardedMarks = 0;
              let correctCount = 0;
              let pendingReviewCount = 0;
              const details: Record<string, { scoreRatio: number; status: 'graded' | 'pending_review'; note: string }> = {};

              for (const qid of authoritativeQids) {
                const qRec = store.questions.find(
                  (q) => matchesTenant(q, uniId) && getRecordId('questions', q) === qid
                ) as unknown as QuestionItem | undefined;
                if (!qRec) continue;
                const qMarks = typeof qRec.marks === 'number' && Number.isFinite(qRec.marks) ? qRec.marks : 5;
                totalMarks += qMarks;
                const rawAns = typeof answers[qid] === 'string' ? answers[qid] : '';
                const evalRes = evaluateQuestionAnswer(qRec, rawAns, { isOfficialSubmission: true });
                awardedMarks += evalRes.awardedMarks;
                if (evalRes.status === 'pending_review') {
                  pendingReviewCount += 1;
                } else if (evalRes.scoreRatio >= 0.999) {
                  correctCount += 1;
                }
                details[qid] = {
                  scoreRatio: evalRes.scoreRatio,
                  status: evalRes.status,
                  note: evalRes.note,
                };
              }

              const attId = getRecordId('attempts', incoming);
              const loggedWarnings =
                existing?.reopened === true
                  ? 0
                  : store.proctoringEvents.filter(
                      (evt) =>
                        matchesTenant(evt, uniId) &&
                        evt.attemptId === attId &&
                        norm(evt.policyAction) !== 'logged'
                    ).length;
              const hasThreeStrikeEvent =
                existing?.reopened !== true &&
                store.proctoringEvents.some(
                  (evt) =>
                    matchesTenant(evt, uniId) &&
                    evt.attemptId === attId &&
                    norm(evt.policyAction) === 'warning_3_auto_submit'
                );
              const isTerminated =
                Boolean(incoming.terminatedByProctoring) ||
                (existing?.reopened !== true && Boolean(existing?.terminatedByProctoring)) ||
                nextStatus === 'terminated' ||
                hasThreeStrikeEvent ||
                loggedWarnings >= 3;
              if (isTerminated) {
                incoming.terminatedByProctoring = true;
                incoming.warningCount = Math.max(Number(incoming.warningCount || 0), loggedWarnings, 3);
              }
              const isZeroed = isTerminated || isExpiredByTimeLimit;
              const scorePercent =
              isZeroed || totalMarks <= 0 ? 0 : Math.round((awardedMarks / totalMarks) * 100);
              incoming.questionIds = authoritativeQids;
              incoming.totalQuestions = authoritativeQids.length;
              incoming.totalMarks = totalMarks;
              incoming.awardedMarks = isZeroed ? 0 : Math.round(awardedMarks * 100) / 100;
              incoming.correctCount = isZeroed ? 0 : correctCount;
              incoming.scorePercent = scorePercent;
              incoming.passed = !isZeroed && scorePercent >= 50;
              incoming.pendingReviewCount = isZeroed ? 0 : pendingReviewCount;
              incoming.questionGradingDetails = details;
              incoming.submissionStatus = isTerminated
                ? 'terminated'
          : isExpiredByTimeLimit
                ? 'expired'
                : pendingReviewCount > 0
                  ? 'awaiting_review'
                  : 'graded';
              delete incoming.teacherFeedback;
              delete incoming.reopened;
            } else if (!isFinalizing) {
              // In-progress drafts cannot pre-seed scores
              incoming.scorePercent = 0;
              incoming.passed = false;
              incoming.correctCount = 0;
              incoming.awardedMarks = 0;
            }
            return true;
          }

          // Practice attempt: normalize mode and verify/grade server-side
          incoming.mode = 'practice';
          incoming.attemptMode = 'SELF_PRACTICE';
          const rawPracticeToken = typeof incoming.practiceToken === 'string' ? incoming.practiceToken.trim() : '';
          delete incoming.practiceToken;

          const answers =
            incoming.answers && typeof incoming.answers === 'object' && !Array.isArray(incoming.answers)
              ? (incoming.answers as Record<string, string>)
              : {};
          const qids = Array.isArray(incoming.questionIds)
            ? incoming.questionIds.filter((x): x is string => typeof x === 'string')
            : [];

          if (store && qids.length > 0) {
            const matchedQs = qids
              .map((qid) =>
                store.questions.find((q) => matchesTenant(q, uniId) && getRecordId('questions', q) === qid) as
                | (QuestionItem & AnyRecord)
                | undefined
              )
              .filter((q): q is QuestionItem & AnyRecord => Boolean(q));

            if (matchedQs.length > 0) {
              const unreleasedOfficialQids = new Set<string>();
              for (const a of store.assessments) {
                if (!matchesTenant(a, uniId)) continue;
                if (!a.resultsReleased || a.showAnswerKeyOnRelease === false) {
                  const aQids = Array.isArray(a.questionIds) ? a.questionIds : [];
                  for (const qid of aQids) {
                    if (typeof qid === 'string' && qid.trim()) unreleasedOfficialQids.add(qid.trim());
                  }
                }
              }
              for (const qRec of matchedQs) {
                const scope = norm(qRec.poolScope);
                if (scope === 'official' || unreleasedOfficialQids.has(qRec.id)) {
                  return false;
                }
              }
            }

            if (matchedQs.length > 0 && matchedQs.length === qids.length) {
              let totalMarks = 0;
              let awardedMarks = 0;
              let correctCount = 0;
              for (const qRec of matchedQs) {
                const qMarks = typeof qRec.marks === 'number' && Number.isFinite(qRec.marks) ? qRec.marks : 5;
                totalMarks += qMarks;
                const rawAns = typeof answers[qRec.id] === 'string' ? answers[qRec.id] : '';
                const evalRes = evaluateQuestionAnswer(qRec, rawAns);
                awardedMarks += evalRes.awardedMarks;
                if (evalRes.scoreRatio >= 0.999) correctCount += 1;
              }
              const pct = totalMarks > 0 ? Math.round((awardedMarks / totalMarks) * 100) : 0;
              incoming.scorePercent = pct;
              incoming.passed = pct >= 75;
              incoming.correctCount = correctCount;
              incoming.totalQuestions = matchedQs.length;
              return true;
            }
          }

          const verifiedPractice = rawPracticeToken ? verifyPracticeQuizToken(rawPracticeToken) : null;
          if (
            verifiedPractice &&
            verifiedPractice.uid === uid &&
            verifiedPractice.universityId === uniId &&
            verifiedPractice.questions.length > 0
          ) {
            let totalMarks = 0;
            let awardedMarks = 0;
            let correctCount = 0;
            for (const qSnap of verifiedPractice.questions) {
              const qMarks = typeof qSnap.marks === 'number' && Number.isFinite(qSnap.marks) ? qSnap.marks : 5;
              totalMarks += qMarks;
              const rawAns = typeof answers[qSnap.id] === 'string' ? answers[qSnap.id] : '';
              const evalRes = evaluateQuestionAnswer(
                {
                  id: qSnap.id,
                  type: qSnap.type,
                  prompt: qSnap.prompt,
                  correctAnswer: qSnap.correctAnswer,
                  marks: qMarks,
                },
                rawAns
              );
              awardedMarks += evalRes.awardedMarks;
              if (evalRes.scoreRatio >= 0.999) correctCount += 1;
            }
            const pct = totalMarks > 0 ? Math.round((awardedMarks / totalMarks) * 100) : 0;
            incoming.questionIds = verifiedPractice.questions.map((q) => q.id);
            incoming.scorePercent = pct;
            incoming.passed = pct >= 75;
            incoming.correctCount = correctCount;
            incoming.totalQuestions = verifiedPractice.questions.length;
            return true;
          }

          // Unverified/ephemeral practice payload without bank questions or server-signed token cannot claim a passing score
          incoming.scorePercent = 0;
          incoming.passed = false;
          incoming.correctCount = 0;
          incoming.awardedMarks = 0;
          return true;
        }
        if (key === 'reassessmentAuthorizations') {
          if (!existing || !matchesTenant(existing, uniId)) return false;
          if (existing.studentUid !== uid) return false;
          // Students can only mark an existing grant for themselves as consumed (cannot forge or un-consume)
          incoming.universityId = existing.universityId;
          incoming.assessmentId = existing.assessmentId;
          incoming.studentUid = existing.studentUid;
          incoming.studentName = existing.studentName;
          incoming.authorizedByUid = existing.authorizedByUid;
          incoming.authorizedByName = existing.authorizedByName;
          incoming.reason = existing.reason;
          incoming.createdAt = existing.createdAt;
          incoming.consumed = true;
          return true;
        }
        if (key === 'proctoringEvents') {
          if (!matchesTenant(incoming, uniId)) return false;
          if (existing && (!matchesTenant(existing, uniId) || (existing.studentUid !== uid && norm(existing.studentEmail) !== email))) {
            return false;
          }
          return incoming.studentUid === uid || norm(incoming.studentEmail) === email;
        }
        if (key === 'emailLogs') {
          if (existing) return false;
          return norm(incoming.recipient) === email;
        }
        if (key === 'tickets') {
          if (existing && (!matchesTenant(existing, uniId) || norm(existing.submitterEmail) !== email)) return false;
          return matchesTenant(incoming, uniId) && norm(incoming.submitterEmail) === email;
        }
        if (key === 'auditLogs') {
          if (existing && (!matchesTenant(existing, uniId) || norm(existing.actorEmail) !== email)) return false;
          return matchesTenant(incoming, uniId) && norm(incoming.actorEmail) === email;
        }
        if (key === 'aiLogs') {
          if (existing && (!matchesTenant(existing, uniId) || (existing.actorUid !== uid && norm(existing.actorName) !== email))) {
            return false;
          }
          return matchesTenant(incoming, uniId) && (incoming.actorUid === uid || norm(incoming.actorName) === email);
        }
        if (existing && existing.universityId && existing.universityId !== uniId) return false;
        return matchesTenant(incoming, uniId);
      }

      function canDeleteRecord(
        key: WorkspaceArrayKey,
        existing: AnyRecord,
        session: WorkspaceSession,
        store?: WorkspaceData
      ): boolean {
        if (session.role === 'super_admin') return true;
        const uniId = session.universityId;
        const uid = session.uid;
        const email = norm(session.email);
        if (session.role === 'university_admin') {
          if (!UNI_ADMIN_WRITABLE_ARRAYS.has(key)) return false;
          if (key === 'universities' || key === 'users' || key === 'auditLogs' || key === 'billing') return false;
          return matchesTenant(existing, uniId);
        }
        if (session.role === 'teacher') {
          if (!['modules', 'materials', 'questions', 'assessments', 'teacherNotifications'].includes(key)) return false;
          if (!matchesTenant(existing, uniId)) return false;
          if (key === 'teacherNotifications') return true;
          const assignedCourses = getUserAssignedCourseIds(store, uid, email, uniId);
          const cid = typeof existing.courseId === 'string' ? existing.courseId.trim() : '';
          if (cid) return assignedCourses.has(cid);
          return assignedCourses.size === 0;
        }
        if (session.role === 'student') {
          if (key !== 'studentNotifications') return false;
          return matchesTenant(existing, uniId) && (!existing.studentUid || existing.studentUid === uid);
        }
        return false;
      }

      function propagateDenormalizedEdits(
        store: WorkspaceData,
        key: WorkspaceArrayKey,
        prev: AnyRecord | undefined,
        next: AnyRecord
      ): boolean {
        if (!prev) return false;
        let propagated = false;
        const id = getRecordId(key, next);
        if (!id) return false;

        if (key === 'users') {
          const prevName = typeof prev.displayName === 'string' ? prev.displayName.trim() : '';
          const nextName = typeof next.displayName === 'string' ? next.displayName.trim() : '';
          const prevEmail = norm(prev.email);
          const nextEmailRaw = typeof next.email === 'string' ? next.email.trim() : '';
          const nextEmailNorm = norm(nextEmailRaw);
          const uniId = typeof next.universityId === 'string' ? next.universityId.trim() : '';
          const nameChanged = Boolean(nextName) && nextName !== prevName;
          const emailChanged = Boolean(nextEmailNorm) && nextEmailNorm !== prevEmail;

          if (nameChanged || emailChanged) {
            if (nameChanged) {
              for (const c of store.courses) {
                if (c.teacherUid === id && c.teacherName !== nextName) {
                  c.teacherName = nextName;
                  propagated = true;
                }
              }
              for (const mat of store.materials) {
                if (mat.uploadedByUid === id && mat.uploaderName !== nextName) {
                  mat.uploaderName = nextName;
                  propagated = true;
                }
              }
            }
            for (const a of store.attempts) {
              const matchesUser =
                a.studentUid === id ||
                (Boolean(prevEmail) && matchesTenant(a, uniId) && norm(a.studentEmail) === prevEmail);
              if (!matchesUser) continue;
              if (nameChanged && a.studentName !== nextName) {
                a.studentName = nextName;
                propagated = true;
              }
              if (emailChanged && a.studentEmail !== nextEmailRaw) {
                a.studentEmail = nextEmailRaw;
                propagated = true;
              }
            }
            if (nameChanged) {
              for (const evt of store.proctoringEvents) {
                if (evt.studentUid === id && evt.studentName !== nextName) {
                  evt.studentName = nextName;
                  propagated = true;
                }
              }
              for (const r of store.reassessmentAuthorizations) {
                if (r.studentUid === id && r.studentName !== nextName) {
                  r.studentName = nextName;
                  propagated = true;
                }
                if (r.authorizedByUid === id && r.authorizedByName !== nextName) {
                  r.authorizedByName = nextName;
                  propagated = true;
                }
              }
              for (const log of store.aiLogs) {
                if (log.teacherUid === id && log.teacherName !== nextName) {
                  log.teacherName = nextName;
                  propagated = true;
                }
                if (log.actorUid === id && log.actorName !== nextName) {
                  log.actorName = nextName;
                  propagated = true;
                }
              }
            }
            for (const inv of store.teacherInvitations) {
              const matchesInv =
                inv.teacherUid === id ||
                (Boolean(prevEmail) && matchesTenant(inv, uniId) && norm(inv.email) === prevEmail);
              if (!matchesInv) continue;
              if (nameChanged && inv.teacherName !== nextName) {
                inv.teacherName = nextName;
                propagated = true;
              }
              if (emailChanged && inv.email !== nextEmailRaw) {
                inv.email = nextEmailRaw;
                propagated = true;
              }
            }
            for (const intake of store.applicantIntakes) {
              const matchesIntake =
                Boolean(prevEmail) && matchesTenant(intake, uniId) && norm(intake.email) === prevEmail;
              if (!matchesIntake) continue;
              if (nameChanged && intake.fullName !== nextName) {
                intake.fullName = nextName;
                propagated = true;
              }
              if (emailChanged && intake.email !== nextEmailRaw) {
                intake.email = nextEmailRaw;
                propagated = true;
              }
            }
          }
        } else if (key === 'universities') {
          const prevName = typeof prev.name === 'string' ? prev.name.trim() : '';
          const nextName = typeof next.name === 'string' ? next.name.trim() : '';
          if (nextName && nextName !== prevName) {
            for (const tx of store.billing) {
              if (tx.universityId === id && tx.universityName !== nextName) {
                tx.universityName = nextName;
                propagated = true;
              }
            }
            for (const t of store.tickets) {
              if (t.universityId === id && t.universityName !== nextName) {
                t.universityName = nextName;
                propagated = true;
              }
            }
            for (const log of store.aiLogs) {
              if (log.universityId === id && norm(log.universityName) === norm(prevName) && log.universityName !== nextName) {
                log.universityName = nextName;
                propagated = true;
              }
            }
            if (prevName) {
              for (const job of store.jobs) {
                if (norm(job.universityName) === norm(prevName) && job.universityName !== nextName) {
                  job.universityName = nextName;
                  propagated = true;
                }
              }
              for (const app of store.uniApplications) {
                if (norm(app.universityName) === norm(prevName) && app.universityName !== nextName) {
                  app.universityName = nextName;
                  propagated = true;
                }
              }
            }
          }
        } else if (key === 'courses') {
          const prevCode = typeof prev.code === 'string' ? prev.code.trim() : '';
          const nextCode = typeof next.code === 'string' ? next.code.trim() : '';
          if (nextCode && nextCode !== prevCode) {
            for (const log of store.aiLogs) {
              if (log.courseId === id && log.courseCode !== nextCode) {
                log.courseCode = nextCode;
                propagated = true;
              }
            }
            for (const exp of store.exportHistory) {
              if (exp.courseId === id && exp.courseCode !== nextCode) {
                exp.courseCode = nextCode;
                propagated = true;
              }
            }
          }
        } else if (key === 'departments') {
          const prevName = typeof prev.name === 'string' ? prev.name.trim() : '';
          const nextName = typeof next.name === 'string' ? next.name.trim() : '';
          const uniId = typeof next.universityId === 'string' ? next.universityId.trim() : '';
          if (prevName && nextName && nextName !== prevName) {
            for (const intake of store.applicantIntakes) {
              if (matchesTenant(intake, uniId) && norm(intake.departmentName) === norm(prevName)) {
                intake.departmentName = nextName;
                propagated = true;
              }
            }
          }
        }

        return propagated;
      }

      export function mergeWorkspaceSync(
        store: WorkspaceData,
        payload: WorkspaceSyncPayload,
        session: WorkspaceSession
      ): { changed: boolean; appliedCount: number } {
        let changed = false;
        let appliedCount = 0;

        if (payload.collections && typeof payload.collections === 'object' && !Array.isArray(payload.collections)) {
          const incomingCollections = payload.collections as Record<string, unknown>;
          const updatedEntities: Array<{ key: WorkspaceArrayKey; prev: AnyRecord; next: AnyRecord }> = [];
          for (const key of WORKSPACE_ARRAY_KEYS) {
            const rawList = incomingCollections[key];
            if (!Array.isArray(rawList)) continue;

            const currentList = store[key];
            const byId = new Map<string, AnyRecord>();
            for (const item of currentList) {
              const id = getRecordId(key, item);
              if (id) byId.set(id, item);
            }

            let colChanged = false;
            for (const rawItem of rawList.slice(0, MAX_ITEMS_PER_COLLECTION)) {
              const rec = asRecord(rawItem);
              if (!rec) continue;
              const id = getRecordId(key, rec);
              if (!id || id.length > 160) continue;

              const existing = byId.get(id);
              if (!canWriteRecord(key, rec, existing, session, store)) continue;

              if (JSON.stringify(existing) !== JSON.stringify(rec)) {
                if (existing && (key === 'users' || key === 'universities' || key === 'courses' || key === 'departments')) {
                  updatedEntities.push({ key, prev: existing, next: rec });
                }
                byId.set(id, rec);
                colChanged = true;
                appliedCount += 1;
              }
            }

            if (colChanged) {
              store[key] = Array.from(byId.values()).slice(0, MAX_ITEMS_PER_COLLECTION);
              changed = true;
            }
          }

          for (const entry of updatedEntities) {
            if (propagateDenormalizedEdits(store, entry.key, entry.prev, entry.next)) {
              changed = true;
            }
          }
        }

        if (payload.deletedIds && typeof payload.deletedIds === 'object' && !Array.isArray(payload.deletedIds)) {
          const incomingDeletes = payload.deletedIds as Record<string, unknown>;
          for (const key of WORKSPACE_ARRAY_KEYS) {
            const rawIds = incomingDeletes[key];
            if (!Array.isArray(rawIds) || rawIds.length === 0) continue;
            const toDelete = new Set(
              rawIds.filter((x): x is string => typeof x === 'string' && x.trim().length > 0 && x.length <= 160)
            );
            if (toDelete.size === 0) continue;
            const before = store[key].length;
            store[key] = store[key].filter((rec) => {
              const id = getRecordId(key, rec);
              if (!toDelete.has(id)) return true;
              return !canDeleteRecord(key, rec, session, store);
            });
            if (store[key].length !== before) {
              changed = true;
              appliedCount += before - store[key].length;
            }
          }
        }

        if (payload.aiPolicy !== undefined && (session.role === 'super_admin' || session.role === 'university_admin')) {
          const rec = asRecord(payload.aiPolicy);
          if (rec) {
            const next =
              session.role === 'super_admin'
                ? rec
                : { ...(store.aiPolicy || {}), tenantOverrides: rec.tenantOverrides ?? store.aiPolicy?.tenantOverrides };
            if (JSON.stringify(store.aiPolicy) !== JSON.stringify(next)) {
              store.aiPolicy = next;
              changed = true;
              appliedCount += 1;
            }
          }
        }

        if (payload.platformSettings !== undefined && session.role === 'super_admin') {
          const rec = asRecord(payload.platformSettings);
          if (rec && JSON.stringify(store.platformSettings) !== JSON.stringify(rec)) {
            store.platformSettings = rec;
            changed = true;
            appliedCount += 1;
          }
        }

        const emailKey = norm(session.email) || session.uid;
        if (payload.teacherPreferences !== undefined && (session.role === 'teacher' || session.role === 'super_admin')) {
          const rec = asRecord(payload.teacherPreferences);
          if (rec && JSON.stringify(store.teacherPreferencesByUser[emailKey]) !== JSON.stringify(rec)) {
            store.teacherPreferencesByUser[emailKey] = rec;
            changed = true;
            appliedCount += 1;
          }
        }

        if (payload.studentPreferences !== undefined && (session.role === 'student' || session.role === 'super_admin')) {
          const rec = asRecord(payload.studentPreferences);
          if (rec && JSON.stringify(store.studentPreferencesByUser[emailKey]) !== JSON.stringify(rec)) {
            store.studentPreferencesByUser[emailKey] = rec;
            changed = true;
            appliedCount += 1;
          }
        }

        if (changed) {
          store.version += 1;
          store.updatedAt = new Date().toISOString();
        }

        return { changed, appliedCount };
      }

      export function loadWorkspaceDataFromFile(filePath: string): WorkspaceData {
        const base = createEmptyWorkspaceData();
        try {
          if (!fs.existsSync(filePath)) return base;
          const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<WorkspaceData>;
          if (!raw || typeof raw !== 'object') return base;
          if (typeof raw.version === 'number' && Number.isFinite(raw.version)) base.version = raw.version;
          if (typeof raw.updatedAt === 'string') base.updatedAt = raw.updatedAt;
          for (const key of WORKSPACE_ARRAY_KEYS) {
            if (Array.isArray(raw[key])) {
              base[key] = raw[key]
                .map((item) => asRecord(item))
                .filter((item): item is AnyRecord => item !== null)
                .slice(0, MAX_ITEMS_PER_COLLECTION);
            }
          }
          base.aiPolicy = asRecord(raw.aiPolicy);
          base.platformSettings = asRecord(raw.platformSettings);
          if (raw.teacherPreferencesByUser && typeof raw.teacherPreferencesByUser === 'object') {
            base.teacherPreferencesByUser = (sanitizePlainValue(raw.teacherPreferencesByUser) || {}) as Record<string, AnyRecord>;
          }
          if (raw.studentPreferencesByUser && typeof raw.studentPreferencesByUser === 'object') {
            base.studentPreferencesByUser = (sanitizePlainValue(raw.studentPreferencesByUser) || {}) as Record<string, AnyRecord>;
          }
        } catch {
          return createEmptyWorkspaceData();
        }
        return base;
      }

      export function saveWorkspaceDataToFile(filePath: string, data: WorkspaceData): void {
        const dir = path.dirname(filePath);
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
        const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
        fs.writeFileSync(tmpPath, JSON.stringify(data), { encoding: 'utf8', mode: 0o600 });
        fs.chmodSync(tmpPath, 0o600);
        fs.renameSync(tmpPath, filePath);
      }
