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
// Stripe App: the redirect URI the app declares (api/ee/stripe-app). Once the
// app is installed, Stripe adds a code, with Kaiten's state when the install
// started here (one started from the Stripe App Marketplace, or from a tab
// whose state is gone, brings a code alone); a decline brings
// error=access_denied instead.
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
      getTitle: () => i18n.t('Cloud.StripeApp.Callback.breadcrumb'),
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
