import {
  ADA,
  buildEntitlement,
  buildFeatureFlag,
  buildFeatureRecord,
  type FeatureRecord,
  TEST_USER,
} from '../_support/fixtures';
import type {
  FeatureCatalogRelease,
  LinkableEntitlement,
  LinkableFlag,
} from '../_support/model/feature-catalog-app-model';

/**
 * One Feature whose links have names no screen of a phone has room for: a flag and an entitlement
 * whose name runs on in words, one of each whose name and slug are a single word with no place to
 * break, and one of each that is free to be linked, with names as long, for the dialogs. The
 * flags and the entitlements are those the models of the flags and of the entitlements serve too.
 */

const UNBROKEN = 'x'.repeat(70);

export const LONG_LINKS_FEATURE = {
  name: 'Checkout redesign with every payment step reworked for every region',
  slug: 'checkout-redesign',
} as const;

export const LONG_LINK_FLAGS: LinkableFlag[] = [
  {
    id: 'feature-flag-long-words',
    name: 'Show the redesigned payment step to every customer of every region',
    slug: 'show-the-redesigned-payment-step-to-every-customer-of-every-region',
    type: 'boolean',
  },
  {
    id: 'feature-flag-long-unbroken',
    name: `F${UNBROKEN}`,
    slug: `f${UNBROKEN}`,
    type: 'object',
  },
  {
    id: 'feature-flag-long-free',
    name: 'Offer the new wallet to customers who paid by card in the last year',
    slug: 'offer-the-new-wallet-to-customers-who-paid-by-card-in-the-last-year',
    type: 'string',
  },
];

export const LONG_LINK_ENTITLEMENTS: LinkableEntitlement[] = [
  {
    id: 'entitlement-long-words',
    name: 'Maximum number of payment methods stored for every customer account',
    slug: 'maximum-number-of-payment-methods-stored-for-every-customer-account',
    type: 'NUMBER',
  },
  {
    id: 'entitlement-long-unbroken',
    name: `E${UNBROKEN}`,
    slug: `e${UNBROKEN}`,
    type: 'CONFIG',
  },
  {
    id: 'entitlement-long-free',
    name: 'Months of payment history kept for every customer of the organization',
    slug: 'months-of-payment-history-kept-for-every-customer-of-the-organization',
    type: 'BOOLEAN',
  },
];

/** The Feature, linked to the first two flags and the first two entitlements. */
export function longLinksFeatureRecords(): FeatureRecord[] {
  const [wordy, unbroken] = LONG_LINK_FLAGS as [LinkableFlag, LinkableFlag];
  const [quota, setting] = LONG_LINK_ENTITLEMENTS as [
    LinkableEntitlement,
    LinkableEntitlement,
  ];

  return [
    buildFeatureRecord({
      ...LONG_LINKS_FEATURE,
      by: ADA,
      description: 'Every step of the payment, one after the other.',
      steps: [
        { at: '2026-02-02T09:00:00.000Z', stage: [null, 'PLANNED'] },
        { at: '2026-02-16T10:00:00.000Z', stage: ['PLANNED', 'BETA'] },
        {
          at: '2026-03-03T09:00:00.000Z',
          flagLink: { action: 'LINKED', flag: wordy, role: 'KILL_SWITCH' },
        },
        {
          at: '2026-03-04T09:00:00.000Z',
          flagLink: { action: 'LINKED', flag: unbroken, role: 'ROLLOUT' },
        },
        {
          at: '2026-03-05T09:00:00.000Z',
          entitlementLink: { action: 'LINKED', entitlement: quota },
        },
        {
          at: '2026-03-06T09:00:00.000Z',
          entitlementLink: { action: 'LINKED', entitlement: setting },
        },
      ],
      tags: ['checkout'],
    }),
  ];
}

/** The flags of the organization as the model of the flags serves them: one has a beta stage. */
export const longLinkFlagRecords = () =>
  LONG_LINK_FLAGS.map(({ id, name, slug, type }) =>
    buildFeatureFlag({
      id,
      metadata:
        slug === LONG_LINK_FLAGS[0]?.slug ? { stage: 'public_beta' } : {},
      name,
      slug,
      type,
    }),
  );

/** The entitlements of the organization as the model of the entitlements serves them. */
export const longLinkEntitlementRecords = () =>
  LONG_LINK_ENTITLEMENTS.map(({ id, name, slug, type }) =>
    buildEntitlement({ id, name, slug, type }),
  );

/**
 * Seven Features that all grant the entitlement `seats`: more than the card of an entitlement
 * shows before it folds the rest behind "Show n more". Their names are numbered, so that the
 * first one shown after the button is pressed is the sixth.
 */
export const SEVEN_FEATURES_ENTITLEMENT = 'seats';

