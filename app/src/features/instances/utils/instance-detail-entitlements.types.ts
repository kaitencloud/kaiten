import type {
  Entitlement,
  EntitlementUsage,
  UsageResources,
} from '@/api-client';
import type { InstanceCombinedSource } from './combined-usage';
import type { ServedProvenance } from './entitlement-provenance.utils';

export type InstanceEntitlementGroup = {
  id: string;
  name: string;
  slug: string;
};

export type InstanceEntitlementGroupOption = {
  label: string;
  value: string;
};

export type InstanceEntitlementRow = {
  entitlementId: string;
  entitlementGroups: InstanceEntitlementGroup[];
  entitlementIcon?: string | null;
  entitlementName: string;
  entitlementSlug: string | null;
  entitlementType: 'NUMBER' | 'BOOLEAN' | 'CONFIG';
  // Keep the catalogue's original type for labels; numeric-family grants are
  // normalized to NUMBER in entitlementType for usage, status and history.
  catalogueEntitlementType?: NonNullable<Entitlement['type']> | null;
  warningThresholdPercent?: Entitlement['warningThresholdPercent'] | null;
  aggregationMethod?: Entitlement['aggregationMethod'] | null;
  unitSingular?: string | null;
  unitPlural?: string | null;
  value: number;
  // Bounds of the usage window this value belongs to; both absent for a
  // lifetime counter. Start is inclusive, end exclusive.
  currentPeriodStart?: string | null;
  currentPeriodEnd?: string | null;
  threshold: number | null;
  // Enforcement for this grant, derived from its own numeric value: -1 when
  // the value is unlimited, 0 for a hard limit, a positive percentage for a
  // soft limit the API still accepts usage above `threshold` for. Null for
  // the non-numeric grants that have no cap to exceed.
  limitCapExceededOveragePercent: number | null;
  enabled: boolean | null;
  // Where the effective value comes from: the license grants it (the add-ons and
  // the vouchers of the instance may change it), or only its add-ons do. Rows built
  // without a usage behind them come from the license.
  source?: EntitlementUsage['source'];
  // What the license, the add-ons and the vouchers each contribute to the effective
  // value, as the API sends it. Absent when the API sent none.
  provenance?: ServedProvenance | null;
  // Where the usage of a counter comes from. A combined one is the weighted sum of its
  // sources, computed when it is read: nothing is reported on it, it is granted by no
  // license, and nothing is enforced on it.
  usageSource?: Entitlement['usageSource'] | null;
  // What each source of a combined row contributes, before its weight, as the API sends it.
  sources?: InstanceCombinedSource[] | null;
  // Only on an entitlement that counts per resource (limitScope RESOURCE): its `value` is then
  // its highest counter, and this says how many resources hold a counter and how many are at
  // the limit. The API sends it for those alone, so that its presence tells them apart.
  resources?: UsageResources | null;
};
