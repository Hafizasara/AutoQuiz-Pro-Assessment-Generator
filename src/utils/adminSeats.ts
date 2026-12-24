import type { UserProfile, UserRole } from '../types';

export const MAX_UNIVERSITY_ADMINS = 5;

export function countActiveUniversityAdmins(users: UserProfile[], universityId: string): number {
  return users.filter(
    (u) => u.universityId === universityId && u.role === 'university_admin' && u.status === 'active'
  ).length;
}

export function getRemainingAdminSeats(users: UserProfile[], universityId: string): number {
  return Math.max(0, MAX_UNIVERSITY_ADMINS - countActiveUniversityAdmins(users, universityId));
}

export function evaluateAdminStatusToggle(params: {
  actorRole: UserRole;
  actorEmail?: string | null;
  actorUniversityId?: string | null;
  actorIsInitial?: boolean;
  target: UserProfile;
  users: UserProfile[];
}): { allowed: boolean; nextStatus: 'active' | 'suspended'; reason?: string } {
  const { actorRole, actorEmail, actorUniversityId, actorIsInitial, target, users } = params;
  const nextStatus: 'active' | 'suspended' = target.status === 'active' ? 'suspended' : 'active';

  if (target.role !== 'university_admin') {
    return {
      allowed: false,
      nextStatus,
      reason: 'Only University Admin accounts can be managed via seat rotation.',
    };
  }

  const normalizedActorEmail = (actorEmail || '').trim().toLowerCase();
  const normalizedTargetEmail = (target.email || '').trim().toLowerCase();

  if (nextStatus === 'suspended' && normalizedActorEmail && normalizedActorEmail === normalizedTargetEmail) {
    return {
      allowed: false,
      nextStatus,
      reason: 'You cannot deactivate your own active administrator account.',
    };
  }

  if (actorRole === 'university_admin') {
    if (!actorUniversityId || target.universityId !== actorUniversityId) {
      return {
        allowed: false,
        nextStatus,
        reason: 'You can only manage administrators inside your own university.',
      };
    }
    if (!actorIsInitial) {
      return {
        allowed: false,
        nextStatus,
        reason: 'Only the Initial University Admin or Super Admin can deactivate or reactivate administrators.',
      };
    }
    if (target.isInitialUniversityAdmin) {
      return {
        allowed: false,
        nextStatus,
        reason: 'Only the Super Admin can deactivate or reactivate an Initial University Admin.',
      };
    }
  } else if (actorRole !== 'super_admin') {
    return {
      allowed: false,
      nextStatus,
      reason: 'Insufficient permissions to change administrator status.',
    };
  }

  if (nextStatus === 'active') {
    const activeCount = countActiveUniversityAdmins(users, target.universityId);
    if (activeCount >= MAX_UNIVERSITY_ADMINS) {
      return {
        allowed: false,
        nextStatus,
        reason: `Seat limit reached (${activeCount}/${MAX_UNIVERSITY_ADMINS} active). Deactivate an active admin first before reactivating another.`,
      };
    }
  }

  return { allowed: true, nextStatus };
}
