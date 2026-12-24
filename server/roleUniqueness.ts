export type PlatformRole = 'super_admin' | 'university_admin' | 'teacher' | 'student';

const VALID_ROLES = new Set<PlatformRole>(['super_admin', 'university_admin', 'teacher', 'student']);

export function isPlatformRole(value: unknown): value is PlatformRole {
  return typeof value === 'string' && VALID_ROLES.has(value as PlatformRole);
}

export function formatRoleLabel(role: PlatformRole): string {
  switch (role) {
    case 'super_admin':
      return 'Super Admin';
    case 'university_admin':
      return 'University Admin';
    case 'teacher':
      return 'Faculty / Teacher';
    case 'student':
      return 'Student';
  }
}

export interface RoleCheckAccount {
  uid: string;
  email: string;
  displayName: string;
  role: PlatformRole;
  universityId: string;
  passwordHash: string;
  status: 'active' | 'suspended';
  activationStatus: 'active' | 'pending' | 'revoked';
  isInitialUniversityAdmin?: boolean;
}

export interface RoleCheckInvitation {
  id: string;
  universityId: string;
  email: string;
  displayName: string;
  role: 'teacher' | 'university_admin';
  usedAtMs: number | null;
  revoked: boolean;
}

export interface RoleCheckAdminActivation {
  uid: string;
  universityId: string;
  email: string;
  displayName: string;
  usedAtMs: number | null;
  revoked: boolean;
}

export interface RoleCheckStudentActivation {
  uid: string;
  universityId: string;
  email: string;
  displayName: string;
  usedAtMs: number | null;
  revoked: boolean;
}

export interface WorkspaceUserLike {
  uid?: unknown;
  email?: unknown;
  role?: unknown;
  universityId?: unknown;
  status?: unknown;
  activationStatus?: unknown;
  isInitialUniversityAdmin?: unknown;
}

export interface WorkspaceInviteLike {
  id?: unknown;
  email?: unknown;
  status?: unknown;
  universityId?: unknown;
}

export type EmailRoleCheckResult =
  | { ok: true }
  | {
      ok: false;
      status: 409;
      existingRole: PlatformRole;
      error: string;
    };

export function checkEmailRoleConflict(params: {
  email: string;
  targetRole: PlatformRole;
  superAdminEmail: string;
  existingAccount?: RoleCheckAccount;
  adminActivation?: RoleCheckAdminActivation;
  studentActivation?: RoleCheckStudentActivation;
  invitations?: Iterable<RoleCheckInvitation>;
  workspaceUsers?: WorkspaceUserLike[];
  workspaceTeacherInvitations?: WorkspaceInviteLike[];
  allowSameRoleReissue?: boolean;
}): EmailRoleCheckResult {
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanSuperAdmin = params.superAdminEmail.trim().toLowerCase();
  const targetRole = params.targetRole;

  if (cleanEmail === cleanSuperAdmin && targetRole !== 'super_admin') {
    return {
      ok: false,
      status: 409,
      existingRole: 'super_admin',
      error: `This email address is reserved for ${formatRoleLabel('super_admin')} and cannot be assigned as ${formatRoleLabel(targetRole)}. Each email address can only hold one role.`,
    };
  }

  const associatedRoles: PlatformRole[] = [];
  if (params.existingAccount) {
    associatedRoles.push(params.existingAccount.role);
  }
  if (params.adminActivation && !params.adminActivation.revoked) {
    associatedRoles.push('university_admin');
  }
  if (params.studentActivation && !params.studentActivation.revoked) {
    associatedRoles.push('student');
  }
  if (params.invitations) {
    for (const inv of params.invitations) {
      if (inv.email.trim().toLowerCase() === cleanEmail && !inv.revoked) {
        associatedRoles.push(inv.role);
      }
    }
  }
  if (params.workspaceUsers) {
    for (const wu of params.workspaceUsers) {
      const wEmail = typeof wu.email === 'string' ? wu.email.trim().toLowerCase() : '';
      if (wEmail === cleanEmail && isPlatformRole(wu.role)) {
        associatedRoles.push(wu.role);
      }
    }
  }
  if (params.workspaceTeacherInvitations) {
    for (const wi of params.workspaceTeacherInvitations) {
      const wEmail = typeof wi.email === 'string' ? wi.email.trim().toLowerCase() : '';
      const wStatus = typeof wi.status === 'string' ? wi.status.trim().toLowerCase() : '';
      if (wEmail === cleanEmail && wStatus !== 'revoked') {
        associatedRoles.push('teacher');
      }
    }
  }

  const conflictingRole = associatedRoles.find((r) => r !== targetRole);
  if (conflictingRole) {
    return {
      ok: false,
      status: 409,
      existingRole: conflictingRole,
      error: `This email address is already assigned to ${formatRoleLabel(conflictingRole)} and cannot be assigned a second role (${formatRoleLabel(targetRole)}). Please use a different email address.`,
    };
  }

  if (!params.allowSameRoleReissue) {
    if (params.existingAccount && params.existingAccount.role === targetRole) {
      const isPending = params.existingAccount.activationStatus === 'pending';
      return {
        ok: false,
        status: 409,
        existingRole: targetRole,
        error: isPending
          ? `This email already has a pending ${formatRoleLabel(targetRole)} account. Use Resend Code instead of creating a duplicate.`
          : `This email is already registered as ${formatRoleLabel(targetRole)} and cannot be added again.`,
      };
    }

    const existingSameWorkspaceUser = (params.workspaceUsers || []).some((wu) => {
      const wEmail = typeof wu.email === 'string' ? wu.email.trim().toLowerCase() : '';
      return wEmail === cleanEmail && wu.role === targetRole;
    });
    if (existingSameWorkspaceUser) {
      return {
        ok: false,
        status: 409,
        existingRole: targetRole,
        error: `This email is already registered as ${formatRoleLabel(targetRole)}.`,
      };
    }

    if (targetRole === 'teacher') {
      const hasPendingTeacherInv = Array.from(params.invitations || []).some(
        (inv) =>
          inv.email.trim().toLowerCase() === cleanEmail &&
          inv.role === 'teacher' &&
          !inv.revoked &&
          !inv.usedAtMs
      );
      const hasPendingWsInv = (params.workspaceTeacherInvitations || []).some((wi) => {
        const wEmail = typeof wi.email === 'string' ? wi.email.trim().toLowerCase() : '';
        const wStatus = typeof wi.status === 'string' ? wi.status.trim().toLowerCase() : '';
        return wEmail === cleanEmail && wStatus === 'pending';
      });
      if (hasPendingTeacherInv || hasPendingWsInv) {
        return {
          ok: false,
          status: 409,
          existingRole: 'teacher',
          error: `A pending ${formatRoleLabel('teacher')} invitation already exists for this email. Use Resend Code on the existing invitation instead.`,
        };
      }
    }
  }

  return { ok: true };
}

