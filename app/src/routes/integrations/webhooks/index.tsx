import { createFileRoute } from '@tanstack/react-router';
import {
  readWebhooksPageSearch,
  WebhookList,
  webhooksQueryOptions,
} from '@/features/webhooks';

export const Route = createFileRoute('/integrations/webhooks/')({
  component: IntegrationsWebhooksEventRoute,
  validateSearch: readWebhooksPageSearch,
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(webhooksQueryOptions),
});

function IntegrationsWebhooksEventRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <WebhookList
      search={search}
      onViewChange={(view) =>
        navigate({
          search: view === 'matrix' ? { view, unheard: search.unheard } : {},
        })
      }
      onUnheardChange={(unheard) =>
        navigate({
          replace: true,
          search: { view: 'matrix', ...(unheard ? { unheard: true } : {}) },
        })
      }
    />
  );
}
