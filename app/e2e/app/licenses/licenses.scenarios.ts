import type { Entitlement, License } from '@/api-client';
import {
  buildEntitlement,
  buildGrant,
  buildLicense,
  buildPrice,
} from '../_support/fixtures';
import { LicenseAppModel } from '../_support/model/license-app-model';

const starterVersion = (
  version: number,
  versionName: string,
  lifecycleState: License['lifecycleState'],
  isDefault = false,
) =>
  buildLicense({
    createdAt: `2026-02-0${version}T09:00:00.000Z`,
    description: `Starter plan, ${versionName} release`,
    familyId: 'family-starter',
    id: `license-starter-v${version}`,
    isDefault,
    lifecycleState,
    name: 'Starter',
    // A family takes the slug of the version that opened it, and later
    // versions are slugged after the family.
    slug: version === 1 ? 'starter' : `starter-v${version}`,
    type: 'PAID',
    version: String(version),
    versionName,
  });

/**
 * One family carrying the whole lifecycle: v1 withdrawn, v2 the published
 * default, v3 published, and v4 still being prepared.
 */
export function createLicenseCatalogModel() {
  return new LicenseAppModel({
    licenses: [
      starterVersion(1, 'Legacy', 'ARCHIVED'),
      starterVersion(2, 'GA', 'PUBLISHED', true),
      starterVersion(3, 'Spring', 'PUBLISHED'),
      starterVersion(4, 'Next', 'DRAFT'),
    ],
  });
}

/**
 * The same family, sold: listed in the public catalog and priced PAID, with no
 * fallback, so that publishing its draft is warned about.
 */
export function createPublicPaidCatalogModel() {
  return new LicenseAppModel({
    licenses: [
      starterVersion(1, 'Legacy', 'ARCHIVED'),
      starterVersion(2, 'GA', 'PUBLISHED', true),
      starterVersion(3, 'Spring', 'PUBLISHED'),
      starterVersion(4, 'Next', 'DRAFT'),
    ].map((license) => ({ ...license, pricingType: 'PAID' as const })),
    publicFamilyIds: ['family-starter'],
  });
}

/**
 * A family whose version names end in a number, so the version form suggests
 * the next one ("Starter v3") and comes complete without any edit.
 */
export function createNumberedLicenseFamilyModel() {
  return new LicenseAppModel({
    licenses: [
      starterVersion(1, 'Starter v1', 'PUBLISHED', true),
      starterVersion(2, 'Starter v2', 'PUBLISHED'),
    ],
  });
}

// --- Priced versions ------------------------------------------------------

/**
 * The catalogue the pricing of a version reads: flows a price may meter
 * (traces, requests, credits), a stock (seats), a counter nothing can rate
 * (latency, which is averaged), and the flag and the configuration a version
 * also grants.
 */
const traces = buildEntitlement({
  aggregationMethod: 'SUM',
  name: 'Traces',
  resetPeriod: 'MONTH',
  saleUnit: { factor: 100_000, label: '100,000 traces' },
  slug: 'traces',
  unit: { plural: 'traces', singular: 'trace' },
});
const requests = buildEntitlement({
  aggregationMethod: 'COUNT',
  name: 'Requests',
  resetPeriod: 'DAY',
  saleUnit: { factor: 1_000, label: '1k requests' },
  slug: 'requests',
  unit: { plural: 'requests', singular: 'request' },
});
const seats = buildEntitlement({
  aggregationMethod: 'SUM',
  name: 'Seats',
  slug: 'seats',
  unit: { plural: 'seats', singular: 'seat' },
});
const latency = buildEntitlement({
  aggregationMethod: 'AVERAGE',
  name: 'Latency',
  resetPeriod: 'MONTH',
  slug: 'latency',
});
const credits = buildEntitlement({
  aggregationMethod: 'SUM',
  name: 'Credits',
  resetPeriod: 'MONTH',
  saleUnit: { factor: 1_000_000, label: '1M credits' },
  slug: 'credits',
  // Generic pricing/copy scenarios stay ordinary while the AI rollout is off.
  type: 'NUMBER',
  unit: { plural: 'credits', singular: 'credit' },
});
const sso = buildEntitlement({
  name: 'Single sign-on',
  slug: 'sso',
  type: 'BOOLEAN',
});
const theme = buildEntitlement({
  name: 'Theme',
  slug: 'theme',
  type: 'CONFIG',
});

