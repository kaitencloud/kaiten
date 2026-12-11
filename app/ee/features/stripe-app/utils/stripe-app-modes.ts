import type { BillingProvider } from '@/api-client';
import type { ProviderStanding } from '@/domains/billing';

/** The two kinds of Stripe account, in the words of the console's translations. */
export type StripeMode = 'live' | 'test';

/** The modes this deployment offers the Stripe App in, test first. */
export function offeredModes(
  provider: BillingProvider | undefined,
): StripeMode[] {
  const oauth = provider?.oauth;
  if (!oauth) {
    return [];
  }

  return [
    ...(oauth.test ? (['test'] as const) : []),
    ...(oauth.live ? (['live'] as const) : []),
  ];
}

/**
 * The mode a connection starts in: the one asked for when it is offered (a lost
 * connection's, or a key's being replaced), else a test account, which charges
 * nothing, else the only one there is.
 */
export function initialMode(
  modes: readonly StripeMode[],
  livemode: boolean | undefined,
): StripeMode | undefined {
  const asked = livemode === undefined ? undefined : livemode ? 'live' : 'test';
  if (asked && modes.includes(asked)) {
    return asked;
  }

  return modes.includes('test') ? 'test' : modes[0];
}

/**
 * What the Stripe App offers where Stripe stands: to connect it, to replace the key
 * that connects it, or nothing (connected through the app already, lost, which its
 * notice deals with, or not to be connected here).
 */
export function appOffer(
  standing: ProviderStanding | undefined,
  provider: BillingProvider | undefined,
): 'connect' | 'replaceKey' | undefined {
  if (standing?.state === 'available') {
    return 'connect';
  }
  if (standing?.state === 'connected' && provider?.connectionKind !== 'OAUTH') {
    return 'replaceKey';
  }

  return undefined;
}
