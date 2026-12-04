import type { PublishableKey, ServiceAccount } from '@/api-client';
import { zServiceAccount } from '@/api-client/zod.gen';
import { parseContract } from '../_support/contracts/openapi-contract';
import { buildPublishableKey } from '../_support/fixtures';
import { BillingAppModel } from '../_support/model/billing-app-model';
import { ServiceAccountAppModel } from '../_support/model/service-account-app-model';
import {
  billingCapabilitiesProfiles,
  type StripeStanding,
} from '../_support/model/billing-capabilities';

/** The service account a token is created for, with no token yet. */
export function createSdkServiceAccount(): ServiceAccount {
  return parseContract(
    zServiceAccount,
    {
      id: 'service-account-1',
      name: 'SDK runtime',
      slug: 'sdk-runtime',
      createdAt: '2026-09-01T09:00:00Z',
      tokens: [],
    },
    'createSdkServiceAccount',
  );
}

/**
 * The publishable keys of a vendor whose pricing page reads the public catalog: the
 * pricing page itself, a storefront that also runs from localhost, a docs site, and a
 * key that was revoked. Only the last four characters of a key are known to the API.
 */
export const PUBLISHABLE_KEYS: PublishableKey[] = [
  buildPublishableKey({
    allowedOrigins: ['https://shop.acme.test'],
    createdAt: '2026-09-01T12:00:00Z',
    id: 'pk-1',
    keyHint: 'a1B2',
    label: 'pricing',
    lastUsedAt: '2026-10-06T12:30:00Z',
  }),
  buildPublishableKey({
    allowedOrigins: ['https://old.acme.test'],
    createdAt: '2026-06-01T12:00:00Z',
    id: 'pk-2',
    keyHint: 'z9Y8',
    label: 'Legacy checkout',
    revokedAt: '2026-08-15T12:00:00Z',
  }),
  buildPublishableKey({
    allowedOrigins: ['https://store.acme.test', 'http://localhost:5173'],
    createdAt: '2026-09-10T12:00:00Z',
    id: 'pk-storefront',
    keyHint: 'c3D4',
    label: 'Storefront',
  }),
  buildPublishableKey({
    allowedOrigins: ['https://docs.acme.test'],
    createdAt: '2026-09-05T12:00:00Z',
    id: 'pk-docs',
    keyHint: 'e5F6',
    label: 'Docs',
    lastUsedAt: '2026-10-01T09:15:00Z',
  }),
];

/**
 * Billing on, as the API of the local stack serves it -- `publicSurface` shipped and
 * enabled, as it is wherever billing is on -- and the publishable keys above.
 */
export function createPublishableKeysBillingModel() {
  return new BillingAppModel({
    capabilities: billingCapabilitiesProfiles.stack(),
    publishableKeys: { keys: PUBLISHABLE_KEYS },
  });
}

/** Billing on and no publishable key issued yet. */
export function createEmptyPublishableKeysBillingModel() {
  return new BillingAppModel({
    capabilities: billingCapabilitiesProfiles.stack(),
  });
}

/**
 * A key that opens the anonymous checkout, with a Turnstile site key and a secret stored
 * (only whether one is stored is known to the API), beside the keys above. Cloudflare's
 * published test key stands for the site key: never a real widget's.
 */
export const CHECKOUT_KEY: PublishableKey = buildPublishableKey({
  allowedOrigins: ['https://checkout.acme.test'],
  anonymousCheckout: true,
  createdAt: '2026-09-20T12:00:00Z',
  id: 'pk-checkout',
  keyHint: 'k7Lm',
  label: 'Checkout page',
});

/**
 * Billing on, the keys above and the one that opens the anonymous checkout, on a
 * deployment where Stripe stands as asked: `vaultMissing` is a deployment with no Vault,
 * which cannot store a Turnstile secret.
 */
export function createAnonymousCheckoutBillingModel(
  stripe: StripeStanding = 'connected',
) {
  return new BillingAppModel({
    capabilities: billingCapabilitiesProfiles.stackWithStripe(stripe),
    publishableKeys: { keys: [...PUBLISHABLE_KEYS, CHECKOUT_KEY] },
  });
}

/**
 * Billing on and a key whose id reads as a number, which the router reads back as a number when
 * it stands in a search parameter: the address of the dialog that changes it holds it as a path
 * segment, which stays text.
 */
export function createNumericIdPublishableKeyModel() {
  return new BillingAppModel({
    capabilities: billingCapabilitiesProfiles.stack(),
    publishableKeys: {
      keys: [
        ...PUBLISHABLE_KEYS,
        buildPublishableKey({
          allowedOrigins: ['https://year.acme.test'],
          id: '2024',
          keyHint: 'y2024',
          label: 'Year key',
        }),
      ],
    },
  });
}

/** The service accounts of an organization that has two, with no token on the first. */
export function createServiceAccountsModel() {
  return new ServiceAccountAppModel([
    createSdkServiceAccount(),
    parseContract(
      zServiceAccount,
      {
        id: 'service-account-2',
        name: 'Nightly export',
        slug: 'nightly-export',
        createdAt: '2026-09-12T09:00:00Z',
        tokens: [],
      },
      'createServiceAccountsModel',
    ),
  ]);
}
