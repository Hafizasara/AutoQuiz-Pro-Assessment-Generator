import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractEntitlementFromUniversityRecord,
  hydrateTenantPlansFromWorkspace,
  resolveTenantEntitlement,
  type TenantEntitlement,
} from './tenantEntitlements.js';

test('resolves active subscription from workspace universities after server restart clears in-memory map', () => {
  const store = new Map<string, TenantEntitlement>();
  const universities = [
    {
      id: 'uni_ptut_5ltd',
      name: 'Punjab Tianjin University of Technology',
      code: 'PTUT',
      status: 'active',
      subscriptionTier: 'plan_all_inclusive',
      subscriptionStatus: 'active',
    },
  ];

  const ent = resolveTenantEntitlement('uni_ptut_5ltd', store, universities);
  assert.ok(ent);
  assert.equal(ent.planId, 'plan_all_inclusive');
  assert.equal(ent.status, 'active');
  assert.equal(store.get('uni_ptut_5ltd')?.planId, 'plan_all_inclusive');
});

test('marks suspended institution as suspended even if subscriptionStatus says active', () => {
  const extracted = extractEntitlementFromUniversityRecord({
    id: 'uni_susp',
    status: 'suspended',
    subscriptionTier: 'plan_all_inclusive',
    subscriptionStatus: 'active',
  });
  assert.ok(extracted);
  assert.equal(extracted.entitlement.status, 'suspended');
});

test('hydrates custom plan limits and skips pending institutions', () => {
  const store = new Map<string, TenantEntitlement>();
  const count = hydrateTenantPlansFromWorkspace(store, [
    {
      id: 'uni_pending',
      status: 'pending',
      subscriptionTier: 'plan_all_inclusive',
      subscriptionStatus: 'active',
    },
    {
      id: 'uni_custom',
      status: 'active',
      subscriptionTier: 'plan_custom',
      subscriptionStatus: 'expiring_soon',
      customPlanConfig: {
        maxTeachers: 120,
        maxStudents: 4000,
        dailyAiRunsLimit: 5000,
        includesStudyHub: true,
        includesTeacherAISuite: true,
        priceAmount: 799,
      },
    },
  ]);
  assert.equal(count, 1);
  assert.equal(store.get('uni_pending'), undefined);
  assert.equal(store.get('uni_custom')?.customLimits?.priceAmount, 799);
  assert.equal(store.get('uni_custom')?.status, 'expiring_soon');
});