const PRICING_CATALOGUE = [
  traces,
  requests,
  seats,
  latency,
  credits,
  sso,
  theme,
];

const proVersion = (
  version: number,
  versionName: string,
  lifecycleState: License['lifecycleState'],
  isDefault = false,
): License => ({
  ...buildLicense({
    createdAt: `2026-02-0${version}T09:00:00.000Z`,
    description: `Pro plan, ${versionName}`,
    familyId: 'family-pro',
    id: `license-pro-v${version}`,
    isDefault,
    lifecycleState,
    name: 'Pro',
    // A family takes the slug of the version that opened it, and later
    // versions are slugged after the family.
    slug: version === 1 ? 'pro' : `pro-v${version}`,
    type: 'PAID',
    version: String(version),
    versionName,
  }),
  pricingType: 'PAID',
  requiresPaymentMethod: false,
  trialPeriodDays: 14,
});

const PRO_V2 = proVersion(2, 'Pro 2026', 'PUBLISHED', true);
const PRO_V4 = proVersion(4, 'Pro 2027', 'DRAFT');

// The grants of the published version: the allowance traces are billed above
// (100,000 at 100%, so up to 200,000), a hard limit (requests) and an unlimited
// grant (credits), which an overage price can never bill.
const PRO_V2_GRANTS = [
  buildGrant({
    entitlement: traces,
    license: PRO_V2,
    overagePercent: 100,
    value: 100_000,
  }),
  buildGrant({
    entitlement: requests,
    license: PRO_V2,
    overagePercent: 0,
    value: 1_000,
  }),
  buildGrant({ entitlement: credits, license: PRO_V2, value: -1 }),
  buildGrant({
    entitlement: seats,
    license: PRO_V2,
    overagePercent: 0,
    value: 10,
  }),
  buildGrant({ entitlement: sso, license: PRO_V2, value: true }),
];

// What the draft grants: one of every kind of entitlement, so that the picker
// of the price editor has something to leave out, to list and to disable.
const PRO_V4_GRANTS = [
  buildGrant({
    entitlement: traces,
    license: PRO_V4,
    overagePercent: 100,
    value: 100_000,
  }),
  buildGrant({
    entitlement: requests,
    license: PRO_V4,
    overagePercent: 0,
    value: 1_000,
  }),
  buildGrant({
    entitlement: seats,
    license: PRO_V4,
    overagePercent: 0,
    value: 10,
  }),
  buildGrant({
    entitlement: latency,
    license: PRO_V4,
    overagePercent: 0,
    value: 500,
  }),
  buildGrant({ entitlement: credits, license: PRO_V4, value: -1 }),
  buildGrant({ entitlement: sso, license: PRO_V4, value: true }),
  buildGrant({
    entitlement: theme,
    license: PRO_V4,
    value: { palette: 'dark' },
  }),
];

// Display order 1 twice and an id after the base's: a deprecated annual price
// that sorts between the base and the overage, as the API orders them.
const PRO_V2_PRICES = [
  buildPrice({
    billingPeriod: 'MONTHLY',
    displayLabel: 'Pro, monthly',
    displayOrder: 1,
    id: 'price-1-base',
    isDefault: true,
    unitAmountDecimal: '2900',
  }),
  buildPrice({
    billingModel: 'OVERAGE',
    displayLabel: 'Traces, overage',
    displayOrder: 2,
    id: 'price-2-over',
    metered: {
      entitlementSlug: 'traces',
      saleUnitFactor: '100000',
      saleUnitPlural: '100,000 traces',
      saleUnitSingular: '100,000 traces',
    },
    unitAmountDecimal: '800',
  }),
  buildPrice({
    billingPeriod: 'ANNUAL',
    deprecatedAt: '2026-02-20T09:00:00.000Z',
    displayLabel: 'Pro, annual',
    displayOrder: 1,
    id: 'price-3-annual',
    status: 'DEPRECATED',
    unitAmountDecimal: '29000',
  }),
];

