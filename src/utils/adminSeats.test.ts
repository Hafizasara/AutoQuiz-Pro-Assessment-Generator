import test from 'node:test';
import assert from 'node:assert/strict';
import type { UserProfile } from '../types';
import {
  countActiveUniversityAdmins,
  evaluateAdminStatusToggle,
  getRemainingAdminSeats,
  MAX_UNIVERSITY_ADMINS,
} from './adminSeats';

function makeAdmin(idx: number, overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    uid: `adm_${idx}`,
    email: `admin${idx}@ptut.edu.pk`,
    displayName: `Admin ${idx}`,
    role: 'university_admin',
    universityId: 'uni_ptut',
    isInitialUniversityAdmin: idx === 1,
    status: 'active',
    createdAt: '2026-12-19',
    ...overrides,
  };
}

test('deactivating one of 5 admins frees a seat (4/5 used, 1 left)', () => {
  const admins = [makeAdmin(1), makeAdmin(2), makeAdmin(3), makeAdmin(4), makeAdmin(5)];
  assert.equal(countActiveUniversityAdmins(admins, 'uni_ptut'), MAX_UNIVERSITY_ADMINS);
  assert.equal(getRemainingAdminSeats(admins, 'uni_ptut'), 0);

  const afterDeactivate = admins.map((a) => (a.uid === 'adm_5' ? { ...a, status: 'suspended' as const } : a));
  assert.equal(countActiveUniversityAdmins(afterDeactivate, 'uni_ptut'), 4);
  assert.equal(getRemainingAdminSeats(afterDeactivate, 'uni_ptut'), 1);
});

test('super admin can deactivate and reactivate within seat limit, but cannot exceed 5 active', () => {
  const fiveActive = [makeAdmin(1), makeAdmin(2), makeAdmin(3), makeAdmin(4), makeAdmin(5)];
  const suspendedSixth = makeAdmin(6, { status: 'suspended' });
  const users = [...fiveActive, suspendedSixth];

  const blockReactivate = evaluateAdminStatusToggle({
    actorRole: 'super_admin',
    actorEmail: 'super@platform.edu',
    target: suspendedSixth,
    users,
  });
  assert.equal(blockReactivate.allowed, false);
  assert.match(blockReactivate.reason || '', /5\/5 active/);

  const allowDeactivate = evaluateAdminStatusToggle({
    actorRole: 'super_admin',
    actorEmail: 'super@platform.edu',
    target: fiveActive[4],
    users,
  });
  assert.equal(allowDeactivate.allowed, true);
  assert.equal(allowDeactivate.nextStatus, 'suspended');

  const updatedUsers = users.map((u) => (u.uid === 'adm_5' ? { ...u, status: 'suspended' as const } : u));
  const allowReactivate = evaluateAdminStatusToggle({
    actorRole: 'super_admin',
    actorEmail: 'super@platform.edu',
    target: suspendedSixth,
    users: updatedUsers,
  });
  assert.equal(allowReactivate.allowed, true);
  assert.equal(allowReactivate.nextStatus, 'active');
});

test('initial university admin can deactivate delegated admins in own tenant only, not self or delegated-only', () => {
  const initial = makeAdmin(1);
  const delegated = makeAdmin(2);
  const otherUniAdmin = makeAdmin(3, { universityId: 'uni_other' });
  const users = [initial, delegated, otherUniAdmin];

  assert.equal(
    evaluateAdminStatusToggle({
      actorRole: 'university_admin',
      actorEmail: initial.email,
      actorUniversityId: 'uni_ptut',
      actorIsInitial: true,
      target: delegated,
      users,
    }).allowed,
    true
  );

  assert.equal(
    evaluateAdminStatusToggle({
      actorRole: 'university_admin',
      actorEmail: initial.email,
      actorUniversityId: 'uni_ptut',
      actorIsInitial: true,
      target: initial,
      users,
    }).allowed,
    false
  );

  assert.equal(
    evaluateAdminStatusToggle({
      actorRole: 'university_admin',
      actorEmail: initial.email,
      actorUniversityId: 'uni_ptut',
      actorIsInitial: true,
      target: otherUniAdmin,
      users,
    }).allowed,
    false
  );

  assert.equal(
    evaluateAdminStatusToggle({
      actorRole: 'university_admin',
      actorEmail: delegated.email,
      actorUniversityId: 'uni_ptut',
      actorIsInitial: false,
      target: makeAdmin(4),
      users,
    }).allowed,
    false
  );
});
