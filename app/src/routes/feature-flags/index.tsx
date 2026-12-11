import { useSuspenseQuery } from '@tanstack/react-query';
import {
  createFileRoute,
  stripSearchParams,
  type SearchSchemaInput,
} from '@tanstack/react-router';
import {
  FeatureFlagsPageContent,
  featureFlagsQueryOptions,
  readFeatureFlagsSearch,
  type FeatureFlagsSearch,
  type FeatureFlagsSearchInput,
  type SignalFilter,
} from '@/features/feature-flags';
import { type DashboardSummaryRange } from '@/domains/instance-standing';

export const Route = createFileRoute('/feature-flags/')({
  component: FeatureFlagsComponent,
  validateSearch: (search: FeatureFlagsSearchInput & SearchSchemaInput) =>
    readFeatureFlagsSearch(search),
  search: {
    middlewares: [
      stripSearchParams<FeatureFlagsSearch>({
        view: 'table',
        range: '30d',
      }),
    ],
  },
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(featureFlagsQueryOptions),
});

function FeatureFlagsComponent() {
  const navigate = Route.useNavigate();
  const search = Route.useSearch();
  const { data: featureFlags } = useSuspenseQuery(featureFlagsQueryOptions);
  const handleViewModeChange = (view: 'list' | 'table' | 'calendar') =>
    navigate({
      replace: true,
      search: (previous) =>
        view === 'calendar'
          ? { view }
          : { ...previous, view, state: undefined },
    });
  const handleRangeChange = (range: DashboardSummaryRange) =>
    navigate({
      replace: true,
      search: (previous) => ({
        ...previous,
        range,
      }),
    });
  const handleSignalChange = (signal: SignalFilter | undefined) =>
    navigate({
      replace: true,
      search: (previous) => ({ ...previous, signal }),
    });
  return (
    <FeatureFlagsPageContent
      featureFlags={featureFlags?.items ?? []}
      viewMode={search.view}
      onViewModeChange={handleViewModeChange}
      range={search.range ?? '30d'}
      onRangeChange={handleRangeChange}
      signal={search.signal}
      onSignalChange={handleSignalChange}
      rolloutState={search.state}
      onRolloutStateChange={(state) =>
        navigate({ replace: true, search: { view: 'calendar', state } })
      }
    />
  );
}
