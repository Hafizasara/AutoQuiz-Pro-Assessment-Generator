function stripWrappingQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function normalizeSmtpUser(rawUser?: string | null): string {
  const cleaned = stripWrappingQuotes(rawUser || '');
  const angleMatch = cleaned.match(/<([^>\s]+@[^>\s]+)>/);
  return (angleMatch ? angleMatch[1] : cleaned).trim();
}

export function normalizeSmtpPass(host: string, rawPass?: string | null): string {
  const cleaned = stripWrappingQuotes(rawPass || '').replace(/[\u200B-\u200D\uFEFF]/g, '');
  const lowerHost = host.trim().toLowerCase();
  const isGoogleSmtp =
    lowerHost.includes('gmail') || lowerHost.includes('googlemail') || lowerHost === 'smtp.google.com';
  return isGoogleSmtp ? cleaned.replace(/\s+/g, '') : cleaned;
}

export function formatSmtpErrorDetail(host: string, rawMessage: string): string {
  const isBadAuth = /535|5\.7\.8|BadCredentials|Invalid login|Username and Password not accepted/i.test(rawMessage);
  const lowerHost = host.trim().toLowerCase();
  const isGoogleSmtp =
    lowerHost.includes('gmail') || lowerHost.includes('googlemail') || lowerHost === 'smtp.google.com';

  if (isBadAuth && isGoogleSmtp) {
    return `SMTP delivery failed: Gmail rejected SMTP_USER / SMTP_PASS (535 5.7.8 BadCredentials). Enable 2-Step Verification on that Google account, generate a 16-character App Password at https://myaccount.google.com/apppasswords, set SMTP_USER to the full Gmail address and SMTP_PASS to that 16-character App Password in Secrets, then restart/retry. Original error: ${rawMessage}`;
  }
  if (isBadAuth) {
    return `SMTP delivery failed: Authentication rejected by ${host}. Verify SMTP_USER and SMTP_PASS in Secrets. Original error: ${rawMessage}`;
  }
  return `SMTP delivery failed: ${rawMessage}`;
}