const pricedCatalog = (options: { billed?: boolean } = {}) =>
  new LicenseAppModel({
    billedVersions: options.billed ? ['pro-v2'] : [],
    entitlements: PRICING_CATALOGUE,
    grants: [...PRO_V2_GRANTS, ...PRO_V4_GRANTS],
    licenses: [proVersion(1, 'Pro 2025', 'ARCHIVED'), PRO_V2, PRO_V4],
    prices: { 'pro-v2': PRO_V2_PRICES },
  });

/**
 * The pro family: v2 on sale with a monthly base, an overage on traces and a
 * deprecated annual price, v4 a draft with no price yet, and the catalogue of
 * flows, stocks and flags they grant.
 */
export const createPricedCatalogModel = () => pricedCatalog();

/** Dedicated AI meter coverage; never enables or contaminates the ordinary scenarios. */
export function createAiMeterCatalogModel() {
  const aiCredits = buildEntitlement({
    aggregationMethod: 'SUM',
    name: 'AI credits',
    resetPeriod: 'MONTH',
    saleUnit: { factor: 1_000_000, label: '1M AI credits' },
    slug: 'ai-credits',
    type: 'NUMBER_AI_CREDIT',
    unit: { plural: 'AI credits', singular: 'AI credit' },
  });
  return new LicenseAppModel({
    entitlements: [...PRICING_CATALOGUE, aiCredits],
    grants: [
      ...PRO_V2_GRANTS,
      ...PRO_V4_GRANTS,
      {
        ...buildGrant({
          entitlement: aiCredits,
          license: PRO_V4,
          value: 1_000_000,
        }),
        // The current grant read contract preserves the original catalogue type.
        entitlementType: 'NUMBER_AI_CREDIT',
      },
    ],
    licenses: [PRO_V2, PRO_V4],
    prices: { 'pro-v2': PRO_V2_PRICES },
  });
}

/**
 * The same family, with v2 billed by a live subscription: what it sells is
 * frozen, and the API refuses to change its grants or to add a price.
 */
export const createBilledCatalogModel = () => pricedCatalog({ billed: true });

/**
 * A draft that already has a flat fee and a usage price: what the price editor
 * edits, and what a new version copies. The id of the flat fee is a parameter, for
 * the spec that gives it one that reads as a number.
 */
export function createDraftPricesModel({
  basePriceId = 'price-1-base',
}: { basePriceId?: string } = {}) {
  return new LicenseAppModel({
    entitlements: PRICING_CATALOGUE,
    grants: PRO_V4_GRANTS,
    licenses: [PRO_V4],
    prices: {
      'pro-v4': [
        buildPrice({
          billingPeriod: 'MONTHLY',
          displayLabel: 'Pro, monthly',
          displayOrder: 1,
          id: basePriceId,
          isDefault: true,
          unitAmountDecimal: '3900',
        }),
        buildPrice({
          billingModel: 'USAGE_BASED',
          displayLabel: 'Requests',
          displayOrder: 2,
          id: 'price-2-usage',
          metered: {
            entitlementSlug: 'requests',
            saleUnitFactor: '1000',
            saleUnitPlural: '1k requests',
            saleUnitSingular: '1k requests',
          },
          unitAmountDecimal: '150',
        }),
      ],
    },
  });
}

/**
 * A draft that grants the two counters behind a combined entitlement, 1,000 of each, and
 * leaves a third unlimited: "Credits" sums the Firecrawl credits at 0.4 and the AI credits
 * at 0.6, so the version makes 1,000 of them without granting it, and "Capacity" sums the
 * seats at 2 and the storage at 1, which is unlimited as soon as the storage is. A combined
 * entitlement is in the catalogue and in no grant: it cannot be added to a version.
 */
