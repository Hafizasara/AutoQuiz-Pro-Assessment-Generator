export type PlanTier = 'plan_management' | 'plan_study_hub' | 'plan_all_inclusive' | 'plan_custom';
export type SubStatus = 'active' | 'expiring_soon' | 'expired' | 'suspended';

export interface CustomPlanLimits {
  maxTeachers?: number;
  maxStudents?: number;
  dailyAiRunsLimit?: number;
  includesStudyHub?: boolean;
  includesTeacherAISuite?: boolean;
  priceAmount?: number;
}

export interface TenantEntitlement {
  planId: PlanTier;
  status: SubStatus;
  customLimits?: CustomPlanLimits;
}

const VALID_PLAN_TIERS = new Set<PlanTier>([
  'plan_management',
  'plan_study_hub',
  'plan_all_inclusive',
  'plan_custom',
]);

const VALID_SUB_STATUSES = new Set<SubStatus>([
  'active',
  'expiring_soon',
  'expired',
  'suspended',
]);

export function extractEntitlementFromUniversityRecord(
  raw: unknown
): { universityId: string; entitlement: TenantEntitlement } | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const id = typeof rec.id === 'string' ? rec.id.trim() : '';
  const tier = typeof rec.subscriptionTier === 'string' ? rec.subscriptionTier.trim() : '';
  if (!id || !VALID_PLAN_TIERS.has(tier as PlanTier)) return null;

  const uniStatus = typeof rec.status === 'string' ? rec.status.trim() : '';
  if (uniStatus === 'pending') {
    return null;
  }

  const rawSubStatus = typeof rec.subscriptionStatus === 'string' ? rec.subscriptionStatus.trim() : 'active';
  let status: SubStatus = VALID_SUB_STATUSES.has(rawSubStatus as SubStatus)
    ? (rawSubStatus as SubStatus)
    : 'active';
  if (uniStatus === 'suspended') {
    status = 'suspended';
  }

  let customLimits: CustomPlanLimits | undefined;
  if (tier === 'plan_custom' && rec.customPlanConfig && typeof rec.customPlanConfig === 'object' && !Array.isArray(rec.customPlanConfig)) {
    const cfg = rec.customPlanConfig as Record<string, unknown>;
    customLimits = {
      ...(typeof cfg.maxTeachers === 'number' && Number.isFinite(cfg.maxTeachers) ? { maxTeachers: Math.round(cfg.maxTeachers) } : {}),
      ...(typeof cfg.maxStudents === 'number' && Number.isFinite(cfg.maxStudents) ? { maxStudents: Math.round(cfg.maxStudents) } : {}),
      ...(typeof cfg.dailyAiRunsLimit === 'number' && Number.isFinite(cfg.dailyAiRunsLimit)
        ? { dailyAiRunsLimit: Math.round(cfg.dailyAiRunsLimit) }
        : {}),
      ...(typeof cfg.includesStudyHub === 'boolean' ? { includesStudyHub: cfg.includesStudyHub } : {}),
      ...(typeof cfg.includesTeacherAISuite === 'boolean' ? { includesTeacherAISuite: cfg.includesTeacherAISuite } : {}),
      ...(typeof cfg.priceAmount === 'number' && Number.isFinite(cfg.priceAmount) ? { priceAmount: Math.round(cfg.priceAmount) } : {}),
    };
  }

  return {
    universityId: id,
    entitlement: {
      planId: tier as PlanTier,
      status,
      ...(customLimits ? { customLimits } : {}),
    },
  };
}

export function hydrateTenantPlansFromWorkspace(
  store: Map<string, TenantEntitlement>,
  universities: unknown[]
): number {
  if (!Array.isArray(universities)) return 0;
  let hydrated = 0;
  for (const item of universities) {
    const extracted = extractEntitlementFromUniversityRecord(item);
    if (!extracted) continue;
    store.set(extracted.universityId, extracted.entitlement);
    hydrated += 1;
  }
  return hydrated;
}

export function resolveTenantEntitlement(
  universityId: string,
  store: Map<string, TenantEntitlement>,
  universities: unknown[]
): TenantEntitlement | undefined {
  const existing = store.get(universityId);
  if (existing) return existing;
  if (!Array.isArray(universities)) return undefined;
  const match = universities.find(
    (u) => u && typeof u === 'object' && typeof (u as Record<string, unknown>).id === 'string' &&
      ((u as Record<string, unknown>).id as string).trim() === universityId
  );
  if (!match) return undefined;
  const extracted = extractEntitlementFromUniversityRecord(match);
  if (!extracted) return undefined;
  store.set(extracted.universityId, extracted.entitlement);
  return extracted.entitlement;
}
