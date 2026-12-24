import test from 'node:test';
import assert from 'node:assert/strict';
import { formatSmtpErrorDetail, normalizeSmtpPass, normalizeSmtpUser } from './smtpNormalize';

test('normalizeSmtpUser strips wrapping quotes and extracts email from display-name format', () => {
  assert.equal(normalizeSmtpUser('"autoquiz@gmail.com"'), 'autoquiz@gmail.com');
  assert.equal(normalizeSmtpUser('AutoQuiz Pro <autoquiz@gmail.com>'), 'autoquiz@gmail.com');
  assert.equal(normalizeSmtpUser(" 'admin@example.edu' "), 'admin@example.edu');
});

test('normalizeSmtpPass strips quotes, zero-width chars, and spaces for Gmail/Googlemail hosts', () => {
  assert.equal(normalizeSmtpPass('smtp.gmail.com', '"abcd efgh ijkl mnop"'), 'abcdefghijklmnop');
  assert.equal(normalizeSmtpPass('smtp.googlemail.com', 'abcd\u00A0efgh\u200Bijkl mnop'), 'abcdefghijklmnop');
  assert.equal(normalizeSmtpPass('smtp.sendgrid.net', ' my pass with spaces '), 'my pass with spaces');
});

test('formatSmtpErrorDetail appends actionable Gmail App Password guidance on 535 BadCredentials', () => {
  const detail = formatSmtpErrorDetail(
    'smtp.gmail.com',
    'Invalid login: 535-5.7.8 Username and Password not accepted. BadCredentials'
  );
  assert.match(detail, /App Password/i);
  assert.match(detail, /2-Step Verification/i);
  assert.match(detail, /SMTP_USER/);
  assert.match(detail, /SMTP_PASS/);

  const generic = formatSmtpErrorDetail('smtp.gmail.com', 'Connection timeout');
  assert.equal(generic, 'SMTP delivery failed: Connection timeout');
});
