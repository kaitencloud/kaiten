import {
  ADA,
  buildEntitlement,
  buildFeatureFlag,
  buildFeatureRecord,
  type FeatureRecord,
} from '../_support/fixtures';
import type {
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
