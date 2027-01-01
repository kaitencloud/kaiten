import type { Page } from '@playwright/test';

/**
 * The scopes of the people the specs of the billing screens sign in as. They are the claims
 * of the token of a session, which is where the console reads them from.
 */
export const SESSION_SCOPES = {
  /** Everything. */
  admin: ['read:*', 'write:*'],
  /**
   * Lists the instances and nothing else: what the document of the lists needs
   * (the instances, their customers and their licenses), with no billing. A session
   * whose identity-provider template predates billing is this one.
   */
  instances: ['read:instances', 'read:customers', 'read:licenses'],
  /** Reads what billing shows, and acts on none of it. */
  reader: [
    'read:billing',
    'read:licenses',
    'read:instances',
    'read:customers',
    'read:addons',
    'read:vouchers',
  ],
  /** Applies and settles, as an account executive does. */
  sales: [
    'read:billing',
    'write:billing',
    'read:instances',
    'write:instances',
    'read:licenses',
    'read:voucher_redemptions',
    'write:voucher_redemptions',
  ],
  /**
   * Reads the Features and writes none: the scope of the Features is the only one the token
   * names, so no Release can be listed either.
   */
  featuresReader: ['read:features'],
  /**
   * Reads and writes the Features, and nothing else: the person curates what the product
   * promises and has no part in its releases, so a change of stage cannot name a Release.
   */
  featuresEditor: ['read:features', 'write:features'],
  /** What the editor holds, with the scope that lists the Releases a change of stage can name. */
  featuresEditorWithReleases: [
    'read:features',
    'write:features',
    'read:releases',
  ],
  /** Reads the Features and, as the cards of their links name them, the flags and the entitlements: it writes none. */
  featuresReaderOfLinks: [
    'read:features',
    'read:feature_flags',
    'read:entitlements',
  ],
  /** Writes the Features and reads the flags they are linked to, and not the entitlements. */
  featuresWriterWithFlags: ['write:features', 'read:feature_flags'],
  /** Writes the Features and reads the entitlements they are linked to, and not the flags. */
  featuresWriterWithEntitlements: ['write:features', 'read:entitlements'],
  /** Reads the feature flags and not the Features, as the page of a flag meets a session. */
  flagsReader: ['read:feature_flags'],
  /** Reads the entitlements and not the Features, as the page of an entitlement meets a session. */
  entitlementsReader: ['read:entitlements'],
  /** Writes the Features and names no other scope: the scope to write a module covers reading it. */
  featuresWriteOnly: ['write:features'],
  /** Every read and no write: the wildcard of a role that only looks. */
  readsEverything: ['read:*'],
} as const satisfies Record<string, readonly string[]>;

const base64Url = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

/**
 * A JWT whose `scopes` claim is `scopes`. It is not signed: the console reads
 * the claim to show the actions a session may take, and never verifies it, since
 * the API does on every request.
 */
export function sessionTokenWithScopes(scopes: readonly string[]): string {
  return [
    base64Url({ alg: 'none', typ: 'JWT' }),
    base64Url({ scopes, sub: 'user-e2e' }),
    '',
  ].join('.');
}

/**
 * Signs the page in as a session whose token carries `scopes`, before it loads.
 * The application suite has no identity provider, so the console falls back to
 * the `__session` cookie for the token of the session, which is where a session
 * token of Clerk lives as well. Every request of the page then carries it, and
 * the actions offered follow it: a spec that asserts what a person who may not
 * write sees signs in as a reader.
 *
 * A page that does not call it has a token that says nothing about scopes, and
 * is offered every action.
 */
export async function signInWithScopes(
  page: Page,
  scopes: readonly string[],
): Promise<void> {
  await page.context().addCookies([
    {
      domain: '127.0.0.1',
      name: '__session',
      path: '/',
      value: sessionTokenWithScopes(scopes),
    },
  ]);
}
