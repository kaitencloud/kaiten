import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router';
import {
  BillingNotFound,
  requireBillingCapability,
  STRIPE_CONNECTOR_ROUTE_ID,
} from '@/domains/billing';
import {
  ATTIO_CONNECTOR,
  AttioConnectorDetail,
  attioSettingsQueryOptions,
  MCP_SERVER_ASSISTANT,
  McpServerDetail,
  STRIPE_CONNECTOR,
  StripeConnectorDetail,
  stripeSettingsQueryOptions,
} from '@/features/connectors';
import i18n from '@/lib/i18n/config';

export const Route = createFileRoute('/integrations/connectors/$connectorId')({
  component: IntegrationsConnectorDetailRoute,
  // Stripe is a billing connector: where billing is not there, a link to its page
  // explains why instead of failing.
  notFoundComponent: BillingNotFound,
  beforeLoad: async ({ context, params }) => {
    if (params.connectorId === STRIPE_CONNECTOR_ROUTE_ID) {
      await requireBillingCapability(context.queryClient);
    }

    return {
      getTitle: () => {
        if (params.connectorId === STRIPE_CONNECTOR_ROUTE_ID) {
          return STRIPE_CONNECTOR.name;
        }
        return params.connectorId === MCP_SERVER_ASSISTANT.id
          ? i18n.t(MCP_SERVER_ASSISTANT.name)
          : ATTIO_CONNECTOR.name;
      },
    };
  },
  loader: async ({ context, params }) => {
    // Stripe is connected on its own page, so the page opens connected or not.
    if (params.connectorId === STRIPE_CONNECTOR_ROUTE_ID) {
      await context.queryClient.ensureQueryData(stripeSettingsQueryOptions);

      return;
    }
    // The MCP server's page reads the deployment's configuration and nothing of the API.
    if (params.connectorId === MCP_SERVER_ASSISTANT.id) {
      return;
    }
    // Attio is connected by the wizard of the index: the detail page needs it connected,
    // and anything else falls back to the index.
    if (params.connectorId !== 'attio') {
      throw redirect({ to: '/integrations/connectors' });
    }

    const attioSettings = await context.queryClient.ensureQueryData(
      attioSettingsQueryOptions,
    );
    if (attioSettings == null) {
      throw redirect({ to: '/integrations/connectors' });
    }
  },
});

function IntegrationsConnectorDetailRoute() {
  const { connectorId } = Route.useParams();

  if (connectorId === MCP_SERVER_ASSISTANT.id) {
    return <McpServerDetail />;
  }

  return connectorId === STRIPE_CONNECTOR_ROUTE_ID ? (
    <StripeConnectorRoute />
  ) : (
    <AttioConnectorRoute />
  );
}

function StripeConnectorRoute() {
  const { data: stripeSettings } = useSuspenseQuery(stripeSettingsQueryOptions);

  return <StripeConnectorDetail stripeSettings={stripeSettings} />;
}

function AttioConnectorRoute() {
  const navigate = useNavigate();
  const { data: attioSettings } = useSuspenseQuery(attioSettingsQueryOptions);

  return (
    <AttioConnectorDetail
      attioSettings={attioSettings}
      onDisconnect={() => {
        navigate({ to: '/integrations/connectors' });
      }}
    />
  );
}
