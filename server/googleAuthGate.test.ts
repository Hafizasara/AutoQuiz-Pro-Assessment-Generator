import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateGoogleSignInAccess } from './googleAuthGate.ts';

const SUPER_ADMIN = 'autoquizproaigenerator2026@gmail.com';

test('allows super admin via Google Sign-In', () => {
  const decision = evaluateGoogleSignInAccess({
    verifiedEmail: SUPER_ADMIN,
    verifiedUid: 'fb_sa',
    verifiedDisplayName: 'Owner',
    superAdminEmail: SUPER_ADMIN,
  });
  assert.equal(decision.allowed, true);
  if (decision.allowed) {
    assert.equal(decision.user.role, 'super_admin');
    assert.equal(decision.user.universityId, 'platform');
  }
});

test('blocks pending university admin until invitation code is redeemed', () => {
  const decision = evaluateGoogleSignInAccess({
    verifiedEmail: 'sararajpootbhatti@gmail.com',
    verifiedUid: 'fb_sara',
    superAdminEmail: SUPER_ADMIN,
    account: {
      uid: 'u_sara',
      email: 'sararajpootbhatti@gmail.com',
      displayName: 'Hafiza Sara',
      role: 'university_admin',
      universityId: 'uni_ptut',
      status: 'active',
      activationStatus: 'pending',
    },
  });
  assert.equal(decision.allowed, false);
  if (!decision.allowed) {
    assert.equal(decision.code, 'activation_required');
    assert.equal(decision.role, 'university_admin');
    assert.match(decision.message, /Invitation Code/i);
  }
});

test('allows activated university admin via Google Sign-In', () => {
  const decision = evaluateGoogleSignInAccess({
    verifiedEmail: 'sararajpootbhatti@gmail.com',
    verifiedUid: 'fb_sara',
    superAdminEmail: SUPER_ADMIN,
    account: {
      uid: 'u_sara',
      email: 'sararajpootbhatti@gmail.com',
      displayName: 'Hafiza Sara',
      role: 'university_admin',
      universityId: 'uni_ptut',
      status: 'active',
      activationStatus: 'active',
    },
  });
  assert.equal(decision.allowed, true);
  if (decision.allowed) {
    assert.equal(decision.user.role, 'university_admin');
    assert.equal(decision.user.universityId, 'uni_ptut');
  }
});

test('blocks suspended, revoked, pending invite-only, and unregistered Google emails', () => {
  const suspended = evaluateGoogleSignInAccess({
    verifiedEmail: 'admin@ptut.edu.pk',
    verifiedUid: 'fb_1',
    superAdminEmail: SUPER_ADMIN,
    account: {
      uid: 'u_1',
      email: 'admin@ptut.edu.pk',
      displayName: 'Admin',
      role: 'university_admin',
      universityId: 'uni_ptut',
      status: 'suspended',
      activationStatus: 'active',
    },
  });
  assert.equal(suspended.allowed, false);
  if (!suspended.allowed) assert.equal(suspended.code, 'account_suspended');

  const pendingStudentInvite = evaluateGoogleSignInAccess({
    verifiedEmail: 'student@ptut.edu.pk',
    verifiedUid: 'fb_2',
    superAdminEmail: SUPER_ADMIN,
    pendingInvites: [{ email: 'student@ptut.edu.pk', role: 'student', revoked: false, used: false }],
  });
  assert.equal(pendingStudentInvite.allowed, false);
  if (!pendingStudentInvite.allowed) {
    assert.equal(pendingStudentInvite.code, 'activation_required');
    assert.match(pendingStudentInvite.message, /Student Token/i);
  }

  const revokedOnly = evaluateGoogleSignInAccess({
    verifiedEmail: 'old@ptut.edu.pk',
    verifiedUid: 'fb_3',
    superAdminEmail: SUPER_ADMIN,
    pendingInvites: [{ email: 'old@ptut.edu.pk', role: 'teacher', revoked: true, used: false }],
  });
  assert.equal(revokedOnly.allowed, false);
  if (!revokedOnly.allowed) assert.equal(revokedOnly.code, 'invitation_revoked');

  const unknown = evaluateGoogleSignInAccess({
    verifiedEmail: 'stranger@gmail.com',
    verifiedUid: 'fb_4',
    superAdminEmail: SUPER_ADMIN,
  });
  assert.equal(unknown.allowed, false);
  if (!unknown.allowed) assert.equal(unknown.code, 'unregistered_email');
});
