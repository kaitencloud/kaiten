import type { ConnectorSettings } from '@/api-client';
import { STRIPE_SETTING_DEFAULTS, type StripeTaxBehavior } from '../constants';

/**
 * A connection made through Kaiten's Stripe App, which Kaiten Cloud offers: no key is
 * stored, the authorization Stripe granted is. The connector records which account it
 * reaches, and in which mode.
 */
export type StripeAppConnection = {
  accountId: string | undefined;
  livemode: boolean | undefined;
};

/**
 * What the connector stores of Stripe, as the page reads it: the options, and how it
 * is connected (a key on file, or the Stripe App).
 */
export type StripeSettings = {
  /** Present when it was connected through the Stripe App rather than with a key. */
  app: StripeAppConnection | undefined;
  autoFinalize: boolean;
  automaticTax: boolean;
  /** The API never returns the key: it says whether there is one (`***`). */
  keyOnFile: boolean;
  taxBehavior: StripeTaxBehavior;
};

const isTaxBehavior = (value: unknown): value is StripeTaxBehavior =>
  value === 'EXCLUSIVE' || value === 'INCLUSIVE';

/**
 * The Stripe App connection the settings record. The connector writes
 * `connectionKind`, `stripeAccountId` and `livemode` itself (a write never sets
 * them), and only for such a connection.
 */
function readAppConnection(
  settings: Record<string, unknown>,
): StripeAppConnection | undefined {
  const { connectionKind, livemode, stripeAccountId } = settings;
  if (connectionKind !== 'OAUTH') {
    return undefined;
  }

  return {
    accountId:
      typeof stripeAccountId === 'string' ? stripeAccountId : undefined,
    livemode: typeof livemode === 'boolean' ? livemode : undefined,
  };
}

/** The settings the API returned, or the defaults of the connector when nothing is stored. */
export function readStripeSettings(
  stored: ConnectorSettings | null | undefined,
): StripeSettings {
  const settings = stored?.settings ?? {};
  const { autoFinalize, automaticTax, stripeSecretKey, taxBehavior } = settings;

  return {
    app: readAppConnection(settings),
    autoFinalize:
      typeof autoFinalize === 'boolean'
        ? autoFinalize
        : STRIPE_SETTING_DEFAULTS.autoFinalize,
    automaticTax:
      typeof automaticTax === 'boolean'
        ? automaticTax
        : STRIPE_SETTING_DEFAULTS.automaticTax,
    keyOnFile: typeof stripeSecretKey === 'string' && stripeSecretKey !== '',
    taxBehavior: isTaxBehavior(taxBehavior)
      ? taxBehavior
      : STRIPE_SETTING_DEFAULTS.taxBehavior,
  };
}

/**
 * Whether the connector holds what connects Stripe, so that a save with no key
 * typed keeps it: a key, or the Stripe App's authorization while it still works. A
 * lost connection holds nothing that works, and only a key, or connecting through
 * the app again, connects it.
 */
export function hasCredentialOnFile(
  settings: StripeSettings,
  lost: boolean,
): boolean {
  return settings.keyOnFile || (settings.app !== undefined && !lost);
}

/**
 * Which Stripe account a restricted key reaches, read from its prefix as the
 * connector reads it: `rk_live_` the live account, `rk_test_` a test one; any
 * other key is none yet.
 */
export function getKeyMode(key: string): 'live' | 'test' | undefined {
  if (key.startsWith('rk_live_')) {
    return 'live';
  }

  return key.startsWith('rk_test_') ? 'test' : undefined;
}
