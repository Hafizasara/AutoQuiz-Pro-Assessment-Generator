import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_STUDENT_PREFERENCES,
  findUserProfileByEmail,
  formatNotificationCategoryLabel,
  getStudentInitials,
  hasUserEmailMatch,
  normalizeStudentPreferences,
  resolveCourseWideSharedMaterials,
  resolveStudyHubState,
  safeTextLines,
  sortAssessmentsByDeadline,
} from './studentWorkspaceState';
import { checkEmailAvailableForRole } from './emailRoleGuard';
import type { Course, CourseModule, LectureMaterial } from '../types';

const SAMPLE_COURSES: Course[] = [
  {
    id: 'crs_1',
    universityId: 'uni_1',
    departmentId: 'dept_1',
    programId: 'prog_1',
    code: 'SE-01',
    title: 'Information Security',
    creditHours: 3,
    semester: 'Fall 2026',
    session: '2024-2028',
    teacherUid: 'tch_1',
    teacherName: 'Dr. Ali',
    studentCount: 0,
    status: 'open',
  },
];

const SAMPLE_MODULES: CourseModule[] = [
  {
    id: 'mod_2',
    universityId: 'uni_1',
    courseId: 'crs_1',
    orderIndex: 2,
    title: 'Symmetric Cryptography',
    description: 'AES and stream ciphers',
    aiSummary: '',
    flashcards: [],
    passThreshold: 75,
    status: 'published',
  },
  {
    id: 'mod_1',
    universityId: 'uni_1',
    courseId: 'crs_1',
    orderIndex: 1,
    title: 'Security Foundations',
    description: 'CIA triad',
    aiSummary: '',
    flashcards: [],
    passThreshold: 75,
    status: 'published',
  },
  {
    id: 'mod_3',
    universityId: 'uni_1',
    courseId: 'crs_1',
    orderIndex: 3,
    title: 'Draft Module',
    description: 'Not published yet',
    aiSummary: '',
    flashcards: [],
    passThreshold: 75,
    status: 'draft',
  },
];

test('resolveStudyHubState returns plan_locked when Study Hub is excluded by plan', () => {
  const res = resolveStudyHubState({
    hasStudyHubAccess: false,
    courses: SAMPLE_COURSES,
    modules: SAMPLE_MODULES,
  });
  assert.equal(res.kind, 'plan_locked');
  assert.equal(res.courseModules.length, 0);
});

test('resolveStudyHubState returns no_courses when student has no enrolled courses', () => {
  const res = resolveStudyHubState({
    hasStudyHubAccess: true,
    courses: [],
    modules: SAMPLE_MODULES,
  });
  assert.equal(res.kind, 'no_courses');
  assert.equal(res.activeCourse, undefined);
  assert.equal(res.activeModule, undefined);
});

test('resolveStudyHubState returns no_modules when enrolled course has 0 published modules (PTUT SE-01 scenario)', () => {
  const res = resolveStudyHubState({
    hasStudyHubAccess: true,
    courses: SAMPLE_COURSES,
    modules: [{ ...SAMPLE_MODULES[2] }], // only draft module
  });
  assert.equal(res.kind, 'no_modules');
  assert.equal(res.activeCourse?.id, 'crs_1');
  assert.equal(res.activeModule, undefined);
  assert.equal(res.courseModules.length, 0);
});

test('resolveStudyHubState selects first published module in order when course hydrates asynchronously', () => {
  const res = resolveStudyHubState({
    hasStudyHubAccess: true,
    courses: SAMPLE_COURSES,
    modules: SAMPLE_MODULES,
    selectedCourseId: '',
    selectedModuleId: '',
  });
  assert.equal(res.kind, 'ready');
  assert.equal(res.resolvedCourseId, 'crs_1');
  assert.equal(res.resolvedModuleId, 'mod_1');
  assert.deepEqual(
    res.courseModules.map((m) => m.id),
    ['mod_1', 'mod_2']
  );
});

test('normalizeStudentPreferences safely handles undefined or partial objects', () => {
  assert.deepEqual(normalizeStudentPreferences(undefined), DEFAULT_STUDENT_PREFERENCES);
  assert.deepEqual(normalizeStudentPreferences({ notifyResults: false }), {
    notifyNewAssessments: true,
    notifyDeadlines: true,
    notifyResults: false,
    notifyFeedback: true,
  });
});