export function createCombinedGrantsModel() {
  const unit = { plural: 'credits', singular: 'credit' };
  const firecrawl = buildEntitlement({
    aggregationMethod: 'SUM',
    name: 'Firecrawl Credits',
    slug: 'firecrawl-credits',
    unit,
  });
  const ai = buildEntitlement({
    aggregationMethod: 'SUM',
    name: 'AI Credits',
    slug: 'ai-credits',
    unit,
  });
  const storage = buildEntitlement({
    aggregationMethod: 'SUM',
    name: 'Storage GB',
    slug: 'storage-gb',
  });
  // Granted by nothing yet: what the dialog that adds a grant has to offer.
  const exportsCount = buildEntitlement({
    aggregationMethod: 'COUNT',
    name: 'Exports',
    slug: 'exports',
  });
  const combined = (
    entitlement: Entitlement,
    sources: NonNullable<Entitlement['sources']>,
  ): Entitlement => ({
    ...entitlement,
    sources,
    usageSource: 'COMBINED_USAGE',
  });
  const credits = combined(
    buildEntitlement({
      aggregationMethod: 'SUM',
      name: 'Combined Credits',
      slug: 'combined-credits',
      unit,
    }),
    [
      { entitlementSlug: 'ai-credits', weight: '0.6' },
      { entitlementSlug: 'firecrawl-credits', weight: '0.4' },
    ],
  );
  const capacity = combined(
    buildEntitlement({
      aggregationMethod: 'SUM',
      name: 'Capacity',
      slug: 'capacity',
    }),
    [
      { entitlementSlug: 'seats', weight: '2' },
      { entitlementSlug: 'storage-gb', weight: '1' },
    ],
  );

  return new LicenseAppModel({
    entitlements: [
      firecrawl,
      ai,
      seats,
      storage,
      exportsCount,
      credits,
      capacity,
    ],
    grants: [
      buildGrant({ entitlement: firecrawl, license: PRO_V4, value: 1_000 }),
      buildGrant({ entitlement: ai, license: PRO_V4, value: 1_000 }),
      buildGrant({ entitlement: seats, license: PRO_V4, value: 10 }),
      buildGrant({ entitlement: storage, license: PRO_V4, value: -1 }),
    ],
    licenses: [PRO_V4],
  });
}

/**
 * A FREE draft with one flat fee of 0, which is all a free version prices: what
 * the API refuses a price above 0 on, on a create and on an edit.
 */
export function createFreeDraftModel() {
  const free: License = { ...PRO_V4, pricingType: 'FREE' };

  return new LicenseAppModel({
    entitlements: PRICING_CATALOGUE,
    grants: PRO_V4_GRANTS,
    licenses: [free],
    prices: {
      'pro-v4': [
        buildPrice({
          billingPeriod: 'MONTHLY',
          displayLabel: 'Pro, free',
          displayOrder: 1,
          id: 'price-1-free',
          isDefault: true,
          unitAmountDecimal: '0',
        }),
      ],
    },
  });
}

/**
 * A draft with two flat fees an invoice can start from, the monthly one the
 * default, and an overage on traces beside them: what a preview asks which base
 * to start from, and what usage to give.
 */
export function createTwoFlatFeesModel() {
  return new LicenseAppModel({
    entitlements: PRICING_CATALOGUE,
    grants: PRO_V4_GRANTS,
    licenses: [PRO_V4],
    prices: {
      'pro-v4': [
        buildPrice({
          billingPeriod: 'MONTHLY',
          displayLabel: 'Pro, monthly',
          displayOrder: 1,
          id: 'price-1-monthly',
          isDefault: true,
          unitAmountDecimal: '3900',
        }),
        buildPrice({
          billingPeriod: 'ANNUAL',
          displayLabel: 'Pro, annual',
          displayOrder: 2,
          id: 'price-2-annual',
          unitAmountDecimal: '39000',
        }),
        buildPrice({
          billingModel: 'OVERAGE',
          displayLabel: 'Traces, overage',
          displayOrder: 3,
          id: 'price-3-over',
          metered: {
            entitlementSlug: 'traces',
            saleUnitFactor: '100000',
            saleUnitPlural: '100,000 traces',
            saleUnitSingular: '100,000 traces',
          },
          unitAmountDecimal: '800',
        }),
      ],
    },
  });
}

/**
 * One family for each way a version is sold, as the list of licenses summarises them:
 * - Free: a free version, with nothing to charge;
 * - Pro: a published default at $39 a month or $390 a year with usage billed on top, and
 *   an older version, withdrawn, that was $29 a month: the family is shown under the first;
 * - Enterprise: sold on request, with an annual price on file that is not shown;
 * - Team: sold, and with no active price yet (its only price was retired).
 */
