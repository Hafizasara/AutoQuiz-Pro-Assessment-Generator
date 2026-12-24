import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAdminInviteNoticeBanner,
  buildAdminInviteToastContent,
  getAdminInviteToastType,
  isAdminPendingActivation,
  normalizeInviteEmailStatus,
} from './adminInviteStatus';

test('normalizeInviteEmailStatus handles known and unknown values', () => {
  assert.equal(normalizeInviteEmailStatus('sent'), 'sent');
  assert.equal(normalizeInviteEmailStatus(' QUEUED '), 'queued');
  assert.equal(normalizeInviteEmailStatus('failed'), 'failed');
  assert.equal(normalizeInviteEmailStatus(''), 'unknown');
  assert.equal(normalizeInviteEmailStatus(undefined), 'unknown');
});

test('getAdminInviteToastType maps sent/queued/failed accurately', () => {
  assert.equal(getAdminInviteToastType('sent'), 'success');
  assert.equal(getAdminInviteToastType('queued'), 'warning');
  assert.equal(getAdminInviteToastType('failed'), 'error');
  assert.equal(getAdminInviteToastType('something-else'), 'error');
});

test('buildAdminInviteNoticeBanner avoids claiming activation or sent email when queued or failed', () => {
  const sent = buildAdminInviteNoticeBanner({
    name: 'Hafiza Sara',
    email: 'hafizasararajpoot@gmail.com',
    universityName: 'PTUT',
    emailStatus: 'sent',
  });
  assert.equal(sent.tone, 'success');
  assert.match(sent.heading, /Emailed/i);
  assert.doesNotMatch(sent.heading, /Account Activated/i);

  const queued = buildAdminInviteNoticeBanner({
    name: 'Hafiza Sara',
    email: 'hafizasararajpoot@gmail.com',
    universityName: 'PTUT',
    emailStatus: 'queued',
    emailDetail: 'Live email credentials missing.',
  });
  assert.equal(queued.tone, 'warning');
  assert.match(queued.heading, /Not Sent/i);
  assert.match(queued.bodySuffix, /Resend Code/i);
  assert.equal(queued.detailLine, 'Live email credentials missing.');

  const failed = buildAdminInviteNoticeBanner({
    name: 'Hafiza Sara',
    email: 'hafizasararajpoot@gmail.com',
    universityName: 'PTUT',
    emailStatus: 'failed',
    emailDetail: 'SMTP auth failed',
  });
  assert.equal(failed.tone, 'error');
  assert.match(failed.heading, /Failed/i);
  assert.equal(failed.detailLine, 'SMTP auth failed');
});

test('buildAdminInviteToastContent produces accurate messages for provision and resend', () => {
  const resendSent = buildAdminInviteToastContent({
    displayName: 'Hafiza Sara',
    email: 'hafizasararajpoot@gmail.com',
    emailStatus: 'sent',
    isResend: true,
  });
  assert.equal(resendSent.type, 'success');
  assert.match(resendSent.title, /Resent/i);

  const provisionQueued = buildAdminInviteToastContent({
    displayName: 'Hafiza Sara',
    email: 'hafizasararajpoot@gmail.com',
    emailStatus: 'queued',
    emailDetail: 'SMTP missing',
  });
  assert.equal(provisionQueued.type, 'warning');
  assert.match(provisionQueued.message, /SMTP missing/);
});

test('isAdminPendingActivation matches only pending university admins', () => {
  assert.equal(isAdminPendingActivation({ role: 'university_admin', activationStatus: 'pending' }), true);
  assert.equal(isAdminPendingActivation({ role: 'university_admin', activationStatus: 'active' }), false);
  assert.equal(isAdminPendingActivation({ role: 'super_admin', activationStatus: 'pending' }), false);
  assert.equal(isAdminPendingActivation({ role: 'teacher', activationStatus: 'pending' }), false);
});
