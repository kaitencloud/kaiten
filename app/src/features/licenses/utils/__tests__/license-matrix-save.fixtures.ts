import type { License } from '@/api-client';
import type { MatrixGrant } from '../../queries/license-matrix-query-options';
import type { MatrixEdit } from '../../store/license-matrix-buffer-store';
import type { MatrixEditValue } from '../license-matrix-edit.utils';
import {
  grantMapOf,
  grantOfValue,
  type MatrixCatalogue,
} from '../license-matrix-grants.utils';
import type { MatrixVersionState } from '../license-matrix-save.utils';

// A small world for the save's tests: Pro v1 published, its draft v2, and a
// catalogue of a number, a boolean, a configuration and an AI credit.

export const catalogue: MatrixCatalogue = new Map([
  [
    'seats',
    { limitScope: 'INSTANCE', type: 'NUMBER', usageSource: 'CALCULATED_USAGE' },
  ],
  [
    'sso',
    {
      limitScope: 'INSTANCE',
      type: 'BOOLEAN',
      usageSource: 'CALCULATED_USAGE',
    },
  ],
  [
    'branding',
    { limitScope: 'INSTANCE', type: 'CONFIG', usageSource: 'CALCULATED_USAGE' },
  ],
  [
    'credits',
    {
      limitScope: 'INSTANCE',
      type: 'NUMBER_AI_CREDIT',
      usageSource: 'CALCULATED_USAGE',
    },
  ],
] as const);

export const limit = (value: number, overagePercent = 0): MatrixEditValue => ({
  kind: 'limit',
  limit: value,
  overagePercent,
  perResource: false,
});
export const included: MatrixEditValue = { kind: 'included' };
export const notIncluded: MatrixEditValue = { kind: 'notIncluded' };

export const grant = (slug: string, value: MatrixEditValue): MatrixGrant =>
  grantOfValue(slug, value)!;

/** A `BOOLEAN` granted at `false`: it reads "not included". */
export const falseGrant = (slug: string): MatrixGrant => ({
  entitlementSlug: slug,
  limitCapExceededOveragePercent: null,
  unlimited: false,
  value: { type: 'boolean', value: false },
});

export const license = (
  slug: string,
  version: string,
  lifecycleState: License['lifecycleState'],
): License =>
  ({
    description: `Pro v${version}`,
    familyId: 'family-pro',
    id: `id-${slug}`,
    isDefault: false,
    lifecycleState,
    name: 'Pro',
    pricingType: 'PAID',
    slug,
    trialPeriodDays: 14,
    type: 'PAID',
    version,
  }) as License;

export const version = (
  slug: string,
  number: string,
  lifecycleState: License['lifecycleState'],
  grants: MatrixGrant[],
): MatrixVersionState => ({
  grants: grantMapOf(grants),
  license: license(slug, number, lifecycleState),
  notes: new Map(),
});

export const edit = (
  versionSlug: string,
  entitlementSlug: string,
  before: MatrixEditValue,
  after: MatrixEditValue,
): MatrixEdit => ({
  after,
  before,
  destination: versionSlug === 'pro' ? 'newDraft' : 'version',
  entitlementSlug,
  familyKey: 'pro',
  versionSlug,
});