export function createPricedFamiliesModel() {
  const version = (
    slug: string,
    name: string,
    pricingType: NonNullable<License['pricingType']>,
    overrides: Partial<Parameters<typeof buildLicense>[0]> = {},
  ): License => ({
    ...buildLicense({
      description: `${name} license`,
      familyId: `family-${name.toLowerCase()}`,
      id: `license-${slug}`,
      isDefault: true,
      lifecycleState: 'PUBLISHED',
      name,
      slug,
      type: 'PAID',
      ...overrides,
    }),
    pricingType,
  });

  return new LicenseAppModel({
    licenses: [
      version('free', 'Free', 'FREE'),
      version('pro-v1', 'Pro', 'PAID', {
        isDefault: false,
        lifecycleState: 'ARCHIVED',
        version: '1',
      }),
      version('pro-v2', 'Pro', 'PAID', { version: '2' }),
      version('enterprise', 'Enterprise', 'CUSTOM'),
      version('team', 'Team', 'PAID'),
    ],
    prices: {
      enterprise: [
        buildPrice({
          billingPeriod: 'ANNUAL',
          displayLabel: 'Enterprise, annual',
          id: 'price-enterprise-annual',
          isDefault: true,
          unitAmountDecimal: '9900000',
        }),
      ],
      'pro-v1': [
        buildPrice({
          billingPeriod: 'MONTHLY',
          displayLabel: 'Pro v1, monthly',
          id: 'price-pro-v1-monthly',
          isDefault: true,
          unitAmountDecimal: '2900',
        }),
      ],
      'pro-v2': [
        buildPrice({
          billingPeriod: 'MONTHLY',
          displayLabel: 'Pro, monthly',
          displayOrder: 1,
          id: 'price-pro-v2-monthly',
          isDefault: true,
          unitAmountDecimal: '3900',
        }),
        buildPrice({
          billingPeriod: 'ANNUAL',
          displayLabel: 'Pro, annual',
          displayOrder: 2,
          id: 'price-pro-v2-annual',
          unitAmountDecimal: '39000',
        }),
        buildPrice({
          billingModel: 'USAGE_BASED',
          displayLabel: 'Requests',
          displayOrder: 3,
          id: 'price-pro-v2-requests',
          metered: {
            entitlementSlug: 'requests',
            saleUnitFactor: '1000',
            saleUnitPlural: null,
            saleUnitSingular: null,
          },
          unitAmountDecimal: '20',
        }),
      ],
      team: [
        buildPrice({
          billingPeriod: 'MONTHLY',
          deprecatedAt: '2026-06-01T00:00:00.000Z',
          displayLabel: 'Team, monthly',
          id: 'price-team-monthly',
          status: 'DEPRECATED',
          unitAmountDecimal: '1900',
        }),
      ],
    },
  });
}

// --- Settings of a family -------------------------------------------------

const familyVersionOf = (
  slug: string,
  name: string,
  pricingType: 'FREE' | 'PAID',
) => ({
  ...buildLicense({
    description: `${name}, version 1`,
    familyId: `family-${slug}`,
    id: `license-${slug}-v1`,
    isDefault: true,
    lifecycleState: 'PUBLISHED',
    name,
    slug,
    type: pricingType === 'FREE' ? 'COMMUNITY' : 'PAID',
  }),
  pricingType,
  requiresPaymentMethod: false,
});

/**
 * Four families to fall back to and from: Pro, sold, with the defaults of the API;
 * Enterprise, sold, which falls back to Community, converts a trial that ends without
 * a payment method and reminds of its end a week before; and two free ones, Community
 * and Basic, which a family can fall back to. Pro and Enterprise are the ones that
 * cannot be fallen back to: they are paid.
 */
export function createFamilySettingsCatalogModel(
  options: { publicFamilyIds?: string[] } = {},
) {
  return new LicenseAppModel({
    publicFamilyIds: options.publicFamilyIds,
    familySettings: {
      'family-enterprise': {
        fallbackLicenseFamilySlug: 'community',
        trialEndWithoutPaymentMethod: 'CONVERT',
        trialReminderDays: 7,
      },
    },
    licenses: [
      familyVersionOf('basic', 'Basic', 'FREE'),
      familyVersionOf('community', 'Community', 'FREE'),
      familyVersionOf('enterprise', 'Enterprise', 'PAID'),
      familyVersionOf('pro', 'Pro', 'PAID'),
    ],
  });
}

