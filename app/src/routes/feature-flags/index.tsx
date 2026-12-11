import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, stripSearchParams } from '@tanstack/react-router';
import { z } from 'zod';
import {
  FeatureFlagsPageContent,
  featureFlagsQueryOptions,
  SIGNAL_FILTERS,
  type SignalFilter,
} from '@/features/feature-flags';
import {
  DASHBOARD_SUMMARY_RANGES,
  type DashboardSummaryRange,
} from '@/domains/instance-standing';

const featureFlagsSearchSchema = z.object({
  view: z.enum(['list', 'table']).optional(),
  range: z.enum(DASHBOARD_SUMMARY_RANGES).optional(),
  signal: z.enum(SIGNAL_FILTERS).optional(),
});

export const Route = createFileRoute('/feature-flags/')({
  component: FeatureFlagsComponent,
  validateSearch: (search) => featureFlagsSearchSchema.parse(search),
  search: {
    middlewares: [
      stripSearchParams<z.infer<typeof featureFlagsSearchSchema>>({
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
  const handleViewModeChange = (view: 'list' | 'table') =>
    navigate({
      replace: true,
      search: (previous) => ({
        ...previous,
        view: view === 'table' ? undefined : view,
      }),
    });
  const handleRangeChange = (range: DashboardSummaryRange) =>
    navigate({
      replace: true,
      search: (previous) => ({
        ...previous,
        range: range === '30d' ? undefined : range,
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
      viewMode={search.view ?? 'table'}
      onViewModeChange={handleViewModeChange}
      range={search.range ?? '30d'}
      onRangeChange={handleRangeChange}
      signal={search.signal}
      onSignalChange={handleSignalChange}
    />
  );
}
