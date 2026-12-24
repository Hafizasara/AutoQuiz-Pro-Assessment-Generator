import test from 'node:test';
import assert from 'node:assert/strict';
import { checkEmailAvailableForRole } from './emailRoleGuard';

test('blocks inviting an email already registered as university_admin for teacher role', () => {
  const res = checkEmailAvailableForRole({
    email: 'SaraRajpootBhatti@gmail.com',
    targetRole: 'teacher',
    users: [
      {
        email: 'sararajpootbhatti@gmail.com',
        role: 'university_admin',
        displayName: 'Hafiza Sara',
      },
    ],
  });
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.existingRole, 'university_admin');
    assert.match(res.message, /University Admin/);
    assert.match(res.message, /second role/);
  }
});

test('blocks enrolling a student with an email that already has a pending faculty invitation', () => {
  const res = checkEmailAvailableForRole({
    email: 'dr.ali@ptut.edu.pk',
    targetRole: 'student',
    users: [],
    teacherInvitations: [
      { email: 'dr.ali@ptut.edu.pk', status: 'pending', teacherName: 'Dr. Ali' },
    ],
  });
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.existingRole, 'teacher');
  }
});

test('allows creating a new role after an unused teacher invitation was revoked', () => {
  const res = checkEmailAvailableForRole({
    email: 'dr.ali@ptut.edu.pk',
    targetRole: 'student',
    users: [],
    teacherInvitations: [
      { email: 'dr.ali@ptut.edu.pk', status: 'revoked', teacherName: 'Dr. Ali' },
    ],
  });
  assert.equal(res.ok, true);
});
