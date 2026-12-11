import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import {
  FeatureFlagsPageContent,
  featureFlagsQueryOptions,
} from '@/features/feature-flags';

const featureFlagsSearchSchema = z.object({
  view: z.enum(['list', 'table', 'calendar']).optional(),
  state: z
    .enum(['running', 'scheduled', 'complete'])
    .optional()
    .catch(undefined),
});

export const Route = createFileRoute('/feature-flags/')({
  component: FeatureFlagsComponent,
  validateSearch: (search) => {
    const parsed = featureFlagsSearchSchema.parse(search);
    return parsed.view === 'calendar' ? parsed : { view: parsed.view };
  },
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(featureFlagsQueryOptions),
});

function FeatureFlagsComponent() {
  const navigate = Route.useNavigate();
  const search = Route.useSearch();
  const { data: featureFlags } = useSuspenseQuery(featureFlagsQueryOptions);
  const viewMode = search.view ?? 'table';

  const handleViewModeChange = (nextView: 'list' | 'table' | 'calendar') => {
    navigate({
      replace: true,
      search: nextView === 'table' ? {} : { view: nextView },
    });
  };

  return (
    <FeatureFlagsPageContent
      featureFlags={featureFlags?.items ?? []}
      viewMode={viewMode}
      onViewModeChange={handleViewModeChange}
      rolloutState={search.state}
      onRolloutStateChange={(state) =>
        navigate({ replace: true, search: { view: 'calendar', state } })
      }
    />
  );
}