export function reconcilePrimaryAccountRoles(params: {
  accounts: Map<string, RoleCheckAccount>;
  adminActivations: Map<string, RoleCheckAdminActivation>;
  studentActivations: Map<string, RoleCheckStudentActivation>;
  invitations: Map<string, RoleCheckInvitation>;
  workspaceUsers: WorkspaceUserLike[];
  workspaceTeacherInvitations: WorkspaceInviteLike[];
  superAdminEmail: string;
}): { repairedEmails: string[]; revokedInvitationIds: string[] } {
  const repairedEmails: string[] = [];
  const revokedInvitationIds: string[] = [];
  const cleanSuper = params.superAdminEmail.trim().toLowerCase();

  for (const [emailKey, acct] of params.accounts.entries()) {
    const cleanEmail = emailKey.trim().toLowerCase();
    if (cleanEmail === cleanSuper) continue;

    const wsAdmin = params.workspaceUsers.find((wu) => {
      const wEmail = typeof wu.email === 'string' ? wu.email.trim().toLowerCase() : '';
      return wEmail === cleanEmail && wu.role === 'university_admin';
    });
    const admAct = params.adminActivations.get(cleanEmail);
    const hasVerifiedAdminOrigin = Boolean(
      wsAdmin || (admAct && !admAct.revoked && admAct.usedAtMs != null)
    );

    if (hasVerifiedAdminOrigin && acct.role !== 'university_admin') {
      const restoredUid =
        (typeof wsAdmin?.uid === 'string' && wsAdmin.uid.trim()) ||
        admAct?.uid ||
        acct.uid;
      const restoredUniId =
        (typeof wsAdmin?.universityId === 'string' && wsAdmin.universityId.trim()) ||
        admAct?.universityId ||
        acct.universityId;
      const restoredInitial =
        typeof wsAdmin?.isInitialUniversityAdmin === 'boolean'
          ? wsAdmin.isInitialUniversityAdmin
          : acct.isInitialUniversityAdmin;

      acct.role = 'university_admin';
      acct.uid = restoredUid;
      acct.universityId = restoredUniId;
      if (typeof restoredInitial === 'boolean') {
        acct.isInitialUniversityAdmin = restoredInitial;
      }
      repairedEmails.push(cleanEmail);
    }

    if (acct.role === 'university_admin') {
      for (const inv of params.invitations.values()) {
        if (inv.email.trim().toLowerCase() === cleanEmail && inv.role !== 'university_admin' && !inv.revoked) {
          inv.revoked = true;
          revokedInvitationIds.push(inv.id);
        }
      }
      for (const wi of params.workspaceTeacherInvitations) {
        const wEmail = typeof wi.email === 'string' ? wi.email.trim().toLowerCase() : '';
        const wStatus = typeof wi.status === 'string' ? wi.status.trim().toLowerCase() : '';
        if (wEmail === cleanEmail && wStatus !== 'revoked') {
          wi.status = 'revoked';
          if (typeof wi.id === 'string') {
            revokedInvitationIds.push(wi.id);
          }
        }
      }
      const stAct = params.studentActivations.get(cleanEmail);
      if (stAct && !stAct.revoked) {
        stAct.revoked = true;
      }
    }
  }

  return { repairedEmails, revokedInvitationIds };
}
