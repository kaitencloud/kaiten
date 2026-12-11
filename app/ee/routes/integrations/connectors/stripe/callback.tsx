import { createFileRoute } from '@tanstack/react-router';
import { useCallback } from 'react';
import {
  BillingNotFound,
  requireBillingCapability,
  STRIPE_CONNECTOR_ROUTE_ID,
} from '@/domains/billing';
import i18n from '@/lib/i18n/config';
import {
  readStripeAppReturn,
  StripeAppCallback,
  validateStripeAppCallbackSearch,
} from '../../../../features/stripe-app';

// Where Stripe sends the person back once they chose an account for Kaiten's
// Stripe App: the redirect URI the app declares (api/ee/stripe-app). Stripe
// adds the code and the state to exchange, or nothing when the person declined.
export const Route = createFileRoute(
  '/integrations/connectors/stripe/callback',
)({
  validateSearch: validateStripeAppCallbackSearch,
  // Stripe is a billing connector, as on its own page: where billing is not
  // there, the page says why instead of failing.
  notFoundComponent: BillingNotFound,
  beforeLoad: async ({ context }) => {
    await requireBillingCapability(context.queryClient);

    return {
      getTitle: () =>
        i18n.t('Pages.Integrations.Connectors.Stripe.App.Callback.breadcrumb'),
    };
  },
  component: StripeAppCallbackRoute,
});

function StripeAppCallbackRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onConnected = useCallback(() => {
    void navigate({
      params: { connectorId: STRIPE_CONNECTOR_ROUTE_ID },
      replace: true,
      to: '/integrations/connectors/$connectorId',
    });
  }, [navigate]);

  return (
    <StripeAppCallback
      onConnected={onConnected}
      returned={readStripeAppReturn(search)}
    />
  );
}