/**
 * The matrix of the catalogue: Starter published (v1, served) with a draft
 * (v2) that changes what it grants, Pro published, Legacy wholly archived. The
 * entitlements cover each kind of cell: a number grouped under Quotas (hard on
 * Starter, soft on Pro), a feature included by Pro alone, an entitlement no
 * version grants, and a combined one that no version can grant, which each
 * version makes from what it grants of its sources (Capacity: Seats at 1.5,
 * Exports at 2).
 */
export function createLicenseMatrixModel() {
  return new LicenseAppModel(licenseMatrixCatalogue());
}

/**
 * The matrix to edit: the same catalogue, with a configuration, Branding,
 * which Pro sets and Starter does not.
 */
function licenseMatrixEditSeed() {
  const catalogue = licenseMatrixCatalogue();
  const branding = buildEntitlement({
    name: 'Branding',
    slug: 'branding',
    type: 'CONFIG',
  });
  const pro = catalogue.licenses.find((license) => license.slug === 'pro')!;

  return {
    entitlements: [...catalogue.entitlements, branding],
    grants: [
      ...catalogue.grants,
      buildGrant({
        entitlement: branding,
        license: pro,
        value: { theme: 'dark' },
      }),
    ],
    licenses: catalogue.licenses,
  };
}

export function createLicenseMatrixEditModel() {
  return new LicenseAppModel(licenseMatrixEditSeed());
}

/**
 * The matrix to save: the catalogue to edit, where Pro v1 is sold at a
 * monthly fee (and a retired annual one, which a new version does not take),
 * and the organisation may hold `familyLimit` licence families.
 */
export function createLicenseMatrixSaveModel(
  options: { familyLimit?: number } = {},
) {
  return new LicenseAppModel({
    ...licenseMatrixEditSeed(),
    familyLimit: options.familyLimit,
    prices: {
      pro: [
        buildPrice({
          billingPeriod: 'MONTHLY',
          displayLabel: 'Pro, monthly',
          displayOrder: 1,
          id: 'price-pro-monthly',
          isDefault: true,
          unitAmountDecimal: '4900',
        }),
        buildPrice({
          billingPeriod: 'ANNUAL',
          deprecatedAt: '2026-02-20T09:00:00.000Z',
          displayLabel: 'Pro, annual',
          displayOrder: 2,
          id: 'price-pro-annual',
          status: 'DEPRECATED',
          unitAmountDecimal: '49000',
        }),
      ],
    },
  });
}

/**
 * The matrix with notes: the catalogue to edit, where Starter v1 (published)
 * notes how Seats is billed, Pro v1 (published) notes SSO, and the Starter v2
 * draft has Exports to decide, with a note, which holds its publication.
 */
export function createLicenseMatrixNotesModel() {
  return new LicenseAppModel({
    ...licenseMatrixEditSeed(),
    notes: {
      pro: [{ entitlementSlug: 'sso', note: 'SAML only', toDecide: false }],
      starter: [
        {
          entitlementSlug: 'seats',
          note: 'Per seat, billed yearly',
          toDecide: false,
        },
      ],
      'starter-v2': [
        {
          entitlementSlug: 'exports',
          note: 'Ask sales whether exports stay in Starter',
          toDecide: true,
        },
      ],
    },
  });
}

/**
 * The matrix with AI credits: the catalogue to edit, with an AI credit pool
 * that Starter v1 grants and notes, and that the Starter v2 draft marks to
 * decide, its one mark. With `aiDisabled`, AI usage is off for the
 * organization: the API hides the pool, its grants and its notes, and holds
 * the draft's publication on that mark.
 */
