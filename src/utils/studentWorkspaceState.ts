import type { Course, CourseModule, LectureMaterial, StudentPreferences, UserRole } from '../types';

export type StudyHubViewKind = 'plan_locked' | 'no_courses' | 'no_modules' | 'ready';

export interface ResolvedStudyHubState {
  kind: StudyHubViewKind;
  activeCourse?: Course;
  courseModules: CourseModule[];
  activeModule?: CourseModule;
  resolvedCourseId: string;
  resolvedModuleId: string;
}

export const DEFAULT_STUDENT_PREFERENCES: StudentPreferences = {
  notifyNewAssessments: true,
  notifyDeadlines: true,
  notifyResults: true,
  notifyFeedback: true,
};

export function resolveStudyHubState(params: {
  hasStudyHubAccess: boolean;
  courses: Course[];
  modules: CourseModule[];
  selectedCourseId?: string;
  selectedModuleId?: string;
}): ResolvedStudyHubState {
  const { hasStudyHubAccess, courses, modules, selectedCourseId, selectedModuleId } = params;

  if (!hasStudyHubAccess) {
    return {
      kind: 'plan_locked',
      courseModules: [],
      resolvedCourseId: '',
      resolvedModuleId: '',
    };
  }

  if (!courses || courses.length === 0) {
    return {
      kind: 'no_courses',
      courseModules: [],
      resolvedCourseId: '',
      resolvedModuleId: '',
    };
  }

  const activeCourse = courses.find((c) => c.id === selectedCourseId) || courses[0];
  const courseModules = (modules || [])
    .filter((m) => m.courseId === activeCourse?.id && (m.status ?? 'published') === 'published')
    .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));

  if (courseModules.length === 0) {
    return {
      kind: 'no_modules',
      activeCourse,
      courseModules: [],
      activeModule: undefined,
      resolvedCourseId: activeCourse.id,
      resolvedModuleId: '',
    };
  }

  const activeModule = courseModules.find((m) => m.id === selectedModuleId) || courseModules[0];
  return {
    kind: 'ready',
    activeCourse,
    courseModules,
    activeModule,
    resolvedCourseId: activeCourse.id,
    resolvedModuleId: activeModule.id,
  };
}

export function normalizeStudentPreferences(
  prefs?: Partial<StudentPreferences> | null
): StudentPreferences {
  return {
    notifyNewAssessments:
      typeof prefs?.notifyNewAssessments === 'boolean'
        ? prefs.notifyNewAssessments
        : DEFAULT_STUDENT_PREFERENCES.notifyNewAssessments,
    notifyDeadlines:
      typeof prefs?.notifyDeadlines === 'boolean'
        ? prefs.notifyDeadlines
        : DEFAULT_STUDENT_PREFERENCES.notifyDeadlines,
    notifyResults:
      typeof prefs?.notifyResults === 'boolean'
        ? prefs.notifyResults
        : DEFAULT_STUDENT_PREFERENCES.notifyResults,
    notifyFeedback:
      typeof prefs?.notifyFeedback === 'boolean'
        ? prefs.notifyFeedback
        : DEFAULT_STUDENT_PREFERENCES.notifyFeedback,
  };
}

export function getStudentInitials(displayName?: string | null): string {
  const cleaned = typeof displayName === 'string' ? displayName.trim() : '';
  if (!cleaned) return '';
  return cleaned
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0] || '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export function sortAssessmentsByDeadline<T extends { asmt: { dueDate?: string | null } }>(
  items: T[],
  direction: 'soonest' | 'latest'
): T[] {
  return [...items].sort((a, b) => {
    const aDue = typeof a.asmt?.dueDate === 'string' ? a.asmt.dueDate : '';
    const bDue = typeof b.asmt?.dueDate === 'string' ? b.asmt.dueDate : '';
    return direction === 'soonest' ? aDue.localeCompare(bDue) : bDue.localeCompare(aDue);
  });
}

export function formatNotificationCategoryLabel(category?: string | null): string {
  if (typeof category !== 'string' || !category.trim()) return 'general';
  return category.replace(/_/g, ' ');
}

export function safeTextLines(contentText?: string | null): string[] {
  if (typeof contentText !== 'string' || !contentText) return [];
  return contentText
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function findUserProfileByEmail<
  T extends { email?: string | null; role?: UserRole }
>(users: T[], email?: string | null, role?: UserRole): T | undefined {
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!cleanEmail || !Array.isArray(users)) return undefined;
  return users.find((u) => {
    if (!u || typeof u.email !== 'string') return false;
    if (role && u.role !== role) return false;
    return u.email.trim().toLowerCase() === cleanEmail;
  });
}

export function hasUserEmailMatch<T extends { email?: string | null }>(
  users: T[],
  email?: string | null
): boolean {
  return Boolean(findUserProfileByEmail(users, email));
}

export function resolveCourseWideSharedMaterials(
  sharedMaterials: LectureMaterial[],
  courseId?: string | null,
  publishedCourseModules: CourseModule[] = [],
  universityId?: string | null
): LectureMaterial[] {
  if (!Array.isArray(sharedMaterials) || sharedMaterials.length === 0) return [];
  const cleanCourseId = (courseId || '').trim();
  const cleanUniversityId = (universityId || '').trim();
  const publishedModIds = new Set(
    publishedCourseModules
      .filter((m) => !cleanUniversityId || m.universityId === cleanUniversityId)
      .map((m) => m.id)
  );

  return sharedMaterials.filter((mat) => {
    if (mat.visibility !== 'shared') return false;
    if (cleanUniversityId && mat.universityId !== cleanUniversityId) return false;
    const belongsToCourse = !mat.courseId || (Boolean(cleanCourseId) && mat.courseId === cleanCourseId);
    if (!belongsToCourse) return false;

    const linkedIds = [
      ...(mat.moduleId ? [mat.moduleId] : []),
      ...(Array.isArray(mat.moduleIds) ? mat.moduleIds : []),
    ].filter(Boolean);

    if (linkedIds.length === 0) return true;
    return !linkedIds.some((id) => publishedModIds.has(id));
  });
}
