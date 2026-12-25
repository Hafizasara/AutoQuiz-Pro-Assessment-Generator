import fs from 'fs';
import path from 'path';
import type { AnyRecord } from './workspaceStore.js';
import type { PlatformRole, WorkspaceUserLike } from './roleUniqueness.js';

export interface HydratedAuthAccount {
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

export interface ExtendedWorkspaceUserLike extends WorkspaceUserLike {
  displayName?: unknown;
  passwordHash?: unknown;
}

const HYDRATABLE_ROLES = new Set<PlatformRole>(['university_admin', 'teacher', 'student']);

export interface HydratedEmailMigration {
  oldEmail: string;
  newEmail: string;
  uid: string;
}

export function hydrateActivatedAccountsFromWorkspace(params: {
  workspaceUsers: ExtendedWorkspaceUserLike[];
  accounts: Map<string, HydratedAuthAccount>;
  superAdminEmail: string;
}): {
  hydratedEmails: string[];
  syncedStatusEmails: string[];
  migratedEmails: HydratedEmailMigration[];
} {
  const hydratedEmails: string[] = [];
  const syncedStatusEmails: string[] = [];
  const migratedEmails: HydratedEmailMigration[] = [];
  const cleanSuper = params.superAdminEmail.trim().toLowerCase();

  // Index existing non-super-admin accounts by uid so email edits migrate instead of duplicating
  const emailByUid = new Map<string, string>();
  for (const [acctEmail, acct] of params.accounts.entries()) {
    const cleanKey = acctEmail.trim().toLowerCase();
    if (cleanKey === cleanSuper || acct.role === 'super_admin') continue;
    if (acct.uid && acct.uid.trim()) {
      emailByUid.set(acct.uid.trim(), acctEmail);
    }
  }

  for (const wu of params.workspaceUsers) {
    const cleanEmail = typeof wu.email === 'string' ? wu.email.trim().toLowerCase() : '';
    if (!cleanEmail || !cleanEmail.includes('@') || cleanEmail === cleanSuper) continue;

    if (typeof wu.role !== 'string' || !HYDRATABLE_ROLES.has(wu.role as PlatformRole)) continue;
    const role = wu.role as PlatformRole;

    if (wu.activationStatus !== 'active') continue;

    const universityId = typeof wu.universityId === 'string' ? wu.universityId.trim() : '';
    if (!universityId) continue;

    const wsStatus: 'active' | 'suspended' = wu.status === 'suspended' ? 'suspended' : 'active';
    const uid =
      typeof wu.uid === 'string' && wu.uid.trim()
        ? wu.uid.trim()
        : `usr_${role === 'university_admin' ? 'ua' : role === 'teacher' ? 'teacher' : 'st'}_${Buffer.from(cleanEmail)
            .toString('hex')
            .slice(0, 10)}`;
    const displayName =
      typeof wu.displayName === 'string' && wu.displayName.trim()
        ? wu.displayName.trim().slice(0, 120)
        : cleanEmail.split('@')[0];

    const existing = params.accounts.get(cleanEmail);
    const storedPwHash = typeof wu.passwordHash === 'string' ? wu.passwordHash : existing?.passwordHash || '';
    if (!existing) {
      const priorKey = emailByUid.get(uid);
      const priorAcct = priorKey ? params.accounts.get(priorKey) : undefined;
      if (priorKey && priorAcct && priorKey.trim().toLowerCase() !== cleanEmail) {
        // Safe in-place migration: remove old email key and preserve passwordHash & privileges
        params.accounts.delete(priorKey);
        const migratedAcct: HydratedAuthAccount = {
          ...priorAcct,
          uid,
          email: cleanEmail,
          displayName,
          role,
          universityId,
          passwordHash: storedPwHash || priorAcct.passwordHash || '',
          status: wsStatus,
          activationStatus: 'active',
          ...(typeof wu.isInitialUniversityAdmin === 'boolean'
            ? { isInitialUniversityAdmin: wu.isInitialUniversityAdmin }
            : {}),
        };
        params.accounts.set(cleanEmail, migratedAcct);
        emailByUid.set(uid, cleanEmail);
        syncedStatusEmails.push(cleanEmail);
        migratedEmails.push({ oldEmail: priorKey.trim().toLowerCase(), newEmail: cleanEmail, uid });
        continue;
      }

      const nextAcct: HydratedAuthAccount = {
        uid,
        email: cleanEmail,
        displayName,
        role,
        universityId,
        passwordHash: storedPwHash,
        status: wsStatus,
        activationStatus: 'active',
        ...(typeof wu.isInitialUniversityAdmin === 'boolean'
          ? { isInitialUniversityAdmin: wu.isInitialUniversityAdmin }
          : {}),
      };
      params.accounts.set(cleanEmail, nextAcct);
      emailByUid.set(uid, cleanEmail);
      hydratedEmails.push(cleanEmail);
      continue;
    }

    if (!existing.passwordHash && storedPwHash) {
      existing.passwordHash = storedPwHash;
    }
    if (existing.role === role && existing.activationStatus === 'pending') {
      existing.activationStatus = 'active';
      existing.status = wsStatus;
      if (!existing.uid && uid) existing.uid = uid;
      if (!existing.passwordHash && storedPwHash) existing.passwordHash = storedPwHash;
      hydratedEmails.push(cleanEmail);
    } else if (existing.activationStatus === 'active') {
      let updated = false;
      if (existing.status !== wsStatus) {
        existing.status = wsStatus;
        updated = true;
      }
      if (typeof wu.displayName === 'string' && wu.displayName.trim() && existing.displayName !== displayName) {
        existing.displayName = displayName;
        updated = true;
      }
      if (updated) {
        syncedStatusEmails.push(cleanEmail);
      }
    }
  }

  return { hydratedEmails, syncedStatusEmails, migratedEmails };
}

export interface RedeemedActivationLike {
  uid: string;
  email: string;
  displayName?: string;
  universityId: string;
  usedAtMs?: number | null;
  revoked?: boolean;
}

export interface RedeemedInvitationLike {
  email: string;
  displayName?: string;
  role: string;
  universityId: string;
  usedAtMs?: number | null;
  revoked?: boolean;
}

export function recoverActivatedAccountFromStores(params: {
  email: string;
  superAdminEmail: string;
  accounts: Map<string, HydratedAuthAccount>;
  workspaceUsers: ExtendedWorkspaceUserLike[];
  fallbackUniversityId?: string;
  studentActivation?: RedeemedActivationLike;
  adminActivation?: RedeemedActivationLike;
  invitations?: Iterable<RedeemedInvitationLike>;
}): { account: HydratedAuthAccount | null; recovered: boolean } {
  const cleanEmail = params.email.trim().toLowerCase();
  if (!cleanEmail || cleanEmail === params.superAdminEmail.trim().toLowerCase()) {
    return { account: null, recovered: false };
  }

  const existing = params.accounts.get(cleanEmail);
  if (existing) {
    return { account: existing, recovered: false };
  }

  const wsUser = params.workspaceUsers.find(
    (u) => typeof u.email === 'string' && u.email.trim().toLowerCase() === cleanEmail
  );
  if (
    wsUser &&
    wsUser.activationStatus === 'active' &&
    typeof wsUser.role === 'string' &&
    HYDRATABLE_ROLES.has(wsUser.role as PlatformRole)
  ) {
    const role = wsUser.role as PlatformRole;
    const universityId =
      (typeof wsUser.universityId === 'string' && wsUser.universityId.trim()
        ? wsUser.universityId.trim()
        : (params.fallbackUniversityId || '').trim()) || 'uni_default';
    const uid =
      typeof wsUser.uid === 'string' && wsUser.uid.trim() ? wsUser.uid.trim() : `usr_${role}_${Date.now()}`;
    const displayName =
      typeof wsUser.displayName === 'string' && wsUser.displayName.trim()
        ? wsUser.displayName.trim()
        : cleanEmail.split('@')[0];
    const passwordHash = typeof wsUser.passwordHash === 'string' ? wsUser.passwordHash : '';
    const status: 'active' | 'suspended' = wsUser.status === 'suspended' ? 'suspended' : 'active';

    const createdAcct: HydratedAuthAccount = {
      uid,
      email: cleanEmail,
      displayName,
      role,
      universityId,
      passwordHash,
      status,
      activationStatus: 'active',
      ...(typeof wsUser.isInitialUniversityAdmin === 'boolean'
        ? { isInitialUniversityAdmin: wsUser.isInitialUniversityAdmin }
        : {}),
    };
    params.accounts.set(cleanEmail, createdAcct);
    return { account: createdAcct, recovered: true };
  }

  const stAct = params.studentActivation;
  if (stAct && Boolean(stAct.usedAtMs) && !stAct.revoked) {
    const createdAcct: HydratedAuthAccount = {
      uid: stAct.uid,
      email: cleanEmail,
      displayName: stAct.displayName || cleanEmail.split('@')[0],
      role: 'student',
      universityId: stAct.universityId,
      passwordHash: '',
      status: 'active',
      activationStatus: 'active',
    };
    params.accounts.set(cleanEmail, createdAcct);
    return { account: createdAcct, recovered: true };
  }

  const admAct = params.adminActivation;
  if (admAct && Boolean(admAct.usedAtMs) && !admAct.revoked) {
    const createdAcct: HydratedAuthAccount = {
      uid: admAct.uid,
      email: cleanEmail,
      displayName: admAct.displayName || cleanEmail.split('@')[0],
      role: 'university_admin',
      universityId: admAct.universityId,
      passwordHash: '',
      status: 'active',
      activationStatus: 'active',
    };
    params.accounts.set(cleanEmail, createdAcct);
    return { account: createdAcct, recovered: true };
  }

  if (params.invitations) {
    for (const invMatch of params.invitations) {
      if (
        invMatch.email.trim().toLowerCase() === cleanEmail &&
        Boolean(invMatch.usedAtMs) &&
        !invMatch.revoked
      ) {
        const role: PlatformRole = invMatch.role === 'university_admin' ? 'university_admin' : 'teacher';
        const createdAcct: HydratedAuthAccount = {
          uid: `usr_${role}_${Date.now()}`,
          email: cleanEmail,
          displayName: invMatch.displayName || cleanEmail.split('@')[0],
          role,
          universityId: invMatch.universityId,
          passwordHash: '',
          status: 'active',
          activationStatus: 'active',
        };
        params.accounts.set(cleanEmail, createdAcct);
        return { account: createdAcct, recovered: true };
      }
    }
  }

  return { account: null, recovered: false };
}

export interface ActivationProfileExtras {
  departmentId?: string;
  allowedDepartmentIds?: string[];
  designation?: string;
  academicId?: string;
  assignedCourseIds?: string[];
}

export function upsertWorkspaceUserActivation(params: {
  workspaceUsers: AnyRecord[];
  account: HydratedAuthAccount;
  lastLogin?: string;
  extras?: ActivationProfileExtras;
}): { changed: boolean } {
  const cleanEmail = params.account.email.trim().toLowerCase();
  if (!cleanEmail) return { changed: false };

  const extras = params.extras || {};
  const cleanAssignedCourses = Array.isArray(extras.assignedCourseIds)
    ? Array.from(new Set(extras.assignedCourseIds.filter((id): id is string => typeof id === 'string' && Boolean(id.trim()))))
    : undefined;
  const cleanAllowedDepts = Array.isArray(extras.allowedDepartmentIds)
    ? Array.from(new Set(extras.allowedDepartmentIds.filter((id): id is string => typeof id === 'string' && Boolean(id.trim()))))
    : undefined;

  const idx = params.workspaceUsers.findIndex((u) => {
    const uEmail = typeof u.email === 'string' ? u.email.trim().toLowerCase() : '';
    const uUid = typeof u.uid === 'string' ? u.uid.trim() : '';
    return uEmail === cleanEmail || (params.account.uid && uUid === params.account.uid);
  });

  if (idx >= 0) {
    const existing = params.workspaceUsers[idx];
    const existingCourses = Array.isArray(existing.assignedCourseIds)
      ? existing.assignedCourseIds.filter((id): id is string => typeof id === 'string' && Boolean(id.trim()))
      : [];
    const mergedCourses =
      cleanAssignedCourses && cleanAssignedCourses.length > 0
        ? Array.from(new Set([...existingCourses, ...cleanAssignedCourses]))
        : existing.assignedCourseIds;
    const existingAllowedDepts = Array.isArray(existing.allowedDepartmentIds)
      ? existing.allowedDepartmentIds.filter((id): id is string => typeof id === 'string' && Boolean(id.trim()))
      : [];
    const mergedAllowedDepts =
      cleanAllowedDepts && cleanAllowedDepts.length > 0
        ? Array.from(new Set([...existingAllowedDepts, ...cleanAllowedDepts]))
        : existing.allowedDepartmentIds;

    const next: AnyRecord = {
      ...existing,
      uid: params.account.uid,
      email: cleanEmail,
      displayName: params.account.displayName || existing.displayName || cleanEmail,
      role: params.account.role,
      universityId: params.account.universityId,
      status: params.account.status,
      activationStatus: params.account.activationStatus,
      passwordHash: params.account.passwordHash || existing.passwordHash || '',
      ...(extras.departmentId && !existing.departmentId ? { departmentId: extras.departmentId } : {}),
      ...(mergedAllowedDepts ? { allowedDepartmentIds: mergedAllowedDepts } : {}),
      ...(extras.designation && !existing.designation ? { designation: extras.designation } : {}),
      ...(extras.academicId && !existing.academicId ? { academicId: extras.academicId } : {}),
      ...(mergedCourses ? { assignedCourseIds: mergedCourses } : {}),
      ...(params.lastLogin ? { lastLogin: params.lastLogin } : {}),
    };
    if (JSON.stringify(existing) === JSON.stringify(next)) {
      return { changed: false };
    }
    params.workspaceUsers[idx] = next;
    return { changed: true };
  }

  params.workspaceUsers.unshift({
    uid: params.account.uid,
    email: cleanEmail,
    displayName: params.account.displayName || cleanEmail,
    role: params.account.role,
    universityId: params.account.universityId,
    passwordHash: params.account.passwordHash || '',
    ...(extras.departmentId ? { departmentId: extras.departmentId } : {}),
    ...(cleanAllowedDepts && cleanAllowedDepts.length > 0 ? { allowedDepartmentIds: cleanAllowedDepts } : {}),
    ...(extras.designation ? { designation: extras.designation } : {}),
    ...(extras.academicId ? { academicId: extras.academicId } : {}),
    status: params.account.status,
    activationStatus: params.account.activationStatus,
    assignedCourseIds: cleanAssignedCourses || [],
    createdAt: new Date().toISOString().slice(0, 10),
    ...(params.lastLogin ? { lastLogin: params.lastLogin } : {}),
  });
  return { changed: true };
}

export function saveSecureJsonFile(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data), { encoding: 'utf8', mode: 0o600 });
  fs.chmodSync(tmpPath, 0o600);
  fs.renameSync(tmpPath, filePath);
}

export function readSecureJsonWithFallback(
  primaryPath: string,
  fallbackPath: string
): { raw: unknown | null; source: 'primary' | 'fallback' | 'none' } {
  for (const [candidate, label] of [
    [primaryPath, 'primary'],
    [fallbackPath, 'fallback'],
  ] as const) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        return { raw: parsed, source: label };
      }
    } catch {
      // Ignore corrupt/unreadable file and try next candidate
    }
  }
  return { raw: null, source: 'none' };
}
