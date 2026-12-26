import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildWorkspaceResponseForSession,
  createEmptyWorkspaceData,
  loadWorkspaceDataFromFile,
  mergeWorkspaceSync,
  saveWorkspaceDataToFile,
  type WorkspaceSession,
} from './workspaceStore.js';
import { signPracticeQuizToken } from './securityControls.js';

const SUPER_ADMIN: WorkspaceSession = {
  uid: 'usr_super',
  email: 'super@autoquiz.test',
  role: 'super_admin',
  universityId: 'platform',
};

const UNI_A_ADMIN: WorkspaceSession = {
  uid: 'usr_adm_a',
  email: 'admin@ptut.test',
  role: 'university_admin',
  universityId: 'uni_a',
};

const UNI_B_ADMIN: WorkspaceSession = {
  uid: 'usr_adm_b',
  email: 'admin@other.test',
  role: 'university_admin',
  universityId: 'uni_b',
};

const UNI_A_TEACHER: WorkspaceSession = {
  uid: 'usr_tch_a',
  email: 'teacher@ptut.test',
  role: 'teacher',
  universityId: 'uni_a',
};

const UNI_A_STUDENT: WorkspaceSession = {
  uid: 'usr_stu_a',
  email: 'student@ptut.test',
  role: 'student',
  universityId: 'uni_a',
};

test('university admin persists departments, programs, courses, and invitations across reloads without wiping other tenants', () => {
  const store = createEmptyWorkspaceData();

  mergeWorkspaceSync(
    store,
    {
      collections: {
        universities: [
          { id: 'uni_a', name: 'PTUT', status: 'active', subscriptionTier: 'plan_all_inclusive', subscriptionStatus: 'active' },
          { id: 'uni_b', name: 'Other', status: 'active', subscriptionTier: 'plan_management', subscriptionStatus: 'active' },
        ],
      },
    },
    SUPER_ADMIN
  );

  const res = mergeWorkspaceSync(
    store,
    {
      collections: {
        departments: [{ id: 'dept_se', universityId: 'uni_a', name: 'Software Engineering', code: 'SE' }],
        programs: [{ id: 'prog_bsse', universityId: 'uni_a', departmentId: 'dept_se', name: 'BSSE' }],
        courses: [{ id: 'crs_sec', universityId: 'uni_a', departmentId: 'dept_se', code: 'SE-01', title: 'Info Sec' }],
        teacherInvitations: [{ id: 'inv_1', universityId: 'uni_a', email: 't1@ptut.test', status: 'pending' }],
      },
    },
    UNI_A_ADMIN
  );

  assert.equal(res.changed, true);
  assert.equal(res.appliedCount, 4);

  const uniAView = buildWorkspaceResponseForSession(store, UNI_A_ADMIN);
  assert.equal(uniAView.collections.departments?.length, 1);
  assert.equal(uniAView.collections.programs?.length, 1);
  assert.equal(uniAView.collections.courses?.length, 1);
  assert.equal(uniAView.collections.teacherInvitations?.length, 1);
  assert.equal(uniAView.collections.universities?.length, 1);

  const uniBView = buildWorkspaceResponseForSession(store, UNI_B_ADMIN);
  assert.equal(uniBView.collections.departments?.length, 0);
  assert.equal(uniBView.collections.courses?.length, 0);
  assert.equal(uniBView.collections.teacherInvitations?.length, 0);
});

test('prevents cross-tenant writes, role escalation, and student access to private materials or drafts', () => {
  const store = createEmptyWorkspaceData();

  mergeWorkspaceSync(
    store,
    {
      collections: {
        departments: [{ id: 'dept_b', universityId: 'uni_b', name: 'Physics', code: 'PHY' }],
        materials: [
          { id: 'mat_priv', universityId: 'uni_a', visibility: 'private', title: 'Faculty Key' },
          { id: 'mat_pub', universityId: 'uni_a', visibility: 'shared', title: 'Lecture 1' },
        ],
        assessments: [
          { id: 'asmt_draft', universityId: 'uni_a', status: 'draft', title: 'Hidden Draft' },
          { id: 'asmt_pub', universityId: 'uni_a', status: 'published', title: 'Midterm' },
        ],
        users: [
          { uid: 'usr_stu_a', email: 'student@ptut.test', role: 'student', universityId: 'uni_a', status: 'active' },
        ],
      },
    },
    SUPER_ADMIN
  );

  // Uni A admin cannot write into Uni B or create super_admin
  const badAdmin = mergeWorkspaceSync(
    store,
    {
      collections: {
        departments: [{ id: 'dept_b_hack', universityId: 'uni_b', name: 'Hacked' }],
        users: [{ uid: 'usr_evil', email: 'evil@ptut.test', role: 'super_admin', universityId: 'uni_a' }],
      },
    },
    UNI_A_ADMIN
  );
  assert.equal(badAdmin.appliedCount, 0);

  // Student sees only shared materials and published assessments
  const stuView = buildWorkspaceResponseForSession(store, UNI_A_STUDENT);
  assert.equal(stuView.collections.materials?.length, 1);
  assert.equal(stuView.collections.materials?.[0].id, 'mat_pub');
  assert.equal(stuView.collections.assessments?.length, 1);
  assert.equal(stuView.collections.assessments?.[0].id, 'asmt_pub');

  // Student cannot escalate own role or overwrite assessments
  mergeWorkspaceSync(
    store,
    {
      collections: {
        users: [{ uid: 'usr_stu_a', email: 'student@ptut.test', role: 'super_admin', universityId: 'uni_a', displayName: 'Ali' }],
        assessments: [{ id: 'asmt_pub', universityId: 'uni_a', status: 'closed', title: 'Tampered' }],
        attempts: [{ id: 'att_1', universityId: 'uni_a', studentUid: 'usr_stu_a', studentEmail: 'student@ptut.test', scorePercent: 80 }],
      },
    },
    UNI_A_STUDENT
  );

  assert.equal(store.users[0].role, 'student');
  assert.equal(store.users[0].displayName, 'Ali');
  assert.equal(store.assessments.find((a) => a.id === 'asmt_pub')?.title, 'Midterm');
  assert.equal(store.attempts.length, 1);

  // Teacher can see and save modules/questions/assessments in own uni
  mergeWorkspaceSync(
    store,
    {
      collections: {
        questions: [{ id: 'q_1', universityId: 'uni_a', prompt: 'What is TLS?' }],
      },
    },
    UNI_A_TEACHER
  );
  assert.equal(store.questions.length, 1);
});

