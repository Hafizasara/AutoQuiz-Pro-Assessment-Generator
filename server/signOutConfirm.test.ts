import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSignInConfirmationEmail,
  consumePendingSignOutConfirm,
  markPendingSignOutConfirm,
  parsePersistedDeviceState,
  serializePersistedDeviceState,
} from './signOutConfirm.ts';

test('mark and consume pending sign-out confirmation flag is case-insensitive and single-use', () => {
  const pending = new Set<string>();
  markPendingSignOutConfirm(pending, '  Teacher@PTUT.Edu.pk\r\n');
  assert.equal(pending.has('teacher@ptut.edu.pk'), true);

  // First login consumes the flag
  assert.equal(consumePendingSignOutConfirm(pending, 'TEACHER@ptut.edu.pk'), true);
  // Subsequent login after Log Out does NOT re-trigger
  assert.equal(consumePendingSignOutConfirm(pending, 'teacher@ptut.edu.pk'), false);
});

test('persisted device state supports both legacy flat map and envelope with pendingSignOutConfirm', () => {
  const legacy = parsePersistedDeviceState<{ deviceId: string }>({
    'Admin@Uni.edu': [{ deviceId: 'dev_1' }],
  });
  assert.equal(legacy.devices.get('admin@uni.edu')?.length, 1);
  assert.equal(legacy.pendingSignOutConfirm.size, 0);

  const devices = new Map<string, { deviceId: string }[]>([['admin@uni.edu', [{ deviceId: 'dev_1' }]]]);
  const pending = new Set<string>(['admin@uni.edu']);
  const serialized = serializePersistedDeviceState(devices, pending);
  const parsed = parsePersistedDeviceState<{ deviceId: string }>(serialized);

  assert.equal(parsed.devices.get('admin@uni.edu')?.[0].deviceId, 'dev_1');
  assert.equal(parsed.pendingSignOutConfirm.has('admin@uni.edu'), true);
});

test('buildSignInConfirmationEmail differentiates post_signout and new_device without invite or access tokens', () => {
  const postSignOut = buildSignInConfirmationEmail({
    reason: 'post_signout',
    displayName: 'Sara',
    email: 'sara@ptut.edu.pk',
    deviceLabel: 'Chrome on Windows',
    deviceId: 'dev_abc',
    ip: '127.0.0.1',
    timestampUtc: '2026-12-19 12:00:00 UTC',
    confirmUrl: 'https://example.com/api/auth/device-confirm?token=c1',
    revokeUrl: 'https://example.com/api/auth/device-confirm?token=r1',
  });
  assert.match(postSignOut.subject, /Confirm Your Sign-In/i);
  assert.match(postSignOut.body, /previous full Sign Out/i);
  assert.match(postSignOut.body, /No invitation code or access token is required/i);
  assert.match(postSignOut.body, /device-confirm\?token=c1/);
  assert.match(postSignOut.body, /device-confirm\?token=r1/);

  const newDevice = buildSignInConfirmationEmail({
    reason: 'new_device',
    displayName: 'Sara',
    email: 'sara@ptut.edu.pk',
    deviceLabel: 'Safari on macOS',
    deviceId: 'dev_xyz',
    ip: '127.0.0.1',
    timestampUtc: '2026-12-19 12:00:00 UTC',
    confirmUrl: 'https://example.com/api/auth/device-confirm?token=c2',
    revokeUrl: 'https://example.com/api/auth/device-confirm?token=r2',
  });
  assert.match(newDevice.subject, /Security Alert: New Sign-In Detected/i);
  assert.match(newDevice.body, /different browser, device ID, or device/i);
});
