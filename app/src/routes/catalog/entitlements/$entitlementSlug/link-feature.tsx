import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Navigate } from '@tanstack/react-router';
import { isCombinedEntitlement } from '@/domains/entitlement-usage';
import {
  EntitlementDetailOverviewTab,
  entitlementQueryOptions,
  LinkToFeatureDialog,
} from '@/features/entitlements';
import { useRouteDialog } from '@/hooks/use-route-dialog';

export const Route = createFileRoute(
  '/catalog/entitlements/$entitlementSlug/link-feature',
)({
  component: LinkFeatureRoute,
  pendingComponent: () => null,
});

// The page of an entitlement has tabs, so the dialog route draws the Overview again, with the
// dialog over it.
function LinkFeatureRoute() {
  const { entitlementSlug } = Route.useParams();
  // The entitlement the layout route has read.
  const { data: entitlement } = useSuspenseQuery(
    entitlementQueryOptions(entitlementSlug),
  );
  // The path of this route, built from its param and not the router's current one: the dialog is
  // still drawn while the page the person went back to loads.
  const dialog = useRouteDialog({
    pathname: `/catalog/entitlements/${entitlementSlug}/link-feature`,
  });

  // A combined entitlement is never linked, so its address can open nothing.
  if (isCombinedEntitlement(entitlement)) {
    return (
      <Navigate
        params={{ entitlementSlug }}
        replace
        search={(previous) => previous}
        to="/catalog/entitlements/$entitlementSlug"
      />
    );
  }

  return (
    <>
      <EntitlementDetailOverviewTab />
      <LinkToFeatureDialog
        entitlementSlug={entitlementSlug}
        key={entitlementSlug}
        onOpenChange={(open) => {
          if (!open) {
            dialog.leave({
              params: { entitlementSlug },
              search: (previous) => previous,
              to: '/catalog/entitlements/$entitlementSlug',
            });
          }
        }}
        open
      />
    </>
  );
}
