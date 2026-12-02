import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import {
  FeatureDetailPage,
  FeatureFormDialog,
  featureQueryOptions,
  startFeatureHistoryRead,
} from '@/features/feature-catalog';
import { useRouteDialog } from '@/hooks/use-route-dialog';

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
  beforeLoad: async ({ cause, context, params: { featureSlug } }) => {
    startFeatureHistoryRead(context.queryClient, featureSlug, cause);
    const feature = await context.queryClient.ensureQueryData(
      featureQueryOptions(featureSlug),
    );

    return { getTitle: () => feature.name };
  },
});

function FeatureDetailRouteLayout() {
  const { featureSlug } = Route.useParams();
  const search = Route.useSearch();
  const { data: feature } = useSuspenseQuery(featureQueryOptions(featureSlug));
  const dialog = useRouteDialog({
    pathname: `/catalog/features/${featureSlug}`,
    search: { mode: 'configure' },
  });

  // The page is what lies beneath the dialog, with no search: the `mode` goes with the rest. The
  // dialog goes back to where it was opened from, this page or the list whose row opened it.
  const leave = () =>
    dialog.leave({
      params: { featureSlug },
      to: '/catalog/features/$featureSlug',
    });

  return (
    <FeatureDetailPage featureSlug={featureSlug}>
      {search.mode === 'configure' ? (
        <FeatureFormDialog
          open
          feature={feature}
          onOpenChange={(open) => {
            if (!open) {
              leave();
            }
          }}
          onSuccess={leave}
        />
      ) : null}
    </FeatureDetailPage>
  );
}
