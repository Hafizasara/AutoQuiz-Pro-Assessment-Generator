export type ClientPortalRole = 'super_admin' | 'university_admin' | 'teacher' | 'student';

export function formatClientRoleLabel(role: ClientPortalRole): string {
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

export function checkEmailAvailableForRole(params: {
  email: string;
  targetRole: ClientPortalRole;
  superAdminEmail?: string;
  users: Array<{ email: string; role: ClientPortalRole; displayName?: string }>;
  teacherInvitations?: Array<{ email: string; status: string; teacherName?: string }>;
  allowExistingSameRole?: boolean;
}): { ok: true } | { ok: false; existingRole: ClientPortalRole; message: string } {
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanSuper = (params.superAdminEmail || 'autoquizproaigenerator2026@gmail.com').trim().toLowerCase();

  if (!cleanEmail) {
    return { ok: true };
  }

  if (cleanEmail === cleanSuper && params.targetRole !== 'super_admin') {
    return {
      ok: false,
      existingRole: 'super_admin',
      message: `Email "${params.email.trim()}" is reserved for Super Admin and cannot be assigned as ${formatClientRoleLabel(params.targetRole)}. Each email address can only hold one role.`,
    };
  }

  const existingUser = params.users.find((u) => (u.email || '').trim().toLowerCase() === cleanEmail);
  if (existingUser) {
    if (existingUser.role !== params.targetRole) {
      return {
        ok: false,
        existingRole: existingUser.role,
        message: `Email "${params.email.trim()}" is already assigned to ${formatClientRoleLabel(existingUser.role)}${
          existingUser.displayName ? ` (${existingUser.displayName})` : ''
        } and cannot be assigned a second role (${formatClientRoleLabel(params.targetRole)}).`,
      };
    }
    if (!params.allowExistingSameRole) {
      return {
        ok: false,
        existingRole: existingUser.role,
        message: `Email "${params.email.trim()}" is already registered as ${formatClientRoleLabel(existingUser.role)}${
          existingUser.displayName ? ` (${existingUser.displayName})` : ''
        }.`,
      };
    }
  }

  const activeTeacherInvite = (params.teacherInvitations || []).find(
    (inv) => (inv.email || '').trim().toLowerCase() === cleanEmail && inv.status !== 'revoked'
  );
  if (activeTeacherInvite) {
    if (params.targetRole !== 'teacher') {
      return {
        ok: false,
        existingRole: 'teacher',
        message: `Email "${params.email.trim()}" already has a Faculty / Teacher invitation and cannot be assigned as ${formatClientRoleLabel(params.targetRole)}.`,
      };
    }
    if (!params.allowExistingSameRole && activeTeacherInvite.status === 'pending') {
      return {
        ok: false,
        existingRole: 'teacher',
        message: `A pending Faculty / Teacher invitation already exists for "${params.email.trim()}". Use Resend Code instead.`,
      };
    }
  }

  return { ok: true };
}
