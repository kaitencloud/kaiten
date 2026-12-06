import type { TFunction } from 'i18next';
import type {
  BillingHealth,
  DashboardMeter,
  DashboardSummary,
} from '@/api-client';

/** Echoes the key, and the options it was given, so a test reads both. */
export const t = ((key: string, options?: Record<string, unknown>) =>
  options ? `${key} ${JSON.stringify(options)}` : key) as unknown as TFunction;

/** A check that found nothing. */
export const none = { count: 0, items: [] };

/** A meter at a limit, with the fields a test does not care about filled in. */
export function meter(overrides: Partial<DashboardMeter> = {}): DashboardMeter {
  return {
    aboveWarning: true,
    allowancePercent: 0,
    customerName: 'Acme',
    customerSlug: 'acme',
    entitlementName: 'Seats',
    entitlementSlug: 'seats',
    granted: 20,
    hardLimit: true,
    instanceName: 'Acme prod',
    instanceSlug: 'acme-prod',
    licenseName: 'Pro',
    licenseState: 'PUBLISHED',
    limitReached: true,
    maxAllowed: 20,
    ratio: 1,
    unit: null,
    used: 20,
    ...overrides,
  } as DashboardMeter;
}

/** A summary whose every check is quiet; a test overrides the one it is about. */
export function summaryWith(
  attention: Partial<Record<string, unknown>> = {},
  range: Partial<DashboardSummary['range']> = {},
): DashboardSummary {
  return {
    range: {
      range: '30d',
      days: 30,
      usageHistoryDays: 30,
      auditTrailDays: 30,
      ...range,
    },
    licenses: { ending: { items: [] } },
    attention: {
      archivedVersions: none,
      checked: [],
      instancesNotHealthy: none,
      licensesEnding30d: none,
      limitsReached: none,
      nearThreshold: none,
      rejectedReports24h: none,
      silentInstances: none,
      tokensExpiring30d: none,
      zonesBehind: none,
      ...attention,
    },
  } as unknown as DashboardSummary;
}

/** Billing health with nothing wrong, and one thing wrong at a time. */
export function health(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    heldInvoices: { count: 0 },
    overdueInvoices: 0,
    pastDueSubscriptions: 0,
    pushFailures: { count: 0 },
    ...overrides,
  } as unknown as BillingHealth;
}
