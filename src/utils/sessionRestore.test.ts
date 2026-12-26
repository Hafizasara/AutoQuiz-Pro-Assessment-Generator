import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateUrlAccessForLocation,
  isPortalPathname,
  resolveRestoredPortalTab,
} from './sessionRestore';

test('evaluateUrlAccessForLocation blocks spoofing query params on launch and allows benign launch params', () => {
  const spoofedRole = evaluateUrlAccessForLocation(null, {
    pathname: '/',
    search: '?role=super_admin',
    hash: '',
  });
  assert.equal(spoofedRole.allowed, false);

  const spoofedUid = evaluateUrlAccessForLocation('student', {
    pathname: '/',
    search: '?userId=usr_admin_1',
    hash: '',
  });
  assert.equal(spoofedUid.allowed, false);

  const benignLaunch = evaluateUrlAccessForLocation(null, {
    pathname: '/',
    search: '?authuser=0&hl=en',
    hash: '',
  });
  assert.deepEqual(benignLaunch, { allowed: true, mode: 'landing', publicRoute: 'home' });

  const stripeReturn = evaluateUrlAccessForLocation(null, {
    pathname: '/',
    search: '?stripe_session_id=cs_test_123&uniId=uni_1&planId=plan_all_inclusive',
    hash: '',
  });
  assert.deepEqual(stripeReturn, { allowed: true, mode: 'landing', publicRoute: 'home' });
});

test('evaluateUrlAccessForLocation allows matching reloaded portal role and blocks mismatched role', () => {
  const teacherReload = evaluateUrlAccessForLocation('teacher', {
    pathname: '/portal/teacher',
    search: '',
    hash: '',
  });
  assert.deepEqual(teacherReload, { allowed: true, mode: 'workspace', role: 'teacher' });

  const teacherCrossRole = evaluateUrlAccessForLocation('teacher', {
    pathname: '/portal/university_admin',
    search: '',
    hash: '',
  });
  assert.equal(teacherCrossRole.allowed, false);

  const unauthenticatedPortal = evaluateUrlAccessForLocation(null, {
    pathname: '/portal/student',
    search: '',
    hash: '',
  });
  assert.deepEqual(unauthenticatedPortal, { allowed: true, mode: 'landing', publicRoute: 'home' });
});

test('isPortalPathname detects valid portal routes accurately', () => {
  assert.equal(isPortalPathname('/portal/teacher'), true);
  assert.equal(isPortalPathname('/portal/university_admin/'), true);
  assert.equal(isPortalPathname('/portal/student'), true);
  assert.equal(isPortalPathname('/portal/super_admin'), true);
  assert.equal(isPortalPathname('/'), false);
  assert.equal(isPortalPathname('/portal/unknown'), false);
});

test('resolveRestoredPortalTab preserves valid saved tab across reload and falls back safely', () => {
  const tabs = ['overview', 'courses', 'materials', 'assessments'];
  assert.equal(resolveRestoredPortalTab('materials', tabs), 'materials');
  assert.equal(resolveRestoredPortalTab('nonexistent', tabs), 'overview');
  assert.equal(resolveRestoredPortalTab(null, tabs), 'overview');
});