test('atomic save and reload preserves workspace state on disk across restarts', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aq-ws-test-'));
  const filePath = path.join(tmpDir, 'workspace-state.json');
  try {
    const store = createEmptyWorkspaceData();
    mergeWorkspaceSync(
      store,
      {
        collections: {
          courses: [{ id: 'crs_1', universityId: 'uni_a', code: 'CS-101', title: 'Algorithms' }],
        },
        teacherPreferences: { notifySubmissions: false },
      },
      UNI_A_TEACHER
    );
    mergeWorkspaceSync(
      store,
      {
        collections: {
          courses: [{ id: 'crs_2', universityId: 'uni_a', code: 'SE-202', title: 'Security' }],
        },
      },
      UNI_A_ADMIN
    );
    saveWorkspaceDataToFile(filePath, store);

    const reloaded = loadWorkspaceDataFromFile(filePath);
    assert.equal(reloaded.courses.length, 1); // teacher cannot write courses; admin can
    assert.equal(reloaded.courses[0].id, 'crs_2');
    assert.equal(reloaded.teacherPreferencesByUser['teacher@ptut.test']?.notifySubmissions, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('prevents duplicate-email second role user records and conflicting faculty invitations during sync', () => {
  const store = createEmptyWorkspaceData();
  mergeWorkspaceSync(
    store,
    {
      collections: {
        users: [
          { uid: 'usr_ua_1', email: 'sara@ptut.edu.pk', role: 'university_admin', universityId: 'uni_a', status: 'active' },
        ],
      },
    },
    UNI_A_ADMIN
  );

  const conflictSync = mergeWorkspaceSync(
    store,
    {
      collections: {
        users: [
          { uid: 'usr_teacher_dup', email: 'SARA@ptut.edu.pk', role: 'teacher', universityId: 'uni_a', status: 'active' },
        ],
        teacherInvitations: [
          { id: 'inv_conflict', email: 'sara@ptut.edu.pk', universityId: 'uni_a', status: 'pending' },
        ],
      },
    },
    UNI_A_ADMIN
  );

  assert.equal(conflictSync.appliedCount, 0);
  assert.equal(store.users.length, 1);
  assert.equal(store.users[0].role, 'university_admin');
  assert.equal(store.teacherInvitations.length, 0);
});

test('scopes jobs and emailLogs to caller university and strips legacy geminiApiKey', () => {
  const store = createEmptyWorkspaceData();
  mergeWorkspaceSync(
    store,
    {
      collections: {
        universities: [
          { id: 'uni_a', name: 'PTUT', status: 'active', geminiApiKey: 'AIzaTestLeakShouldStrip' },
          { id: 'uni_b', name: 'Other Uni', status: 'active' },
        ],
        users: [
          { uid: 'usr_stu_a', email: 'student@ptut.test', role: 'student', universityId: 'uni_a', status: 'active' },
        ],
        jobs: [
          { id: 'job_a', universityName: 'PTUT', type: 'ai_generation', status: 'completed' },
          { id: 'job_b', universityName: 'Other Uni', type: 'ai_generation', status: 'failed' },
        ],
        emailLogs: [
          { id: 'em_a', recipient: 'student@ptut.test', subject: 'Welcome A', status: 'sent' },
          { id: 'em_b', recipient: 'secret@other.test', subject: 'Reset Code B', status: 'sent' },
        ],
      },
    },
    SUPER_ADMIN
  );

  const uniAView = buildWorkspaceResponseForSession(store, UNI_A_ADMIN);
  assert.equal((uniAView.collections.universities?.[0] as Record<string, unknown>)?.geminiApiKey, undefined);
  assert.equal(uniAView.collections.jobs?.length, 1);
  assert.equal(uniAView.collections.jobs?.[0].id, 'job_a');
  assert.equal(uniAView.collections.emailLogs?.length, 1);
  assert.equal(uniAView.collections.emailLogs?.[0].id, 'em_a');
});

test('never exposes passwordHash to any role and prevents client sync from clearing passwordHash', () => {
  const store = createEmptyWorkspaceData();
  store.users.push({
    uid: 'usr_stu_a',
    email: 'student@ptut.test',
    displayName: 'Ali',
    role: 'student',
    universityId: 'uni_a',
    status: 'active',
    activationStatus: 'active',
    passwordHash: 'scrypt_salt:scrypt_secret_hash',
  });

  for (const session of [SUPER_ADMIN, UNI_A_ADMIN, UNI_A_TEACHER, UNI_A_STUDENT]) {
    const res = buildWorkspaceResponseForSession(store, session);
    assert.equal(res.collections.users?.length, 1);
    assert.equal((res.collections.users?.[0] as Record<string, unknown>).passwordHash, undefined);
  }

  mergeWorkspaceSync(
    store,
    {
      collections: {
        users: [
          {
            uid: 'usr_stu_a',
            email: 'student@ptut.test',
            displayName: 'Ali Updated',
            role: 'student',
            universityId: 'uni_a',
            passwordHash: 'tampered_hash',
          },
        ],
      },
    },
    UNI_A_STUDENT
  );

  assert.equal(store.users[0].displayName, 'Ali Updated');
  assert.equal(store.users[0].passwordHash, 'scrypt_salt:scrypt_secret_hash');
});

test('scopes student questions, strips official answers, grades official attempts server-side, and blocks cross-tenant ticket/audit overwrites', () => {
  const store = createEmptyWorkspaceData();
  store.users.push({
    uid: 'usr_stu_a',
    email: 'student@ptut.test',
    displayName: 'Ali',
    role: 'student',
    universityId: 'uni_a',
    assignedCourseIds: ['crs_1'],
    status: 'active',
    activationStatus: 'active',
  });
  store.questions.push(
    {
      id: 'q_draft',
      universityId: 'uni_a',
      courseId: 'crs_1',
      status: 'draft',
      poolScope: 'practice',
      type: 'mcq',
      prompt: 'Draft Q',
      correctAnswer: 'A',
    },
    {
      id: 'q_other_crs',
      universityId: 'uni_a',
      courseId: 'crs_other',
      status: 'approved',
      poolScope: 'practice',
      type: 'mcq',
      prompt: 'Unenrolled Q',
      correctAnswer: 'B',
    },
    {
      id: 'q_official',
      universityId: 'uni_a',
      courseId: 'crs_1',
      status: 'approved',
      poolScope: 'official',
      type: 'mcq',
      prompt: 'Official Q',
      options: ['A', 'B'],
      correctAnswer: 'A',
      explanation: 'Secret key',
      marks: 10,
    },
    {
      id: 'q_practice',
      universityId: 'uni_a',
      courseId: 'crs_1',
      status: 'approved',
      poolScope: 'practice',
      type: 'mcq',
      prompt: 'Practice Q',
      options: ['A', 'B'],
      correctAnswer: 'B',
    }
  );
  store.assessments.push({
    id: 'asmt_off',
    universityId: 'uni_a',
    courseId: 'crs_1',
    status: 'published',
    resultsReleased: false,
    questionIds: ['q_official'],
  });
  store.tickets.push({
    id: 'tkt_other',
    universityId: 'uni_b',
    submitterEmail: 'victim@unib.test',
    subject: 'Victim Ticket',
  });
  store.auditLogs.push({
    id: 'aud_other',
    universityId: 'uni_b',
    actorEmail: 'admin@unib.test',
    action: 'CRITICAL_EVENT',
  });

  const stuView = buildWorkspaceResponseForSession(store, UNI_A_STUDENT);
  assert.equal(stuView.collections.questions?.length, 2);
  const offQ = stuView.collections.questions?.find((q) => q.id === 'q_official');
  const pracQ = stuView.collections.questions?.find((q) => q.id === 'q_practice');
  assert.equal(offQ?.correctAnswer, '');
  assert.equal(offQ?.explanation, undefined);
  assert.equal(pracQ?.correctAnswer, 'B');

  // Student tries to overwrite foreign ticket/audit, change own email, and forge 100% score on official attempt
  mergeWorkspaceSync(
    store,
    {
      collections: {
        users: [
          {
            uid: 'usr_stu_a',
            email: 'hijacked@evil.test',
            displayName: 'Ali',
            role: 'student',
            universityId: 'uni_a',
          },
        ],
        tickets: [
          { id: 'tkt_other', universityId: 'uni_a', submitterEmail: 'student@ptut.test', subject: 'Overwritten' },
        ],
        auditLogs: [
          { id: 'aud_other', universityId: 'uni_a', actorEmail: 'student@ptut.test', action: 'Forged' },
        ],
        attempts: [
          {
            id: 'att_off_1',
            universityId: 'uni_a',
            courseId: 'crs_1',
            assessmentId: 'asmt_off',
            mode: 'official',
            studentUid: 'usr_stu_a',
            studentEmail: 'student@ptut.test',
            submissionStatus: 'submitted',
            questionIds: ['q_official'],
            answers: { q_official: 'B' }, // wrong answer (correct is 'A')
            scorePercent: 100,
            passed: true,
            correctCount: 1,
          },
        ],
      },
    },
    UNI_A_STUDENT
  );

  assert.equal(store.users[0].email, 'student@ptut.test');
  assert.equal(store.tickets[0].subject, 'Victim Ticket');
  assert.equal(store.auditLogs[0].action, 'CRITICAL_EVENT');
  assert.equal(store.attempts[0].scorePercent, 0);
  assert.equal(store.attempts[0].passed, false);
  assert.equal(store.attempts[0].submissionStatus, 'graded');

  // Subsequent attempt rewrite by student is blocked once graded
  mergeWorkspaceSync(
    store,
    {
      collections: {
        attempts: [
          {
            id: 'att_off_1',
            universityId: 'uni_a',
            courseId: 'crs_1',
            assessmentId: 'asmt_off',
            mode: 'official',
            studentUid: 'usr_stu_a',
            studentEmail: 'student@ptut.test',
            submissionStatus: 'graded',
            scorePercent: 100,
            passed: true,
          },
        ],
      },
    },
    UNI_A_STUDENT
  );
  assert.equal(store.attempts[0].scorePercent, 0);
});

test('prevents university admin from editing billing records or raising customPlanConfig limits', () => {
  const store = createEmptyWorkspaceData();
  store.universities.push({
    id: 'uni_a',
    name: 'PTUT',
    status: 'active',
    subscriptionTier: 'plan_custom',
    subscriptionStatus: 'active',
    aiDailyQuota: 500,
    customPlanConfig: { maxTeachers: 10, maxStudents: 100, dailyAiRunsLimit: 500 },
  });

  const res = mergeWorkspaceSync(
    store,
    {
      collections: {
        universities: [
          {
            id: 'uni_a',
            name: 'PTUT Updated',
            status: 'active',
            subscriptionTier: 'plan_all_inclusive',
            aiDailyQuota: 999999,
            customPlanConfig: { maxTeachers: 99999, maxStudents: 999999, dailyAiRunsLimit: 999999 },
          },
        ],
        billing: [
          { id: 'bill_fake', universityId: 'uni_a', amount: 0, status: 'paid' },
        ],
      },
    },
    UNI_A_ADMIN
  );

  assert.equal(res.changed, true);
  assert.equal(store.universities[0].name, 'PTUT Updated');
  assert.equal(store.universities[0].subscriptionTier, 'plan_custom');
  assert.equal(store.universities[0].aiDailyQuota, 500);
  assert.deepEqual(store.universities[0].customPlanConfig, { maxTeachers: 10, maxStudents: 100, dailyAiRunsLimit: 500 });
  assert.equal(store.billing.length, 0);
});

test('students can consume an existing reassessmentAuthorization for themselves but cannot forge or un-consume one', () => {
  const store = createEmptyWorkspaceData();
  store.reassessmentAuthorizations.push({
    id: 'reauth_1',
    universityId: 'uni_a',
    assessmentId: 'asmt_1',
    studentUid: 'usr_stu_a',
    studentName: 'Ali',
    authorizedByUid: 'usr_tch_a',
    authorizedByName: 'Dr. Khan',
    reason: 'Approved retake',
    consumed: false,
    createdAt: '2026-01-01',
  });

  // Student cannot forge a brand-new reassessment grant
  const forgeRes = mergeWorkspaceSync(
    store,
    {
      collections: {
        reassessmentAuthorizations: [
          {
            id: 'reauth_forged',
            universityId: 'uni_a',
            assessmentId: 'asmt_1',
            studentUid: 'usr_stu_a',
            consumed: false,
          },
        ],
      },
    },
    UNI_A_STUDENT
  );
  assert.equal(forgeRes.appliedCount, 0);
  assert.equal(store.reassessmentAuthorizations.length, 1);

  // Student consuming their own grant persists consumed: true (even if client tries to set consumed: false or tamper reason)
  const consumeRes = mergeWorkspaceSync(
    store,
    {
      collections: {
        reassessmentAuthorizations: [
          {
            id: 'reauth_1',
            universityId: 'uni_a',
            assessmentId: 'asmt_other',
            studentUid: 'usr_stu_a',
            reason: 'Tampered',
            consumed: false,
          },
        ],
      },
    },
    UNI_A_STUDENT
  );
  assert.equal(consumeRes.appliedCount, 1);
  assert.equal(store.reassessmentAuthorizations[0].consumed, true);
  assert.equal(store.reassessmentAuthorizations[0].assessmentId, 'asmt_1');
  assert.equal(store.reassessmentAuthorizations[0].reason, 'Approved retake');
});

test('blocks mode-switching forged scores, hides both/unlabeled/showAnswerKeyOnRelease=false keys, and blocks duplicate/late official attempts', () => {
  const store = createEmptyWorkspaceData();
  store.users.push({
    uid: 'usr_stu_a',
    email: 'student@ptut.test',
    displayName: 'Ali',
    role: 'student',
    universityId: 'uni_a',
    assignedCourseIds: ['crs_1'],
    status: 'active',
    activationStatus: 'active',
  });
  store.questions.push(
    {
      id: 'q_both',
      universityId: 'uni_a',
      courseId: 'crs_1',
      status: 'approved',
      poolScope: 'both',
      type: 'mcq',
      prompt: 'Both Q',
      options: ['A', 'B'],
      correctAnswer: 'A',
      marks: 5,
    },
    {
      id: 'q_unlabeled',
      universityId: 'uni_a',
      courseId: 'crs_1',
      status: 'approved',
      type: 'mcq',
      prompt: 'Unlabeled Q',
      options: ['A', 'B'],
      correctAnswer: 'B',
      marks: 5,
    }
  );
  store.assessments.push(
    {
      id: 'asmt_open',
      universityId: 'uni_a',
      courseId: 'crs_1',
      status: 'published',
      dueDate: '2099-12-31',
      resultsReleased: true,
      showAnswerKeyOnRelease: false,
      questionIds: ['q_both', 'q_unlabeled'],
    },
    {
      id: 'asmt_late',
      universityId: 'uni_a',
      courseId: 'crs_1',
      status: 'published',
      dueDate: '2020-01-01',
      resultsReleased: false,
      questionIds: ['q_both'],
    }
  );

  // 1. Both & unlabeled answers are hidden even when resultsReleased=true if showAnswerKeyOnRelease=false
  store.attempts.push({
    id: 'att_existing',
    universityId: 'uni_a',
    courseId: 'crs_1',
    assessmentId: 'asmt_open',
    mode: 'official',
    studentUid: 'usr_stu_a',
    studentEmail: 'student@ptut.test',
    submissionStatus: 'in_progress',
    questionIds: ['q_both', 'q_unlabeled'],
    scorePercent: 0,
  });
  const stuView = buildWorkspaceResponseForSession(store, UNI_A_STUDENT);
  assert.equal(stuView.collections.questions?.find((q) => q.id === 'q_both')?.correctAnswer, '');
  assert.equal(stuView.collections.questions?.find((q) => q.id === 'q_unlabeled')?.correctAnswer, '');

  // 2. Sending mode: 'practice' or omitting mode over an in-progress official exam still grades server-side as official
  mergeWorkspaceSync(
    store,
    {
      collections: {
        attempts: [
          {
            id: 'att_existing',
            universityId: 'uni_a',
            courseId: 'crs_1',
            assessmentId: 'asmt_open',
            mode: 'practice',
            studentUid: 'usr_stu_a',
            studentEmail: 'student@ptut.test',
            submissionStatus: 'submitted',
            answers: { q_both: 'B', q_unlabeled: 'A' }, // both wrong
            scorePercent: 100,
            passed: true,
          },
        ],
      },
    },
    UNI_A_STUDENT
  );
  assert.equal(store.attempts[0].mode, 'official');
  assert.equal(store.attempts[0].scorePercent, 0);
  assert.equal(store.attempts[0].passed, false);

  // 3. Second attempt under new ID (without grant) & late submission past dueDate are both blocked
  const extraAndLate = mergeWorkspaceSync(
    store,
    {
      collections: {
        attempts: [
          {
            id: 'att_extra',
            universityId: 'uni_a',
            courseId: 'crs_1',
            assessmentId: 'asmt_open',
            mode: 'official',
            studentUid: 'usr_stu_a',
            studentEmail: 'student@ptut.test',
            submissionStatus: 'submitted',
            answers: { q_both: 'A', q_unlabeled: 'B' },
            scorePercent: 100,
          },
          {
            id: 'att_late_1',
            universityId: 'uni_a',
            courseId: 'crs_1',
            assessmentId: 'asmt_late',
            mode: 'official',
            studentUid: 'usr_stu_a',
            studentEmail: 'student@ptut.test',
            submissionStatus: 'submitted',
            answers: { q_both: 'A' },
            scorePercent: 100,
          },
        ],
      },
    },
    UNI_A_STUDENT
  );
  assert.equal(extraAndLate.appliedCount, 0);
  assert.equal(store.attempts.length, 1);
});

test('scopes teacher writes/deletes to assigned courses and blocks student cross-course access, early submissions, and foreign notification deletion', () => {
  const store = createEmptyWorkspaceData();
  store.users.push(
    {
      uid: 'usr_tch_a',
      email: 'teacher@ptut.test',
      displayName: 'Dr. A',
      role: 'teacher',
      universityId: 'uni_a',
      assignedCourseIds: ['crs_assigned'],
      status: 'active',
      activationStatus: 'active',
    },
    {
      uid: 'usr_stu_a',
      email: 'student@ptut.test',
      displayName: 'Ali',
      role: 'student',
      universityId: 'uni_a',
      assignedCourseIds: ['crs_assigned'],
      status: 'active',
      activationStatus: 'active',
    }
  );
  store.courses.push(
    { id: 'crs_assigned', universityId: 'uni_a', teacherUid: 'usr_tch_a', code: 'CS101', title: 'Assigned' },
    { id: 'crs_other', universityId: 'uni_a', teacherUid: 'usr_tch_other', code: 'CS999', title: 'Other' }
  );
  store.modules.push(
    { id: 'mod_1', universityId: 'uni_a', courseId: 'crs_assigned', title: 'M1' },
    { id: 'mod_2', universityId: 'uni_a', courseId: 'crs_other', title: 'M2' }
  );
  store.materials.push(
    { id: 'mat_1', universityId: 'uni_a', courseId: 'crs_assigned', visibility: 'shared', title: 'S1' },
    { id: 'mat_2', universityId: 'uni_a', courseId: 'crs_other', visibility: 'shared', title: 'S2' }
  );
  store.assessments.push(
    { id: 'asmt_future', universityId: 'uni_a', courseId: 'crs_assigned', status: 'published', startTime: '2099-01-01T00:00:00Z', dueDate: '2099-12-31', questionIds: [] },
    { id: 'asmt_other', universityId: 'uni_a', courseId: 'crs_other', status: 'published', dueDate: '2099-12-31', questionIds: [] }
  );
  store.studentNotifications.push(
    { id: 'not_mine', universityId: 'uni_a', studentUid: 'usr_stu_a', title: 'Mine' },
    { id: 'not_other', universityId: 'uni_a', studentUid: 'usr_stu_other', title: 'Other' }
  );

  // Teacher cannot edit/create/delete in crs_other, but can in crs_assigned
  const badTeacherSync = mergeWorkspaceSync(
    store,
    {
      collections: {
        assessments: [
          { id: 'asmt_hack', universityId: 'uni_a', courseId: 'crs_other', status: 'published', title: 'Hijacked' },
          { id: 'asmt_other', universityId: 'uni_a', courseId: 'crs_other', status: 'closed', title: 'Tampered' },
        ],
        questions: [
          { id: 'q_hack', universityId: 'uni_a', courseId: 'crs_other', prompt: 'Illegal' },
        ],
      },
      deletedIds: {
        modules: ['mod_2'],
        materials: ['mat_2'],
        assessments: ['asmt_other'],
      },
    },
    UNI_A_TEACHER
  );
  assert.equal(badTeacherSync.appliedCount, 0);
  assert.equal(store.assessments.length, 2);
  assert.equal(store.assessments[1].status, 'published');
  assert.equal(store.modules.length, 2);
  assert.equal(store.materials.length, 2);

  const goodTeacherSync = mergeWorkspaceSync(
    store,
    {
      collections: {
        questions: [{ id: 'q_ok', universityId: 'uni_a', courseId: 'crs_assigned', prompt: 'Allowed' }],
      },
    },
    UNI_A_TEACHER
  );
  assert.equal(goodTeacherSync.appliedCount, 1);

  // Student only sees enrolled course modules/materials/assessments
  const stuView = buildWorkspaceResponseForSession(store, UNI_A_STUDENT);
  assert.deepEqual(stuView.collections.modules?.map((m) => m.id), ['mod_1']);
  assert.deepEqual(stuView.collections.materials?.map((m) => m.id), ['mat_1']);
  assert.deepEqual(stuView.collections.assessments?.map((a) => a.id), ['asmt_future']);

  // Student cannot submit official attempts for unenrolled course or before startTime, nor delete another student's notification
  const badStudentSync = mergeWorkspaceSync(
    store,
    {
      collections: {
        attempts: [
          {
            id: 'att_unenrolled',
            universityId: 'uni_a',
            courseId: 'crs_other',
            assessmentId: 'asmt_other',
            mode: 'official',
            studentUid: 'usr_stu_a',
            studentEmail: 'student@ptut.test',
            submissionStatus: 'submitted',
          },
          {
            id: 'att_early',
            universityId: 'uni_a',
            courseId: 'crs_assigned',
            assessmentId: 'asmt_future',
            mode: 'official',
            studentUid: 'usr_stu_a',
            studentEmail: 'student@ptut.test',
            submissionStatus: 'submitted',
          },
        ],
      },
      deletedIds: {
        studentNotifications: ['not_other', 'not_mine'],
      },
    },
    UNI_A_STUDENT
  );
  assert.equal(store.attempts.length, 0);
  assert.deepEqual(store.studentNotifications.map((n) => n.id), ['not_other']);
  assert.equal(badStudentSync.appliedCount, 1); // only not_mine deleted
});

test('auto-consumes retake grants, allows authorized retakes past dueDate, enforces timeLimitMinutes, and blocks guessing exam questions via practice', () => {
  const store = createEmptyWorkspaceData();
  store.users.push({
    uid: 'usr_stu_a',
    email: 'student@ptut.test',
    displayName: 'Ali',
    role: 'student',
    universityId: 'uni_a',
    assignedCourseIds: ['crs_1'],
    status: 'active',
    activationStatus: 'active',
  });
  store.questions.push({
    id: 'q_exam',
    universityId: 'uni_a',
    courseId: 'crs_1',
    status: 'approved',
    poolScope: 'official',
    type: 'mcq',
    prompt: 'Exam Q',
    options: ['A', 'B'],
    correctAnswer: 'A',
    marks: 5,
  });
  store.assessments.push(
    {
      id: 'asmt_past',
      universityId: 'uni_a',
      courseId: 'crs_1',
      status: 'published',
      dueDate: '2020-01-01',
      timeLimitMinutes: 10,
      resultsReleased: false,
      questionIds: ['q_exam'],
    },
    {
      id: 'asmt_timed',
      universityId: 'uni_a',
      courseId: 'crs_1',
      status: 'published',
      dueDate: '2099-12-31',
      timeLimitMinutes: 1,
      resultsReleased: false,
      questionIds: ['q_exam'],
    }
  );
  store.attempts.push({
    id: 'att_prior',
    universityId: 'uni_a',
    courseId: 'crs_1',
    assessmentId: 'asmt_past',
    mode: 'official',
    studentUid: 'usr_stu_a',
    studentEmail: 'student@ptut.test',
    submissionStatus: 'terminated',
    scorePercent: 0,
  });
  store.reassessmentAuthorizations.push({
    id: 'reauth_past',
    universityId: 'uni_a',
    assessmentId: 'asmt_past',
    studentUid: 'usr_stu_a',
    consumed: false,
  });

  // 1. One grant allows exactly ONE retake even past dueDate, and auto-consumes the grant server-side
  mergeWorkspaceSync(
    store,
    {
      collections: {
        attempts: [
          {
            id: 'att_retake_1',
            universityId: 'uni_a',
            courseId: 'crs_1',
            assessmentId: 'asmt_past',
            mode: 'official',
            studentUid: 'usr_stu_a',
            studentEmail: 'student@ptut.test',
            submissionStatus: 'submitted',
            answers: { q_exam: 'A' },
          },
          {
            id: 'att_retake_2',
            universityId: 'uni_a',
            courseId: 'crs_1',
            assessmentId: 'asmt_past',
            mode: 'official',
            studentUid: 'usr_stu_a',
            studentEmail: 'student@ptut.test',
            submissionStatus: 'submitted',
            answers: { q_exam: 'A' },
          },
        ],
      },
    },
    UNI_A_STUDENT
  );
  assert.equal(store.reassessmentAuthorizations[0].consumed, true);
  assert.equal(store.attempts.filter((a) => a.assessmentId === 'asmt_past').length, 2); // att_prior + att_retake_1 only
  assert.equal(store.attempts.find((a) => a.id === 'att_retake_1')?.scorePercent, 100);

  // 2. Practice attempt using an official exam question is blocked (cannot brute-force options)
  const practiceGuess = mergeWorkspaceSync(
    store,
    {
      collections: {
        attempts: [
          {
            id: 'att_guess',
            universityId: 'uni_a',
            courseId: 'crs_1',
            mode: 'practice',
            studentUid: 'usr_stu_a',
            studentEmail: 'student@ptut.test',
            questionIds: ['q_exam'],
            answers: { q_exam: 'A' },
            submissionStatus: 'graded',
          },
        ],
      },
    },
    UNI_A_STUDENT
  );
  assert.equal(practiceGuess.appliedCount, 0);

  // 3. In-progress attempt started 1 hour ago on a 1-minute exam expires with 0% on submission
  store.attempts.push({
    id: 'att_timed_1',
    universityId: 'uni_a',
    courseId: 'crs_1',
    assessmentId: 'asmt_timed',
    mode: 'official',
    studentUid: 'usr_stu_a',
    studentEmail: 'student@ptut.test',
    submissionStatus: 'in_progress',
    startedAtMs: Date.now() - 60 * 60 * 1000,
    questionIds: ['q_exam'],
    scorePercent: 0,
  });
  mergeWorkspaceSync(
    store,
    {
      collections: {
        attempts: [
          {
            id: 'att_timed_1',
            universityId: 'uni_a',
            courseId: 'crs_1',
            assessmentId: 'asmt_timed',
            mode: 'official',
            studentUid: 'usr_stu_a',
            studentEmail: 'student@ptut.test',
            startedAtMs: Date.now(), // spoofed fresh timestamp ignored
            submissionStatus: 'submitted',
            answers: { q_exam: 'A' },
          },
        ],
      },
    },
    UNI_A_STUDENT
  );
  const timedAtt = store.attempts.find((a) => a.id === 'att_timed_1');
  assert.equal(timedAtt?.submissionStatus, 'expired');
  assert.equal(timedAtt?.scorePercent, 0);
  assert.equal(timedAtt?.passed, false);
});

test('enforces 3-warning proctoring termination on manual submit and verifies AI practice scores via signed token', () => {
  const store = createEmptyWorkspaceData();
  store.users.push({
    uid: 'usr_stu_a',
    email: 'student@ptut.test',
    displayName: 'Ali',
    role: 'student',
    universityId: 'uni_a',
    assignedCourseIds: ['crs_1'],
    status: 'active',
    activationStatus: 'active',
  });
  store.questions.push({
    id: 'q_exam',
    universityId: 'uni_a',
    courseId: 'crs_1',
    status: 'approved',
    poolScope: 'official',
    type: 'mcq',
    prompt: 'Exam Q',
    options: ['A', 'B'],
    correctAnswer: 'A',
    marks: 5,
  });
  store.assessments.push({
    id: 'asmt_proc',
    universityId: 'uni_a',
    courseId: 'crs_1',
    status: 'published',
    dueDate: '2099-12-31',
    timeLimitMinutes: 30,
    questionIds: ['q_exam'],
  });
  store.attempts.push({
    id: 'att_proc_1',
    universityId: 'uni_a',
    courseId: 'crs_1',
    assessmentId: 'asmt_proc',
    mode: 'official',
    studentUid: 'usr_stu_a',
    studentEmail: 'student@ptut.test',
    submissionStatus: 'in_progress',
    startedAtMs: Date.now(),
    questionIds: ['q_exam'],
    scorePercent: 0,
  });
  store.proctoringEvents.push(
    { id: 'pe_1', attemptId: 'att_proc_1', universityId: 'uni_a', studentUid: 'usr_stu_a', policyAction: 'warning_1' },
    { id: 'pe_2', attemptId: 'att_proc_1', universityId: 'uni_a', studentUid: 'usr_stu_a', policyAction: 'warning_2' },
    { id: 'pe_3', attemptId: 'att_proc_1', universityId: 'uni_a', studentUid: 'usr_stu_a', policyAction: 'warning_3_auto_submit' }
  );

  // 1. Student tries to bypass 3-strike termination with terminatedByProctoring: false
  mergeWorkspaceSync(
    store,
    {
      collections: {
        attempts: [
          {
            id: 'att_proc_1',
            universityId: 'uni_a',
            courseId: 'crs_1',
            assessmentId: 'asmt_proc',
            mode: 'official',
            studentUid: 'usr_stu_a',
            studentEmail: 'student@ptut.test',
            submissionStatus: 'submitted',
            terminatedByProctoring: false,
            answers: { q_exam: 'A' },
          },
        ],
      },
    },
    UNI_A_STUDENT
  );
  const procAtt = store.attempts.find((a) => a.id === 'att_proc_1');
  assert.equal(procAtt?.submissionStatus, 'terminated');
  assert.equal(procAtt?.terminatedByProctoring, true);
  assert.equal(procAtt?.scorePercent, 0);
  assert.equal(procAtt?.passed, false);

  // 2. Unverified ephemeral practice attempt cannot forge 100% score
  mergeWorkspaceSync(
    store,
    {
      collections: {
        attempts: [
          {
            id: 'att_prac_forged',
            universityId: 'uni_a',
            courseId: 'crs_1',
            mode: 'practice',
            studentUid: 'usr_stu_a',
            studentEmail: 'student@ptut.test',
            questionIds: ['ai_prac_fake_0'],
            answers: { ai_prac_fake_0: 'A' },
            scorePercent: 100,
            passed: true,
          },
        ],
      },
    },
    UNI_A_STUDENT
  );
  const forgedPrac = store.attempts.find((a) => a.id === 'att_prac_forged');
  assert.equal(forgedPrac?.scorePercent, 0);
  assert.equal(forgedPrac?.passed, false);

  // 3. Signed AI practice token grades answers server-side and strips token before storage
  const validToken = signPracticeQuizToken({
    uid: 'usr_stu_a',
    universityId: 'uni_a',
    questions: [
      { id: 'ai_prac_1_0', type: 'mcq', prompt: 'AI Q?', options: ['X', 'Y'], correctAnswer: 'X', marks: 5 },
    ],
  });
  mergeWorkspaceSync(
    store,
    {
      collections: {
        attempts: [
          {
            id: 'att_prac_valid',
            universityId: 'uni_a',
            courseId: 'crs_1',
            mode: 'practice',
            studentUid: 'usr_stu_a',
            studentEmail: 'student@ptut.test',
            practiceToken: validToken,
            answers: { ai_prac_1_0: 'X' },
            scorePercent: 0, // ignored in favor of real server grade
            passed: false,
          },
        ],
      },
    },
    UNI_A_STUDENT
  );
  const validPrac = store.attempts.find((a) => a.id === 'att_prac_valid');
  assert.equal(validPrac?.scorePercent, 100);
  assert.equal(validPrac?.passed, true);
  assert.equal((validPrac as Record<string, unknown>)?.practiceToken, undefined);
});




