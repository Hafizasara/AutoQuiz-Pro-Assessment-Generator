export type AdminInviteEmailStatus = 'sent' | 'queued' | 'failed' | 'unknown';

export interface AdminInviteBannerModel {
  tone: 'success' | 'warning' | 'error';
  heading: string;
  bodyPrefix: string;
  bodySuffix: string;
  detailLine?: string;
}

export function normalizeInviteEmailStatus(status?: string | null): AdminInviteEmailStatus {
  const s = (status || '').trim().toLowerCase();
  if (s === 'sent') return 'sent';
  if (s === 'queued') return 'queued';
  if (s === 'failed') return 'failed';
  return 'unknown';
}

export function getAdminInviteToastType(status?: string | null): 'success' | 'warning' | 'error' {
  const normalized = normalizeInviteEmailStatus(status);
  if (normalized === 'sent') return 'success';
  if (normalized === 'queued') return 'warning';
  return 'error';
}

export function buildAdminInviteNoticeBanner(params: {
  name: string;
  email: string;
  universityName: string;
  emailStatus?: string | null;
  emailDetail?: string | null;
}): AdminInviteBannerModel {
  const normalized = normalizeInviteEmailStatus(params.emailStatus);
  const detail = params.emailDetail?.trim() || undefined;

  if (normalized === 'sent') {
    return {
      tone: 'success',
      heading: `Invitation Code Emailed to ${params.email}`,
      bodyPrefix: `${params.name} (${params.universityName}) is pending activation. A one-time 8-character Invitation Code`,
      bodySuffix: 'has been sent to their email inbox so they can activate on the Invitation Code tab and set their password.',
      detailLine: detail,
    };
  }

  if (normalized === 'queued') {
    return {
      tone: 'warning',
      heading: `Account Pending — Email Queued (Not Sent to ${params.email})`,
      bodyPrefix: `${params.name} (${params.universityName}) has a one-time 8-character Invitation Code`,
      bodySuffix: 'ready, but live email delivery is not configured yet. Add SMTP credentials in Secrets and click Resend Code to deliver it to their real inbox.',
      detailLine: detail,
    };
  }

  return {
    tone: 'error',
    heading: `Account Pending — Email Delivery Failed for ${params.email}`,
    bodyPrefix: `${params.name} (${params.universityName}) has a one-time 8-character Invitation Code`,
    bodySuffix: 'generated, but email dispatch failed. Verify your email settings and click Resend Code to try again.',
    detailLine: detail,
  };
}

export function buildAdminInviteToastContent(params: {
  displayName: string;
  email: string;
  emailStatus?: string | null;
  emailDetail?: string | null;
  isResend?: boolean;
}): { title: string; message: string; type: 'success' | 'warning' | 'error' } {
  const normalized = normalizeInviteEmailStatus(params.emailStatus);
  const detailSuffix = params.emailDetail?.trim() ? ` (${params.emailDetail.trim()})` : '';
  const verb = params.isResend ? 'resent' : 'provisioned';

  if (normalized === 'sent') {
    return {
      title: params.isResend ? 'Invitation Code Resent' : 'Admin Invitation Code Emailed',
      message: params.isResend
        ? `A fresh one-time invitation code was emailed to ${params.displayName} (${params.email}).`
        : `Admin invitation for ${params.displayName} (${params.email}) created and one-time invitation code emailed immediately.`,
      type: 'success',
    };
  }

  if (normalized === 'queued') {
    return {
      title: 'Email Queued — SMTP Required',
      message: `Invitation code ${verb} for ${params.displayName} (${params.email}), but email delivery is queued (not sent to inbox yet).${detailSuffix}`,
      type: 'warning',
    };
  }

  return {
    title: 'Email Delivery Failed',
    message: `Invitation code ${verb} for ${params.displayName} (${params.email}), but sending the email failed.${detailSuffix}`,
    type: 'error',
  };
}

export function isAdminPendingActivation(admin: {
  role: string;
  activationStatus?: string;
}): boolean {
  return admin.role === 'university_admin' && admin.activationStatus === 'pending';
}
