import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  hydrateActivatedAccountsFromWorkspace,
  readSecureJsonWithFallback,
  recoverActivatedAccountFromStores,
  saveSecureJsonFile,
  upsertWorkspaceUserActivation,
  type HydratedAuthAccount,
} from './authHydration';
import { evaluateGoogleSignInAccess } from './googleAuthGate';

const SUPER_ADMIN = 'autoquizproaigenerator2026@gmail.com';

test('hydrates activated university_admin, teacher, and student records from workspace after container restart', () => {
  const accounts = new Map<string, HydratedAuthAccount>();
  const workspaceUsers = [
    {
      uid: 'usr_teacher_mxvanc1c',
      email: 'gracefuljasmine11@gmail.com',
      displayName: 'D. Sara',
      role: 'teacher',
      universityId: 'uni_ptut_5ltd',
      status: 'active',
      activationStatus: 'active',
    },
    {
      uid: 'usr_st_mxv9mrsi',
      email: '24-st-043@students.ptut.edu.pk',
      displayName: 'Sara',
      role: 'student',
      universityId: 'uni_ptut_5ltd',
      status: 'active',
      activationStatus: 'active',
    },
    {
      uid: 'usr_ua_mxv7pnsm',
      email: 'sararajpootbhatti@gmail.com',
      displayName: 'Hafiza Sara',
      role: 'university_admin',
      universityId: 'uni_ptut_5ltd',
      isInitialUniversityAdmin: true,
      status: 'active',
      activationStatus: 'active',
    },
    {
      uid: 'usr_ua_mxut5ltd',
      email: 'hafizasararajpoot@gmail.com',
      displayName: 'Hafiza Sara',
      role: 'university_admin',
      universityId: 'uni_ptut_5ltd',
      status: 'suspended',
      activationStatus: 'active',
    },
    {
      uid: 'usr_teacher_pending',
      email: 'pendingteacher@ptut.edu.pk',
      displayName: 'Pending Teacher',
      role: 'teacher',
      universityId: 'uni_ptut_5ltd',
      status: 'active',
      activationStatus: 'pending',
    },
  ];

  const result = hydrateActivatedAccountsFromWorkspace({
    workspaceUsers,
    accounts,
    superAdminEmail: SUPER_ADMIN,
  });

  assert.deepEqual(result.hydratedEmails, [
    'gracefuljasmine11@gmail.com',
    '24-st-043@students.ptut.edu.pk',
    'sararajpootbhatti@gmail.com',
    'hafizasararajpoot@gmail.com',
  ]);
  assert.equal(accounts.has('pendingteacher@ptut.edu.pk'), false);

  const teacherDecision = evaluateGoogleSignInAccess({
    verifiedEmail: 'gracefuljasmine11@gmail.com',
    verifiedUid: 'fb_teacher',
    superAdminEmail: SUPER_ADMIN,
    account: accounts.get('gracefuljasmine11@gmail.com'),
  });
  assert.equal(teacherDecision.allowed, true);
  if (teacherDecision.allowed) {
    assert.equal(teacherDecision.user.role, 'teacher');
    assert.equal(teacherDecision.user.universityId, 'uni_ptut_5ltd');
  }

  const studentDecision = evaluateGoogleSignInAccess({
    verifiedEmail: '24-st-043@students.ptut.edu.pk',
    verifiedUid: 'fb_student',
    superAdminEmail: SUPER_ADMIN,
    account: accounts.get('24-st-043@students.ptut.edu.pk'),
  });
  assert.equal(studentDecision.allowed, true);
  if (studentDecision.allowed) {
    assert.equal(studentDecision.user.role, 'student');
    assert.equal(studentDecision.user.universityId, 'uni_ptut_5ltd');
  }

  const adminDecision = evaluateGoogleSignInAccess({
    verifiedEmail: 'sararajpootbhatti@gmail.com',
    verifiedUid: 'fb_admin',
    superAdminEmail: SUPER_ADMIN,
    account: accounts.get('sararajpootbhatti@gmail.com'),
  });
  assert.equal(adminDecision.allowed, true);
  if (adminDecision.allowed) {
    assert.equal(adminDecision.user.role, 'university_admin');
    assert.equal(adminDecision.user.universityId, 'uni_ptut_5ltd');
  }

  const suspendedDecision = evaluateGoogleSignInAccess({
    verifiedEmail: 'hafizasararajpoot@gmail.com',
    verifiedUid: 'fb_susp',
    superAdminEmail: SUPER_ADMIN,
    account: accounts.get('hafizasararajpoot@gmail.com'),
  });
  assert.equal(suspendedDecision.allowed, false);
  if (!suspendedDecision.allowed) {
    assert.equal(suspendedDecision.code, 'account_suspended');
  }
});

