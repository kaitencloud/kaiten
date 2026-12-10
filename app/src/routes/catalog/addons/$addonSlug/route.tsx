import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Outlet } from '@tanstack/react-router';
import { Suspense } from 'react';
import { BillingNotFound, getAddonTitle } from '@/domains/billing';
import { AddonDetailPage, addonQueryOptions } from '@/features/addons';

export const Route = createFileRoute('/catalog/addons/$addonSlug')({
  component: AddonDetailRouteLayout,
  notFoundComponent: BillingNotFound,
  beforeLoad: async ({ context, params: { addonSlug } }) => {
    const addon = await context.queryClient.ensureQueryData(
      addonQueryOptions(addonSlug),
    );

    return { getTitle: () => getAddonTitle(addon) };
  },
  loader: ({ context, params: { addonSlug } }) =>
    context.queryClient.ensureQueryData(addonQueryOptions(addonSlug)),
});

// The page of one version, around the tab its child route renders: its overview, what
// it grants, what it is sold for, or the licenses it fits. A tab loads its own data, so
// that one the session may not read never blanks the page. The values of the version
// are edited in place on its overview, so no address opens an edit dialog.
function AddonDetailRouteLayout() {
  const { addonSlug } = Route.useParams();
  const { data: addon } = useSuspenseQuery(addonQueryOptions(addonSlug));

  return (
    <AddonDetailPage addon={addon} addonSlug={addonSlug}>
      <Suspense fallback={null}>
        <Outlet />
      </Suspense>
    </AddonDetailPage>
  );
}