export function sevenLinkedFeatureRecords(): FeatureRecord[] {
  return Array.from({ length: 7 }, (_, index) => {
    const number = index + 1;

    return buildFeatureRecord({
      by: ADA,
      name: `Workspace feature ${number}`,
      slug: `workspace-feature-${number}`,
      steps: [
        {
          at: `2026-02-0${number}T09:00:00.000Z`,
          stage: [null, 'PLANNED'],
        },
        {
          at: `2026-02-0${number}T10:00:00.000Z`,
          entitlementLink: {
            action: 'LINKED',
            entitlement: {
              id: 'entitlement-seats',
              name: 'Seats',
              slug: SEVEN_FEATURES_ENTITLEMENT,
              type: 'NUMBER',
            },
          },
        },
      ],
    });
  });
}

/**
 * Releases whose versions no phone has room for: one in words, one in a single word with no place
 * to break, and one free to be linked, for the dialog. The first has the id the API gives, a
 * UUID, which its page writes whole. The page of a Release reads them from `longReleaseRecords`,
 * the Features from this list.
 */
export const LONG_RELEASES: FeatureCatalogRelease[] = [
  {
    id: '7f3c9a52-4d1e-4b8a-9c06-2e5d8f1a7b34',
    slug: 'release-with-every-payment-step-reworked-for-every-region',
    version:
      'v2026.3.0 with every payment step reworked for every region of the world',
  },
  {
    id: 'release-long-unbroken',
    slug: `r${UNBROKEN}`,
    version: `v${UNBROKEN}`,
  },
  {
    id: 'release-long-free',
    slug: 'release-with-the-new-wallet-for-customers-who-paid-by-card',
    version:
      'v2026.4.0-rc1 with the new wallet for customers who paid by card last year',
  },
];

/** What each of the long Releases ships: a name wider than a phone, in the table of its page. */
const LONG_COMPONENT = {
  createdAt: '2026-01-05T09:00:00.000Z',
  createdBy: TEST_USER,
  description: 'Takes a payment from the first step to the receipt.',
  id: 'component-long-name',
  name: 'Payment orchestration service with every step reworked for every region',
  slug: 'payment-orchestration-service',
  version: 'v2026.3.0',
};

/** The same Releases as the model of the Releases serves them. */
export const longReleaseRecords = () =>
  LONG_RELEASES.map((release) => ({
    ...release,
    components: [LONG_COMPONENT],
    createdAt: '2026-01-10T09:00:00.000Z',
    createdBy: TEST_USER,
  }));

/**
 * A Feature whose name is one word with no place to break, and one free to be linked. The word is
 * as long as a name may be, in wide letters: wider than the card of a Release's page at 1024 px.
 */
export const LONG_UNBROKEN_FEATURE = {
  name: `G${'w'.repeat(99)}`,
  slug: `g${UNBROKEN}`,
} as const;

export const LONG_FREE_FEATURE = {
  name: 'Wallet offered to every customer who paid by card during the last year',
  slug: 'wallet-offered-to-every-customer',
} as const;

/**
 * The Features of the long Releases. The first Release is linked to the two long Features, the
 * second to the one in words, which also holds a link to the third that was withdrawn: the third
 * is free.
 */
export function longReleaseFeatureRecords(): FeatureRecord[] {
  const [wordy, unbroken, free] = LONG_RELEASES as [
    FeatureCatalogRelease,
    FeatureCatalogRelease,
    FeatureCatalogRelease,
  ];
  const planned = {
    at: '2026-02-02T09:00:00.000Z',
    stage: [null, 'PLANNED'] as [null, 'PLANNED'],
  };

  return [
    buildFeatureRecord({
      ...LONG_LINKS_FEATURE,
      by: ADA,
      steps: [
        planned,
        { at: '2026-02-16T10:00:00.000Z', stage: ['PLANNED', 'BETA'] },
        {
          at: '2026-03-01T09:00:00.000Z',
          carried: { action: 'LINKED', release: free },
        },
        {
          at: '2026-03-02T09:00:00.000Z',
          carried: { action: 'UNLINKED', release: free },
        },
        {
          at: '2026-03-03T09:00:00.000Z',
          carried: { action: 'LINKED', release: wordy },
        },
        {
          at: '2026-03-04T09:00:00.000Z',
          carried: { action: 'LINKED', release: unbroken },
        },
      ],
    }),
    buildFeatureRecord({
      ...LONG_UNBROKEN_FEATURE,
      by: ADA,
      steps: [
        planned,
        {
          at: '2026-03-05T09:00:00.000Z',
          carried: { action: 'LINKED', release: wordy },
        },
      ],
    }),
    buildFeatureRecord({ ...LONG_FREE_FEATURE, by: ADA, steps: [planned] }),
  ];
}
