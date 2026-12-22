import { createFileRoute } from '@tanstack/react-router';
import {
  FeatureFlagDetailOverviewTab,
  LinkToFeatureDialog,
} from '@/features/feature-flags';
import { useRouteDialog } from '@/hooks/use-route-dialog';

export const Route = createFileRoute(
  '/feature-flags/$featureFlagSlug/link-feature',
)({
  component: LinkFeatureRoute,
  pendingComponent: () => null,
});

// The page of a flag has tabs, so the dialog route draws the Overview again, with the dialog
// over it.
function LinkFeatureRoute() {
  const { featureFlagSlug } = Route.useParams();
  // The path of this route, built from its param and not the router's current one: the dialog is
  // still drawn while the page the person went back to loads.
  const dialog = useRouteDialog({
    pathname: `/feature-flags/${featureFlagSlug}/link-feature`,
  });

  return (
    <>
      <FeatureFlagDetailOverviewTab />
      <LinkToFeatureDialog
        flagSlug={featureFlagSlug}
        key={featureFlagSlug}
        onOpenChange={(open) => {
          if (!open) {
            dialog.leave({
              params: { featureFlagSlug },
              search: (previous) => previous,
              to: '/feature-flags/$featureFlagSlug',
            });
          }
        }}
        open
      />
    </>
  );
}