export function createLicenseMatrixAiModel(
  options: { aiDisabled?: boolean } = {},
) {
  const seed = licenseMatrixEditSeed();
  const aiCredits = buildEntitlement({
    aggregationMethod: 'SUM',
    name: 'AI credits',
    resetPeriod: 'MONTH',
    slug: 'ai-credits',
    type: 'NUMBER_AI_CREDIT',
    unit: { plural: 'AI credits', singular: 'AI credit' },
  });
  const starter = seed.licenses.find((license) => license.slug === 'starter')!;
  return new LicenseAppModel({
    ...seed,
    aiDisabled: options.aiDisabled,
    entitlements: [...seed.entitlements, aiCredits],
    grants: [
      ...seed.grants,
      {
        ...buildGrant({
          entitlement: aiCredits,
          license: starter,
          value: 1000,
        }),
        entitlementType: 'NUMBER_AI_CREDIT',
      },
    ],
    notes: {
      starter: [
        {
          entitlementSlug: 'ai-credits',
          note: 'Metered monthly',
          toDecide: false,
        },
      ],
      'starter-v2': [
        {
          entitlementSlug: 'ai-credits',
          note: 'Ask finance',
          toDecide: true,
        },
      ],
    },
  });
}

/**
 * The matrix where billing is on, with what add-ons grant: a published add-on
 * of the Starter family grants SSO, which Starter v1 does not, and the read of
 * Pro's add-ons fails as the licensing authority's check does while it cannot
 * answer.
 */
export function createLicenseMatrixAddonsModel() {
  return new LicenseAppModel({
    ...licenseMatrixEditSeed(),
    addonGrants: {
      byFamily: {
        'family-starter': [
          {
            addonFamilySlug: 'sso-pack',
            addonName: 'SSO pack',
            addonSlug: 'sso-pack',
            entitlementSlug: 'sso',
            lifecycleState: 'PUBLISHED',
          },
        ],
      },
      failing: ['family-pro'],
    },
  });
}

function licenseMatrixCatalogue() {
  const version = (
    family: string,
    name: string,
    number: number,
    lifecycleState: License['lifecycleState'],
  ) =>
    buildLicense({
      description: `${name}, version ${number}`,
      familyId: `family-${family}`,
      id: `license-${family}-v${number}`,
      lifecycleState,
      name,
      slug: number === 1 ? family : `${family}-v${number}`,
      type: 'PAID',
      version: String(number),
    });
  const starter = version('starter', 'Starter', 1, 'PUBLISHED');
  const starterDraft = version('starter', 'Starter', 2, 'DRAFT');
  const pro = version('pro', 'Pro', 1, 'PUBLISHED');
  const legacy = version('legacy', 'Legacy', 1, 'ARCHIVED');
  const quotas = [{ id: 'group-quotas', name: 'Quotas', slug: 'quotas' }];
  const seats: Entitlement = {
    ...buildEntitlement({ name: 'Seats', slug: 'seats' }),
    entitlementGroups: quotas,
  };
  const sso = buildEntitlement({ name: 'SSO', slug: 'sso', type: 'BOOLEAN' });
  const exportsCount = buildEntitlement({ name: 'Exports', slug: 'exports' });
  // Seats at 1.5 and Exports at 2: no version grants Exports, so each
  // version's total is 1.5 × its Seats (15 on Starter, 75 on Pro, whose soft
  // limit counts its threshold, 4.5 on Legacy).
  const capacity: Entitlement = {
    ...buildEntitlement({
      name: 'Capacity',
      slug: 'capacity',
      unit: { plural: 'units', singular: 'unit' },
    }),
    sources: [
      { entitlementSlug: 'seats', weight: '1.5' },
      { entitlementSlug: 'exports', weight: '2' },
    ],
    usageSource: 'COMBINED_USAGE',
  };

  return {
    entitlements: [seats, sso, exportsCount, capacity],
    grants: [
      buildGrant({ entitlement: seats, license: starter, value: 10 }),
      buildGrant({ entitlement: seats, license: starterDraft, value: 20 }),
      buildGrant({ entitlement: sso, license: starterDraft, value: true }),
      buildGrant({
        entitlement: seats,
        license: pro,
        overagePercent: 20,
        value: 50,
      }),
      buildGrant({ entitlement: sso, license: pro, value: true }),
      buildGrant({ entitlement: seats, license: legacy, value: 3 }),
    ],
    licenses: [starter, starterDraft, pro, legacy],
  };
}