test('never overwrites existing passwordHash and never elevates super_admin from workspace', () => {
  const accounts = new Map<string, HydratedAuthAccount>([
    [
      'teacher@ptut.edu.pk',
      {
        uid: 'usr_t1',
        email: 'teacher@ptut.edu.pk',
        displayName: 'Teacher One',
        role: 'teacher',
        universityId: 'uni_ptut_5ltd',
        passwordHash: 'salt:hashed',
        status: 'active',
        activationStatus: 'active',
      },
    ],
  ]);

  const res = hydrateActivatedAccountsFromWorkspace({
    workspaceUsers: [
      {
        uid: 'usr_t1',
        email: 'teacher@ptut.edu.pk',
        displayName: 'Teacher One',
        role: 'teacher',
        universityId: 'uni_ptut_5ltd',
        status: 'active',
        activationStatus: 'active',
      },
      {
        uid: 'usr_spoof',
        email: 'spoof@ptut.edu.pk',
        displayName: 'Spoof',
        role: 'super_admin',
        universityId: 'platform',
        status: 'active',
        activationStatus: 'active',
      },
    ],
    accounts,
    superAdminEmail: SUPER_ADMIN,
  });

  assert.equal(res.hydratedEmails.length, 0);
  assert.equal(accounts.get('teacher@ptut.edu.pk')?.passwordHash, 'salt:hashed');
  assert.equal(accounts.has('spoof@ptut.edu.pk'), false);
});

test('upsertWorkspaceUserActivation updates existing pending user or inserts new activated user', () => {
  const workspaceUsers: Record<string, unknown>[] = [
    {
      uid: 'usr_old',
      email: 'faculty@ptut.edu.pk',
      displayName: 'Faculty',
      role: 'teacher',
      universityId: 'uni_ptut_5ltd',
      status: 'active',
      activationStatus: 'pending',
      assignedCourseIds: ['crs_1'],
    },
  ];

  const updateRes = upsertWorkspaceUserActivation({
    workspaceUsers,
    account: {
      uid: 'usr_teacher_new',
      email: 'faculty@ptut.edu.pk',
      displayName: 'Dr. Faculty',
      role: 'teacher',
      universityId: 'uni_ptut_5ltd',
      passwordHash: 'salt:hash',
      status: 'active',
      activationStatus: 'active',
    },
  });
  assert.equal(updateRes.changed, true);
  assert.equal(workspaceUsers.length, 1);
  assert.equal(workspaceUsers[0].activationStatus, 'active');
  assert.equal(workspaceUsers[0].uid, 'usr_teacher_new');
  assert.deepEqual(workspaceUsers[0].assignedCourseIds, ['crs_1']);

  const insertRes = upsertWorkspaceUserActivation({
    workspaceUsers,
    account: {
      uid: 'usr_st_2',
      email: 'student2@ptut.edu.pk',
      displayName: 'Student Two',
      role: 'student',
      universityId: 'uni_ptut_5ltd',
      passwordHash: 'salt:hash',
      status: 'active',
      activationStatus: 'active',
    },
  });
  assert.equal(insertRes.changed, true);
  assert.equal(workspaceUsers.length, 2);
  assert.equal(workspaceUsers[0].email, 'student2@ptut.edu.pk');
});

