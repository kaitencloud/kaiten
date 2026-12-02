import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Outlet, useNavigate } from '@tanstack/react-router';
import { Suspense } from 'react';
import { z } from 'zod';
import {
  FeatureDetailPage,
  FeatureFormDialog,
  featureHistoryQueryOptions,
  featureQueryOptions,
} from '@/features/feature-catalog';

// `?mode=configure` opens the edit dialog over the page. `.loose()` keeps any other
// parameter of the address.
const featureDetailSearchSchema = z
  .object({ mode: z.enum(['configure']).optional() })
  .loose();

export const Route = createFileRoute('/catalog/features/$featureSlug')({
  component: FeatureDetailRouteLayout,
  validateSearch: (search) => featureDetailSearchSchema.parse(search),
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
  const navigate = useNavigate();
  const { featureSlug } = Route.useParams();
  const search = Route.useSearch();
  const { data: feature } = useSuspenseQuery(featureQueryOptions(featureSlug));

  // Back to the page, with no search: the `mode` goes with the rest.
  const closeConfigure = () => {
    void navigate({
      params: { featureSlug },
      to: '/catalog/features/$featureSlug',
    });
  };

  return (
    <FeatureDetailPage featureSlug={featureSlug}>
      {search.mode === 'configure' ? (
        <FeatureFormDialog
          open
          feature={feature}
          onOpenChange={(open) => {
            if (!open) {
              closeConfigure();
            }
          }}
          onSuccess={closeConfigure}
        />
      ) : null}
      <Suspense fallback={null}>
        <Outlet />
      </Suspense>
    </FeatureDetailPage>
  );
}
