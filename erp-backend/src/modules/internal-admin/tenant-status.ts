import { SubStatus } from '../entitlements/subscription-access';

export type TenantStatus = 'pending' | 'active' | 'suspended';
export const TENANT_STATUSES: TenantStatus[] = [
  'pending',
  'active',
  'suspended',
];

/**
 * Caixa → contract status. Signup creates the tenant inactive with an Essencial "trial" whose
 * trialEndsAt is null (EntitlementsService.startOnEssencial); approval sets isActive and, with a plan,
 * starts the trial clock. So: inactive and never activated (no sub, or trial without end) = pending;
 * any other inactive tenant = suspended.
 * Keep in sync with TENANT_STATUS_SQL below (same rule, used for filters and counts).
 */
export function caixaTenantStatus(
  isActive: boolean,
  sub: { status: SubStatus; trialEndsAt: string | null } | null,
): TenantStatus {
  if (isActive) return 'active';
  if (!sub || (sub.status === 'trial' && sub.trialEndsAt === null))
    return 'pending';
  return 'suspended';
}

/** SQL twin of caixaTenantStatus over `tenants t LEFT JOIN tenant_subscriptions s`. */
export const TENANT_STATUS_SQL = `CASE
  WHEN t."isActive" THEN 'active'
  WHEN s."tenantId" IS NULL OR (s.status = 'trial' AND s."trialEndsAt" IS NULL) THEN 'pending'
  ELSE 'suspended' END`;
