import type { ProviderStanding } from '@/domains/billing';
import type { ConnectorMeta } from '../../types';

/**
 * Where Stripe stands, as the catalog and the page draw it: connected, lost (on,
 * and to be connected again), free to be, or not usable here, with why under its
 * name. A deployment whose API does not list it at all gets the generic reason.
 * Until the capabilities are in, the catalog keeps its entry rather than claim
 * that Stripe is unavailable for the length of a request.
 */
export function getStripeStatus(
  standing: ProviderStanding | undefined,
): Pick<ConnectorMeta, 'note' | 'status'> {
  if (!standing) {
    return { status: 'available' };
  }
  switch (standing.state) {
    case 'connected':
      return { status: 'connected' };
    case 'lost':
      return {
        note: 'Pages.Integrations.Connectors.Stripe.Lost.tile',
        status: 'lost',
      };
    case 'available':
      return { status: 'available' };
    case 'unavailable':
      return {
        note: `Pages.Integrations.Connectors.Stripe.Unavailable.${standing.reason}.tile`,
        status: 'unavailable',
      };
    default:
      return {
        note: 'Pages.Integrations.Connectors.Stripe.Unavailable.UNKNOWN.tile',
        status: 'unavailable',
      };
  }
}
