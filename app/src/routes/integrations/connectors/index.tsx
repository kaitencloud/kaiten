import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { STRIPE_CONNECTOR_ROUTE_ID } from '@/domains/billing';
import {
  attioSettingsQueryOptions,
  ConnectorsPageContent,
  ConnectorsPageShell,
  MCP_SERVER_ASSISTANT,
} from '@/features/connectors';

export const Route = createFileRoute('/integrations/connectors/')({
  component: IntegrationsConnectorsIndexRoute,
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(attioSettingsQueryOptions),
});

function IntegrationsConnectorsIndexRoute() {
  const navigate = useNavigate();
  const { data: attioSettings } = useSuspenseQuery(attioSettingsQueryOptions);

  return (
    <ConnectorsPageShell>
      <ConnectorsPageContent
        attioSettings={attioSettings}
        onOpenDetail={() => {
          navigate({
            to: '/integrations/connectors/$connectorId',
            params: { connectorId: 'attio' },
          });
        }}
        onOpenMcpServer={() => {
          navigate({
            to: '/integrations/connectors/$connectorId',
            params: { connectorId: MCP_SERVER_ASSISTANT.id },
          });
        }}
        onOpenStripe={() => {
          navigate({
            to: '/integrations/connectors/$connectorId',
            params: { connectorId: STRIPE_CONNECTOR_ROUTE_ID },
          });
        }}
      />
    </ConnectorsPageShell>
  );
}