test('defensive formatters never throw on missing fields', () => {
  assert.equal(getStudentInitials(undefined), '');
  assert.equal(getStudentInitials('  Ayesha Khan '), 'AK');
  assert.equal(formatNotificationCategoryLabel(undefined), 'general');
  assert.equal(formatNotificationCategoryLabel('submission_confirm'), 'submission confirm');
  assert.deepEqual(safeTextLines(undefined), []);
  assert.deepEqual(safeTextLines('Line 1\n\nLine 2'), ['Line 1', 'Line 2']);

  const sorted = sortAssessmentsByDeadline(
    [
      { asmt: { dueDate: undefined } },
      { asmt: { dueDate: '2026-12-30' } },
      { asmt: { dueDate: '2026-12-20' } },
    ],
    'soonest'
  );
  assert.deepEqual(
    sorted.map((item) => item.asmt.dueDate),
    [undefined, '2026-12-20', '2026-12-30']
  );
});

test('findUserProfileByEmail handles student-scoped sanitized peer users where email is omitted', () => {
  const sanitizedUsers = [
    {
      uid: 'usr_ua_mxv7pnsm',
      displayName: 'University Admin',
      role: 'university_admin' as const,
      universityId: 'uni_ptut',
      email: undefined as unknown as string,
    },
    {
      uid: 'usr_ua_mxut5ltd',
      displayName: 'Delegated Admin',
      role: 'university_admin' as const,
      universityId: 'uni_ptut',
      email: undefined as unknown as string,
    },
    {
      uid: 'usr_st_1',
      displayName: 'Ayesha Student',
      role: 'student' as const,
      universityId: 'uni_ptut',
      email: '24-st-043@students.ptut.edu.pk',
    },
  ];

  const foundStudent = findUserProfileByEmail(
    sanitizedUsers,
    '24-ST-043@students.ptut.edu.pk',
    'student'
  );
  assert.equal(foundStudent?.uid, 'usr_st_1');
  assert.equal(hasUserEmailMatch(sanitizedUsers, '24-st-043@students.ptut.edu.pk'), true);
  assert.equal(findUserProfileByEmail(sanitizedUsers, '24-st-043@students.ptut.edu.pk', 'teacher'), undefined);

  const roleCheck = checkEmailAvailableForRole({
    email: 'new-faculty@ptut.edu.pk',
    targetRole: 'teacher',
    users: sanitizedUsers,
    teacherInvitations: [{ email: undefined as unknown as string, status: 'pending' }],
  });
  assert.equal(roleCheck.ok, true);
});

test('resolveCourseWideSharedMaterials surfaces shared course materials without a published module link', () => {
  const publishedMods = SAMPLE_MODULES.filter((m) => m.status === 'published');
  const mats: LectureMaterial[] = [
    {
      id: 'mat_unlinked',
      universityId: 'uni_1',
      courseId: 'crs_1',
      moduleId: '',
      moduleIds: [],
      title: 'Course Syllabus & Reading Guide',
      fileType: 'PDF',
      contentText: 'Syllabus details for enrolled students.',
      visibility: 'shared',
      version: 1,
      uploadedByUid: 'tch_1',
      updatedAt: '2026-12-24',
    },
    {
      id: 'mat_draft_only',
      universityId: 'uni_1',
      courseId: 'crs_1',
      moduleId: 'mod_3',
      title: 'Upcoming Module Preview',
      fileType: 'SLIDES',
      contentText: 'Preview notes.',
      visibility: 'shared',
      version: 1,
      uploadedByUid: 'tch_1',
      updatedAt: '2026-12-24',
    },
    {
      id: 'mat_published_mod',
      universityId: 'uni_1',
      courseId: 'crs_1',
      moduleId: 'mod_1',
      title: 'Week 1 Lecture Slides',
      fileType: 'SLIDES',
      contentText: 'CIA Triad notes.',
      visibility: 'shared',
      version: 1,
      uploadedByUid: 'tch_1',
      updatedAt: '2026-12-24',
    },
    {
      id: 'mat_private',
      universityId: 'uni_1',
      courseId: 'crs_1',
      moduleId: '',
      title: 'Instructor Answer Key',
      fileType: 'PDF',
      contentText: 'Private key.',
      visibility: 'private',
      version: 1,
      uploadedByUid: 'tch_1',
      updatedAt: '2026-12-24',
    },
    {
      id: 'mat_other_uni',
      universityId: 'uni_2',
      courseId: 'crs_1',
      moduleId: '',
      title: 'Other Tenant Shared Notes',
      fileType: 'PDF',
      contentText: 'Should never leak across universities.',
      visibility: 'shared',
      version: 1,
      uploadedByUid: 'tch_2',
      updatedAt: '2026-12-24',
    },
  ];

  const wide = resolveCourseWideSharedMaterials(mats, 'crs_1', publishedMods, 'uni_1');
  assert.deepEqual(
    wide.map((m) => m.id),
    ['mat_unlinked', 'mat_draft_only']
  );
});

