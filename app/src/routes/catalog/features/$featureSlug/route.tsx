import {
  createFileRoute,
  Outlet,
  trimPathRight,
  useRouter,
} from '@tanstack/react-router';
import { Suspense } from 'react';
import {
  FeatureDetailPage,
  featureDetailSearchSchema,
  featureQueryOptions,
  startFeatureHistoryRead,
} from '@/features/feature-catalog';

export const Route = createFileRoute('/catalog/features/$featureSlug')({
  component: FeatureDetailRoute,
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

// The page is where a Feature is edited, field by field: it has no edit dialog, and a
// `?mode=configure` left in an old link is ignored. It is drawn by this layout, so that the
// dialogs its child routes open (the ones that link) stand over a page that stays where it was.
// Whether each card of links shows the ended ones is in the address. A switch turned takes the
// place of the current entry, so that the back button leaves the page and not the last toggle,
// and leaves the page scrolled where it is.
//
// A switch can be turned after a link to another page was followed, while this one is still drawn.
// The navigation on its way wins and the switch does nothing: the person has asked to leave, and
// the router already reads params and search from where it is going, so a write here would build
// its address from that page's, or take its place in the history.
function FeatureDetailRoute() {
  const { featureSlug } = Route.useParams();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const router = useRouter();

  const onSearchChange = (change: typeof search) => {
    const page = router.buildLocation({
      params: { featureSlug },
      to: Route.fullPath,
    });
    // An address typed with a trailing slash keeps it, and is this page all the same.
    if (trimPathRight(router.latestLocation.pathname) !== page.pathname) {
      return;
    }
    void navigate({
      replace: true,
      resetScroll: false,
      search: (previous) => ({ ...previous, ...change }),
    });
  };

  return (
    <FeatureDetailPage
      featureSlug={featureSlug}
      onSearchChange={onSearchChange}
      search={search}
    >
      <Suspense fallback={null}>
        <Outlet />
      </Suspense>
    </FeatureDetailPage>
  );
}
