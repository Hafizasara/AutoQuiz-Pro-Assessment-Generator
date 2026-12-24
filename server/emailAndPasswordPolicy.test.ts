import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendWorkspaceEmailLog,
  buildTransactionalEmailHtml,
  isSmtpSendAccepted,
  validateAccountPassword,
} from './emailAndPasswordPolicy';

test('validateAccountPassword accepts strong passwords without cross-user uniqueness restrictions', () => {
  const userAPassword = validateAccountPassword('SharedStrongPass123');
  const userBPassword = validateAccountPassword('SharedStrongPass123');
  assert.equal(userAPassword.ok, true);
  assert.equal(userBPassword.ok, true);
});

test('validateAccountPassword rejects weak passwords clearly', () => {
  assert.equal(validateAccountPassword('short1').ok, false);
  assert.equal(validateAccountPassword('NoNumbersHere').ok, false);
  assert.equal(validateAccountPassword('123456789').ok, false);
  assert.equal(validateAccountPassword('').ok, false);
});

test('isSmtpSendAccepted rejects bounced or rejected recipients even when sendMail resolves', () => {
  assert.equal(
    isSmtpSendAccepted({
      messageId: '<msg1@gmail.com>',
      accepted: ['teacher@gmail.com'],
      rejected: [],
    }),
    true
  );
  assert.equal(
    isSmtpSendAccepted({
      messageId: '<msg2@gmail.com>',
      accepted: [],
      rejected: ['teacher@gmail.com'],
    }),
    false
  );
  assert.equal(
    isSmtpSendAccepted({
      messageId: '<msg3@gmail.com>',
      accepted: ['a@gmail.com'],
      rejected: ['b@gmail.com'],
    }),
    false
  );
});

test('buildTransactionalEmailHtml escapes HTML and formats verification codes cleanly', () => {
  const html = buildTransactionalEmailHtml(
    'Verify <AutoQuiz>',
    'Hello <Teacher>,\n\nYour 6-digit verification code is: 482910\n\nThanks'
  );
  assert.match(html, /Verify &lt;AutoQuiz&gt;/);
  assert.match(html, /Hello &lt;Teacher&gt;/);
  assert.match(html, />482910<\/strong>/);
  assert.doesNotMatch(html, /<Teacher>/);
});

test('appendWorkspaceEmailLog prepends non-secret email logs and caps list at 250', () => {
  const logs: Record<string, unknown>[] = [];
  for (let i = 0; i < 260; i++) {
    appendWorkspaceEmailLog(logs, {
      sender: 'AutoQuiz Pro <noreply@example.com>',
      recipient: `u${i}@example.com`,
      subject: 'Verify',
      status: 'sent',
      detail: '250 2.0.0 OK',
    });
  }
  assert.equal(logs.length, 250);
  assert.equal(logs[0].recipient, 'u259@example.com');
});
