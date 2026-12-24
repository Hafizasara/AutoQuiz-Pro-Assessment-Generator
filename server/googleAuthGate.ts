export type AppPortalRole = 'super_admin' | 'university_admin' | 'teacher' | 'student';

export interface GateAuthAccount {
  uid: string;
  email: string;
  displayName: string;
  role: AppPortalRole;
  universityId: string;
  status: 'active' | 'suspended';
  activationStatus: 'active' | 'pending' | 'revoked';
}

export interface GatePendingInvite {
  email: string;
  role: AppPortalRole;
  revoked: boolean;
  used: boolean;
}

export type GoogleSignInDecision =
  | {
      allowed: true;
      user: {
        uid: string;
        email: string;
        displayName: string;
        role: AppPortalRole;
        universityId: string;
      };
    }
  | {
      allowed: false;
      code: 'activation_required' | 'account_suspended' | 'invitation_revoked' | 'unregistered_email';
      role?: AppPortalRole;
      message: string;
    };

export function evaluateGoogleSignInAccess(params: {
  verifiedEmail: string;
  verifiedUid: string;
  verifiedDisplayName?: string;
  superAdminEmail: string;
  account?: GateAuthAccount;
  pendingInvites?: GatePendingInvite[];
}): GoogleSignInDecision {
  const email = params.verifiedEmail.trim().toLowerCase();
  const superAdminEmail = params.superAdminEmail.trim().toLowerCase();

  if (email === superAdminEmail) {
    return {
      allowed: true,
      user: {
        uid: params.account?.uid || params.verifiedUid,
        email,
        displayName: params.account?.displayName || params.verifiedDisplayName || 'Platform Owner',
        role: 'super_admin',
        universityId: 'platform',
      },
    };
  }

  const acct = params.account;
  if (acct) {
    if (acct.status === 'suspended') {
      return {
        allowed: false,
        code: 'account_suspended',
        role: acct.role,
        message: 'This account has been deactivated. Contact your Super Admin or University Admin.',
      };
    }
    if (acct.activationStatus === 'active') {
      return {
        allowed: true,
        user: {
          uid: acct.uid,
          email: acct.email.toLowerCase(),
          displayName: acct.displayName || params.verifiedDisplayName || email,
          role: acct.role,
          universityId: acct.universityId,
        },
      };
    }
    if (acct.activationStatus === 'revoked') {
      return {
        allowed: false,
        code: 'invitation_revoked',
        role: acct.role,
        message: 'Your invitation for this account was revoked. Request a new invitation from your administrator.',
      };
    }
    return {
      allowed: false,
      code: 'activation_required',
      role: acct.role,
      message: buildActivationRequiredMessage(acct.role),
    };
  }

  const matchingInvites = (params.pendingInvites || []).filter(
    (inv) => inv.email.trim().toLowerCase() === email
  );
  const pendingInvite = matchingInvites.find((inv) => !inv.revoked && !inv.used);
  if (pendingInvite) {
    return {
      allowed: false,
      code: 'activation_required',
      role: pendingInvite.role,
      message: buildActivationRequiredMessage(pendingInvite.role),
    };
  }
  const hasRevokedOnly = matchingInvites.length > 0 && matchingInvites.every((inv) => inv.revoked);
  if (hasRevokedOnly) {
    return {
      allowed: false,
      code: 'invitation_revoked',
      role: matchingInvites[0].role,
      message: 'Your invitation for this account was revoked. Request a new invitation from your administrator.',
    };
  }

  return {
    allowed: false,
    code: 'unregistered_email',
    message:
      'No activated account was found for this email. First-time users must redeem an Invitation Code or Student Activation Token before signing in with Google.',
  };
}

function buildActivationRequiredMessage(role: AppPortalRole): string {
  if (role === 'student') {
    return 'First-time sign-in requires activation. Open the Student Token tab and redeem your activation token before using Sign in with Google.';
  }
  if (role === 'university_admin') {
    return 'First-time University Admin sign-in requires your one-time 8-character Invitation Code. Open the Invitation Code tab to activate your account before using Sign in with Google.';
  }
  return 'First-time sign-in requires your Invitation Code. Open the Invitation Code tab to activate your account before using Sign in with Google.';
}
