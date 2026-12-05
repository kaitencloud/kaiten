import { createFileRoute, notFound, redirect } from '@tanstack/react-router';
import {
  ensurePublishableKey,
  PublishableKeyFormDialog,
} from '@/features/publishable-keys';
import { useRouteDialog } from '@/hooks/use-route-dialog';

export const Route = createFileRoute(
  '/integrations/publishable-keys/$keyId/edit',
)({
  component: EditPublishableKeyRoute,
  pendingComponent: () => null,
  // The key is read from the list the page holds, or from the API when a link opens
  // the dialog first. A key that is not there is a page that does not exist, and a key
  // that was revoked takes no edit: the list is where it goes.
  beforeLoad: async ({ context, params: { keyId } }) => {
    const publishableKey = await ensurePublishableKey(
      context.queryClient,
      keyId,
    );

    if (!publishableKey) {
      throw notFound();
    }
    if (publishableKey.revokedAt) {
      throw redirect({
        search: (previous) => previous,
        to: '/integrations/publishable-keys',
      });
    }

    return { getTitle: () => publishableKey.label, publishableKey };
  },
});

function EditPublishableKeyRoute() {
  const { keyId } = Route.useParams();
  const { publishableKey } = Route.useRouteContext();
  // The address of this dialog, built from the params as the router gives them: the path of the
  // route holds `$keyId`, which no address equals, and the router's current pathname follows the
  // person while the page they went back to loads.
  const dialog = useRouteDialog({
    pathname: `/integrations/publishable-keys/${keyId}/edit`,
  });

  return (
    <PublishableKeyFormDialog
      onClose={() => {
        // The list under the dialog is the page beneath it, with the search it has.
        dialog.leave({
          search: (previous) => previous,
          to: '/integrations/publishable-keys',
        });
      }}
      publishableKey={publishableKey}
    />
  );
}
