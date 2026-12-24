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



