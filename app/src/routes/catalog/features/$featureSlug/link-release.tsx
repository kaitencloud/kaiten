import { createFileRoute } from '@tanstack/react-router';
import { LinkFeatureReleaseDialog } from '@/features/feature-catalog';
import { useRouteDialog } from '@/hooks/use-route-dialog';

export const Route = createFileRoute(
  '/catalog/features/$featureSlug/link-release',
)({
  component: LinkReleaseRoute,
  pendingComponent: () => null,
});

function LinkReleaseRoute() {
  const { featureSlug } = Route.useParams();
  // The path of this route, built from its param and not the router's current one: the dialog is
  // still drawn while the page the person went back to loads.
  const dialog = useRouteDialog({
    pathname: `/catalog/features/${featureSlug}/link-release`,
  });

  return (
    <LinkFeatureReleaseDialog
      featureSlug={featureSlug}
      key={featureSlug}
      // The page of the Feature is what stands beneath, with the search of the address.
      onOpenChange={(open) => {
        if (!open) {
          dialog.leave({
            params: { featureSlug },
            search: (previous) => previous,
            to: '/catalog/features/$featureSlug',
          });
        }
      }}
      open
    />
  );
}
