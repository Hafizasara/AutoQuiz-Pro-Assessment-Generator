export type SignInAlertReason = 'new_device' | 'post_signout';

export interface PersistedDeviceEnvelope<T> {
  devices: Record<string, T[]>;
  pendingSignOutConfirm: string[];
}

export function normalizeSignOutEmail(email: string): string {
  return email.replace(/[\r\n]+/g, ' ').trim().toLowerCase();
}

export function markPendingSignOutConfirm(pending: Set<string>, email: string): string {
  const normalized = normalizeSignOutEmail(email);
  if (normalized) {
    pending.add(normalized);
  }
  return normalized;
}

export function consumePendingSignOutConfirm(pending: Set<string>, email: string): boolean {
  const normalized = normalizeSignOutEmail(email);
  if (!normalized || !pending.has(normalized)) {
    return false;
  }
  pending.delete(normalized);
  return true;
}

export function serializePersistedDeviceState<T>(
  devices: Map<string, T[]>,
  pendingSignOutConfirm: Set<string>
): PersistedDeviceEnvelope<T> {
  const deviceMap: Record<string, T[]> = {};
  for (const [key, value] of devices.entries()) {
    deviceMap[normalizeSignOutEmail(key)] = value;
  }
  return {
    devices: deviceMap,
    pendingSignOutConfirm: Array.from(pendingSignOutConfirm),
  };
}

export function parsePersistedDeviceState<T>(raw: unknown): {
  devices: Map<string, T[]>;
  pendingSignOutConfirm: Set<string>;
} {
  const devices = new Map<string, T[]>();
  const pendingSignOutConfirm = new Set<string>();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { devices, pendingSignOutConfirm };
  }

  const record = raw as Record<string, unknown>;
  const hasEnvelope =
    Object.prototype.hasOwnProperty.call(record, 'devices') &&
    record.devices &&
    typeof record.devices === 'object' &&
    !Array.isArray(record.devices);

  const sourceDevices = hasEnvelope ? (record.devices as Record<string, unknown>) : record;
  for (const [emailKey, list] of Object.entries(sourceDevices)) {
    if (Array.isArray(list)) {
      const clean = normalizeSignOutEmail(emailKey);
      if (clean) devices.set(clean, list as T[]);
    }
  }

  if (Array.isArray(record.pendingSignOutConfirm)) {
    for (const item of record.pendingSignOutConfirm) {
      if (typeof item === 'string') {
        const clean = normalizeSignOutEmail(item);
        if (clean) pendingSignOutConfirm.add(clean);
      }
    }
  }

  return { devices, pendingSignOutConfirm };
}

export function buildSignInConfirmationEmail(params: {
  reason: SignInAlertReason;
  displayName: string;
  email: string;
  deviceLabel: string;
  deviceId: string;
  ip: string;
  timestampUtc: string;
  confirmUrl: string;
  revokeUrl: string;
}): { subject: string; body: string } {
  const isPostSignOut = params.reason === 'post_signout';
  const subject = isPostSignOut
    ? `Confirm Your Sign-In to AutoQuiz Pro (${params.deviceLabel})`
    : `Security Alert: New Sign-In Detected on ${params.deviceLabel}`;

  const intro = isPostSignOut
    ? 'A new sign-in to your AutoQuiz Pro account was completed after your previous full Sign Out from Settings. Please confirm that this sign-in was you. No invitation code or access token is required.'
    : 'A sign-in to your AutoQuiz Pro account was detected from a different browser, device ID, or device.';

  const body = [
    `Hello ${params.displayName},`,
    '',
    intro,
    '',
    `Account: ${params.email}`,
    `Device / Browser: ${params.deviceLabel}`,
    `Device ID: ${params.deviceId}`,
    `IP Address: ${params.ip}`,
    `Time (UTC): ${params.timestampUtc}`,
    '',
    isPostSignOut ? 'If this was you, confirm this sign-in:' : 'If this was you, confirm this device:',
    params.confirmUrl,
    '',
    isPostSignOut
      ? 'If this was NOT you, revoke this sign-in immediately and change your password:'
      : 'If this was NOT you, revoke this device immediately and change your password:',
    params.revokeUrl,
    '',
    'Regards,',
    'AutoQuiz Pro Security Team',
  ].join('\n');

  return { subject, body };
}
