import { createFileRoute, Outlet } from '@tanstack/react-router';
import { Suspense } from 'react';
import {
  FeatureDetailPage,
  featureHistoryQueryOptions,
  featureQueryOptions,
} from '@/features/feature-catalog';

export const Route = createFileRoute('/catalog/features/$featureSlug')({
  component: FeatureDetailRouteLayout,
  // The Feature is what the page cannot be drawn without, so it is awaited and a refusal of
  // it is the error of the route. The timeline reads its own feed and draws its own states,
  // so its first page is only started here, beside the Feature and without waiting for it: a
  // slow history shows the timeline's skeleton under a page that is already drawn.
  beforeLoad: async ({ context, params: { featureSlug } }) => {
    void context.queryClient.prefetchInfiniteQuery(
      featureHistoryQueryOptions(featureSlug),
    );
    const feature = await context.queryClient.ensureQueryData(
      featureQueryOptions(featureSlug),
    );

    return { getTitle: () => feature.name };
  },
});

function FeatureDetailRouteLayout() {
  const { featureSlug } = Route.useParams();

  return (
    <FeatureDetailPage featureSlug={featureSlug}>
      <Suspense fallback={null}>
        <Outlet />
      </Suspense>
    </FeatureDetailPage>
  );
}
