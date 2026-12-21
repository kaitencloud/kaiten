import { createFileRoute, Outlet } from '@tanstack/react-router';
import { Suspense } from 'react';
import {
  FeatureDetailPage,
  featureQueryOptions,
  startFeatureHistoryRead,
} from '@/features/feature-catalog';

export const Route = createFileRoute('/catalog/features/$featureSlug')({
  component: FeatureDetailRoute,
  // The Feature is what the page cannot be drawn without, so it is awaited and a refusal of
  // it is the error of the route. The timeline reads its own feed and draws its own states,
  // so its first page is only started here, beside the Feature and without waiting for it: a
  // slow history shows the timeline's skeleton under a page that is already drawn.
  beforeLoad: async ({ cause, context, params: { featureSlug } }) => {
    startFeatureHistoryRead(context.queryClient, featureSlug, cause);
    const feature = await context.queryClient.ensureQueryData(
      featureQueryOptions(featureSlug),
    );

    return { getTitle: () => feature.name };
  },
});

// The page is where a Feature is edited, field by field: it has no edit dialog, and a
// `?mode=configure` left in an old link is ignored. It is drawn by this layout, so that the
// dialogs its child routes open (the ones that link) stand over a page that stays where it was.
function FeatureDetailRoute() {
  const { featureSlug } = Route.useParams();

  return (
    <FeatureDetailPage featureSlug={featureSlug}>
      <Suspense fallback={null}>
        <Outlet />
      </Suspense>
    </FeatureDetailPage>
  );
}
