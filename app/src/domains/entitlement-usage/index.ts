// What an entitlement's usage counter means -- the window it is scoped to, the
// ceiling it is measured against, and where it stands against that ceiling.
// Business rules rather than infrastructure, shared by the dashboard,
// instances, entitlements and licenses features -- hence a domain and not
// lib/. Keep imports to this module going through this barrel (module public
// API), never via subpaths.
export {
  getUsageOutlook,
  projectUsage,
  MIN_ELAPSED_MS,
  type UsageProjectionInput,
  type UsageProjection,
  type UsageCrossing,
  type UsageOutlook,
  type NoUsageProjectionReason,
} from './usage-projection';
export {
  formatUsageOutlook,
  type UsageOutlookTextOptions,
} from './usage-outlook-text';
export { UsageMeter } from './components/usage-meter';
export { UsageStatusBadge } from './components/usage-status-badge';
export {
  canonicalWeight,
  type CombinedGrant,
  combineGrants,
  haveSameSources,
  isCombinedEntitlement,
  isEligibleSource,
  isGrantableEntitlement,
  isSameUsageWindow,
  sharedWindow,
  type UsageWindow,
} from './combined-entitlements';
export {
  getHighestAcceptedUsage,
  getLicenseEntitlementOveragePercent,
  getMaximumAllowedUsage,
  getUsagePercentage,
  getUsageRatio,
  isHardLimit,
  isSoftLimit,
  isUnlimitedThreshold,
  resolveLimitCapExceededOveragePercent,
  UNLIMITED_OVERAGE_PERCENT,
  UNLIMITED_THRESHOLD,
  warningBoundary,
} from './entitlement-enforcement';
export {
  getUsageScope,
  isPeriodicEntitlement,
  type UsageScope,
} from './entitlement-usage-scope';
export {
  getUsageStatus,
  getUsageStatusTone,
  isUsageAtRisk,
  type UsageStatus,
} from './entitlement-usage-status';