test('saveSecureJsonFile and readSecureJsonWithFallback prefer primary path and migrate from fallback', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aq-persist-test-'));
  try {
    const primaryPath = path.join(tmpDir, 'nested', 'auth-hashes.json');
    const fallbackPath = path.join(tmpDir, 'fallback.json');

    saveSecureJsonFile(fallbackPath, { accounts: [{ email: 'a@b.com' }] });
    const firstRead = readSecureJsonWithFallback(primaryPath, fallbackPath);
    assert.equal(firstRead.source, 'fallback');
    assert.deepEqual(firstRead.raw, { accounts: [{ email: 'a@b.com' }] });

    saveSecureJsonFile(primaryPath, { accounts: [{ email: 'primary@b.com' }] });
    const secondRead = readSecureJsonWithFallback(primaryPath, fallbackPath);
    assert.equal(secondRead.source, 'primary');
    assert.deepEqual(secondRead.raw, { accounts: [{ email: 'primary@b.com' }] });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('recoverActivatedAccountFromStores never auto-activates pending, unredeemed, or revoked accounts', () => {
  const pendingAcct: HydratedAuthAccount = {
    uid: 'usr_pend',
    email: 'pending@ptut.edu.pk',
    displayName: 'Pending Admin',
    role: 'university_admin',
    universityId: 'uni_a',
    passwordHash: '',
    status: 'active',
    activationStatus: 'pending',
  };
  const accounts = new Map<string, HydratedAuthAccount>([['pending@ptut.edu.pk', pendingAcct]]);

  // Pending account in authAccountStore must stay pending
  const existingPending = recoverActivatedAccountFromStores({
    email: 'pending@ptut.edu.pk',
    superAdminEmail: SUPER_ADMIN,
    accounts,
    workspaceUsers: [],
  });
  assert.equal(existingPending.recovered, false);
  assert.equal(existingPending.account?.activationStatus, 'pending');

  // Unredeemed student/admin activations and pending invites must NOT activate
  const unredeemedRes = recoverActivatedAccountFromStores({
    email: 'unredeemed@ptut.edu.pk',
    superAdminEmail: SUPER_ADMIN,
    accounts,
    workspaceUsers: [
      {
        uid: 'usr_u1',
        email: 'unredeemed@ptut.edu.pk',
        role: 'student',
        universityId: 'uni_a',
        status: 'active',
        activationStatus: 'pending',
      },
    ],
    studentActivation: {
      uid: 'usr_u1',
      email: 'unredeemed@ptut.edu.pk',
      universityId: 'uni_a',
      revoked: false,
    },
    invitations: [
      {
        email: 'unredeemed@ptut.edu.pk',
        role: 'teacher',
        universityId: 'uni_a',
        revoked: false,
      },
    ],
  });
  assert.equal(unredeemedRes.account, null);
  assert.equal(accounts.has('unredeemed@ptut.edu.pk'), false);

  // Revoked even if previously used must NOT activate
  const revokedRes = recoverActivatedAccountFromStores({
    email: 'revoked@ptut.edu.pk',
    superAdminEmail: SUPER_ADMIN,
    accounts,
    workspaceUsers: [],
    invitations: [
      {
        email: 'revoked@ptut.edu.pk',
        role: 'teacher',
        universityId: 'uni_a',
        usedAtMs: Date.now() - 1000,
        revoked: true,
      },
    ],
  });
  assert.equal(revokedRes.account, null);

  // Already-redeemed, non-revoked invitation recovers cleanly
  const redeemedRes = recoverActivatedAccountFromStores({
    email: 'redeemed@ptut.edu.pk',
    superAdminEmail: SUPER_ADMIN,
    accounts,
    workspaceUsers: [],
    invitations: [
      {
        email: 'redeemed@ptut.edu.pk',
        displayName: 'Dr. Redeemed',
        role: 'teacher',
        universityId: 'uni_a',
        usedAtMs: Date.now() - 1000,
        revoked: false,
      },
    ],
  });
  assert.equal(redeemedRes.recovered, true);
  assert.equal(redeemedRes.account?.activationStatus, 'active');
  assert.equal(redeemedRes.account?.role, 'teacher');
});

test('migrates email edits in-place by uid, deletes old email key, and preserves passwordHash', () => {
  const accounts = new Map<string, HydratedAuthAccount>();
  accounts.set('old.teacher@ptut.edu.pk', {
    uid: 'usr_teacher_mig',
    email: 'old.teacher@ptut.edu.pk',
    displayName: 'Old Teacher',
    role: 'teacher',
    universityId: 'uni_a',
    passwordHash: 'scrypt:salt:hash123',
    status: 'active',
    activationStatus: 'active',
  });

  const res = hydrateActivatedAccountsFromWorkspace({
    workspaceUsers: [
      {
        uid: 'usr_teacher_mig',
        email: 'new.teacher@ptut.edu.pk',
        displayName: 'Dr. Updated',
        role: 'teacher',
        universityId: 'uni_a',
        status: 'active',
        activationStatus: 'active',
      },
    ],
    accounts,
    superAdminEmail: SUPER_ADMIN,
  });

  assert.equal(accounts.has('old.teacher@ptut.edu.pk'), false);
  const migrated = accounts.get('new.teacher@ptut.edu.pk');
  assert.ok(migrated);
  assert.equal(migrated.uid, 'usr_teacher_mig');
  assert.equal(migrated.displayName, 'Dr. Updated');
  assert.equal(migrated.passwordHash, 'scrypt:salt:hash123');
  assert.deepEqual(res.migratedEmails, [
    {
      oldEmail: 'old.teacher@ptut.edu.pk',
      newEmail: 'new.teacher@ptut.edu.pk',
      uid: 'usr_teacher_mig',
    },
  ]);
});


