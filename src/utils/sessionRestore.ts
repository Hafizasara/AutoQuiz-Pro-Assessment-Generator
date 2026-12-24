import type { UserRole } from '../types';

export const VALID_PUBLIC_PATHS = new Set(['/', '/home', '/about', '/services', '/pricing', '/contact', '/apply']);
export const VALID_PORTAL_ROLES: UserRole[] = ['super_admin', 'university_admin', 'teacher', 'student'];

export const ROLE_DISPLAY_NAMES_MAP: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  university_admin: 'University Admin',
  teacher: 'Teacher / Faculty',
  student: 'Student',
};

const BLOCKED_SPOOFING_QUERY_KEYS = new Set([
  'role',
  'activerole',
  'uid',
  'userid',
  'user',
  'email',
  'universityid',
  'admin',
  'portal',
  'impersonate',
  'bypass',
  'debug',
  'token',
  'session',
  'sessiontoken',
  'password',
  'redirect',
  'next',
  'callback',
  'action',
  'view',
]);

export type UrlAccessEvaluation =
  | { allowed: true; mode: 'landing'; publicRoute: string }
  | { allowed: true; mode: 'workspace'; role: UserRole }
  | { allowed: false; attemptedTarget: string; reason: string };

export function evaluateUrlAccessForLocation(
  lockedRole: UserRole | null,
  locationLike: { pathname?: string; search?: string; hash?: string }
): UrlAccessEvaluation {
  const rawPathname = locationLike.pathname || '/';
  const pathname = rawPathname.replace(/\/+$/, '') || '/';
  const lowerPath = pathname.toLowerCase();
  const search = locationLike.search || '';
  const hash = locationLike.hash || '';
  const fullTarget = `${pathname}${search}${hash}`;

  if (hash && hash !== '#') {
    return {
      allowed: false,
      attemptedTarget: fullTarget,
      reason: 'Direct URL hash navigation is restricted. Use your authorized portal controls to navigate.',
    };
  }

  const params = new URLSearchParams(search);
  const isStripeCallback =
    lowerPath === '/' && (params.has('stripe_session_id') || params.has('stripe_cancelled'));

  if (search) {
    const allowedStripeKeys = new Set(['stripe_session_id', 'stripe_cancelled', 'uniId', 'planId']);
    for (const key of params.keys()) {
      const lowerKey = key.toLowerCase();
      if (isStripeCallback) {
        if (!allowedStripeKeys.has(key)) {
          return {
            allowed: false,
            attemptedTarget: fullTarget,
            reason: `Unauthorized URL parameter "${key}" is blocked.`,
          };
        }
        continue;
      }

      if (BLOCKED_SPOOFING_QUERY_KEYS.has(lowerKey) || lowerKey === 'uniid') {
        return {
          allowed: false,
          attemptedTarget: fullTarget,
          reason: 'Direct URL query access to roles, user IDs, or external parameters is forbidden.',
        };
      }
    }
  }

  if (VALID_PUBLIC_PATHS.has(lowerPath)) {
    const publicRoute = lowerPath === '/' || lowerPath === '/home' ? 'home' : lowerPath.slice(1);
    return { allowed: true, mode: 'landing', publicRoute };
  }

  if (lowerPath.startsWith('/portal/')) {
    const requestedRole = lowerPath.slice('/portal/'.length) as UserRole;
    if (VALID_PORTAL_ROLES.includes(requestedRole)) {
      if (!lockedRole) {
        return {
          allowed: false,
          attemptedTarget: fullTarget,
          reason: `Authentication is required before opening the ${ROLE_DISPLAY_NAMES_MAP[requestedRole]} dashboard URL directly.`,
        };
      }
      if (requestedRole !== lockedRole) {
        return {
          allowed: false,
          attemptedTarget: fullTarget,
          reason: `Your active ${ROLE_DISPLAY_NAMES_MAP[lockedRole]} session does not have permission to open another user's dashboard (${ROLE_DISPLAY_NAMES_MAP[requestedRole]}).`,
        };
      }
      return { allowed: true, mode: 'workspace', role: requestedRole };
    }
  }

  return {
    allowed: false,
    attemptedTarget: fullTarget,
    reason: `403 Forbidden: "${fullTarget}" is not an authorized public route or permitted dashboard for your account.`,
  };
}

export function isPortalPathname(pathname: string): boolean {
  const normalized = (pathname || '/').replace(/\/+$/, '').toLowerCase() || '/';
  if (!normalized.startsWith('/portal/')) return false;
  const rolePart = normalized.slice('/portal/'.length) as UserRole;
  return VALID_PORTAL_ROLES.includes(rolePart);
}

export function resolveRestoredPortalTab(
  savedTab: string | null | undefined,
  allowedTabIds: string[],
  fallbackTab = 'overview'
): string {
  const clean = typeof savedTab === 'string' ? savedTab.trim() : '';
  if (clean && allowedTabIds.includes(clean)) {
    return clean;
  }
  return allowedTabIds[0] || fallbackTab;
}
