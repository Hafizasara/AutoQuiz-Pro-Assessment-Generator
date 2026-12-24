import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkEmailRoleConflict,
  reconcilePrimaryAccountRoles,
  type RoleCheckAccount,
  type RoleCheckAdminActivation,
  type RoleCheckInvitation,
  type RoleCheckStudentActivation,
} from './roleUniqueness';

test('blocks inviting an existing university_admin email as faculty/teacher', () => {
  const res = checkEmailRoleConflict({
    email: 'SaraRajpootBhatti@gmail.com',
    targetRole: 'teacher',
    superAdminEmail: 'super@autoquiz.pro',
    existingAccount: {
      uid: 'usr_ua_1',
      email: 'sararajpootbhatti@gmail.com',
      displayName: 'Hafiza Sara',
      role: 'university_admin',
      universityId: 'uni_ptut',
      passwordHash: 'hash',
      status: 'active',
      activationStatus: 'active',
    },
  });
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.status, 409);
    assert.equal(res.existingRole, 'university_admin');
    assert.match(res.error, /University Admin/i);
    assert.match(res.error, /second role/i);
  }
});

test('blocks enrolling a pending teacher invitation email as student', () => {
  const res = checkEmailRoleConflict({
    email: 'faculty.candidate@ptut.edu.pk',
    targetRole: 'student',
    superAdminEmail: 'super@autoquiz.pro',
    invitations: [
      {
        id: 'inv_1',
        universityId: 'uni_ptut',
        email: 'faculty.candidate@ptut.edu.pk',
        displayName: 'Dr. Ali',
        role: 'teacher',
        usedAtMs: null,
        revoked: false,
      },
    ],
  });
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.existingRole, 'teacher');
  }
});

test('blocks creating a university admin for an email already registered as student even when suspended', () => {
  const res = checkEmailRoleConflict({
    email: 'student1@ptut.edu.pk',
    targetRole: 'university_admin',
    superAdminEmail: 'super@autoquiz.pro',
    existingAccount: {
      uid: 'usr_st_1',
      email: 'student1@ptut.edu.pk',
      displayName: 'Student One',
      role: 'student',
      universityId: 'uni_ptut',
      passwordHash: 'hash',
      status: 'suspended',
      activationStatus: 'active',
    },
  });
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.existingRole, 'student');
  }
});

test('allows re-issuing student activation only when existing record is already student and allowSameRoleReissue is true', () => {
  const res = checkEmailRoleConflict({
    email: 'student1@ptut.edu.pk',
    targetRole: 'student',
    superAdminEmail: 'super@autoquiz.pro',
    existingAccount: {
      uid: 'usr_st_1',
      email: 'student1@ptut.edu.pk',
      displayName: 'Student One',
      role: 'student',
      universityId: 'uni_ptut',
      passwordHash: '',
      status: 'active',
      activationStatus: 'pending',
    },
    allowSameRoleReissue: true,
  });
  assert.equal(res.ok, true);
});

test('blocks same-role duplicate invitation when allowSameRoleReissue is false', () => {
  const res = checkEmailRoleConflict({
    email: 'teacher1@ptut.edu.pk',
    targetRole: 'teacher',
    superAdminEmail: 'super@autoquiz.pro',
    invitations: [
      {
        id: 'inv_1',
        universityId: 'uni_ptut',
        email: 'teacher1@ptut.edu.pk',
        displayName: 'Dr. Teacher',
        role: 'teacher',
        usedAtMs: null,
        revoked: false,
      },
    ],
  });
  assert.equal(res.ok, false);
});

test('reconcilePrimaryAccountRoles restores university_admin overwritten by accidental teacher invite and revokes conflicting teacher invite', () => {
  const accounts = new Map<string, RoleCheckAccount>([
    [
      'sararajpootbhatti@gmail.com',
      {
        uid: 'usr_teacher_wrong',
        email: 'sararajpootbhatti@gmail.com',
        displayName: 'Hafiza Sara',
        role: 'teacher',
        universityId: 'uni_ptut',
        passwordHash: 'scrypt_hash',
        status: 'active',
        activationStatus: 'active',
      },
    ],
  ]);
  const adminActivations = new Map<string, RoleCheckAdminActivation>([
    [
      'sararajpootbhatti@gmail.com',
      {
        uid: 'usr_ua_orig',
        universityId: 'uni_ptut',
        email: 'sararajpootbhatti@gmail.com',
        displayName: 'Hafiza Sara',
        usedAtMs: 1797734417759,
        revoked: false,
      },
    ],
  ]);
  const studentActivations = new Map<string, RoleCheckStudentActivation>();
  const invitations = new Map<string, RoleCheckInvitation>([
    [
      'inv_teacher_accidental',
      {
        id: 'inv_teacher_accidental',
        universityId: 'uni_ptut',
        email: 'sararajpootbhatti@gmail.com',
        displayName: 'Dr. Sara',
        role: 'teacher',
        usedAtMs: 1797736297826,
        revoked: false,
      },
    ],
  ]);
  const workspaceUsers = [
    {
      uid: 'usr_ua_orig',
      email: 'sararajpootbhatti@gmail.com',
      role: 'university_admin',
      universityId: 'uni_ptut',
      isInitialUniversityAdmin: true,
    },
  ];
  const workspaceTeacherInvitations = [
    {
      id: 'inv_teacher_accidental',
      email: 'sararajpootbhatti@gmail.com',
      status: 'pending',
    },
  ];

  const report = reconcilePrimaryAccountRoles({
    accounts,
    adminActivations,
    studentActivations,
    invitations,
    workspaceUsers,
    workspaceTeacherInvitations,
    superAdminEmail: 'super@autoquiz.pro',
  });

  assert.deepEqual(report.repairedEmails, ['sararajpootbhatti@gmail.com']);
  const restored = accounts.get('sararajpootbhatti@gmail.com')!;
  assert.equal(restored.role, 'university_admin');
  assert.equal(restored.uid, 'usr_ua_orig');
  assert.equal(restored.passwordHash, 'scrypt_hash');
  assert.equal(restored.isInitialUniversityAdmin, true);
  assert.equal(invitations.get('inv_teacher_accidental')!.revoked, true);
  assert.equal(workspaceTeacherInvitations[0].status, 'revoked');
});
