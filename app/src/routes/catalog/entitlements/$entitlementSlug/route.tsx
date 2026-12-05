import { isApiError, isProblemCode } from '@/lib/errors';
import {
  requireAiAccess,
  useAiAccess,
  isAiEntitlement,
} from '@/domains/ai-credits';
import { useSuspenseQuery } from '@tanstack/react-query';
import {
  createFileRoute,
  notFound,
  Outlet,
  useRouterState,
} from '@tanstack/react-router';
import { Suspense } from 'react';
import { z } from 'zod';
import {
  EntitlementDetailPageContent,
  EntitlementFormDialog,
  entitlementGroupsQueryOptions,
  entitlementQueryOptions,
} from '@/features/entitlements';
import { useRouteDialog } from '@/hooks/use-route-dialog';

const entitlementDetailSearchSchema = z
  .object({
    mode: z.enum(['configure']).optional(),
  })
  .loose();

export const Route = createFileRoute('/catalog/entitlements/$entitlementSlug')({
  component: EntitlementDetailRouteLayout,
  validateSearch: (search) => entitlementDetailSearchSchema.parse(search),
  beforeLoad: async ({ context, params: { entitlementSlug } }) => {
    const entitlement = await context.queryClient
      .ensureQueryData(entitlementQueryOptions(entitlementSlug))
      .catch((error: unknown) => {
        // A disabled server can refuse the generic target before returning its type.
        if (
          isApiError(error) &&
          isProblemCode(
            (error.data as { code?: string } | null)?.code,
            'AIUsage.Disabled',
          )
        )
          throw notFound();
        throw error;
      });

    if (isAiEntitlement(entitlement.type))
      await requireAiAccess(context.queryClient);
    return { getTitle: () => entitlement.name };
  },
  loader: ({ context, params }) =>
    Promise.all([
      context.queryClient.ensureQueryData(
        entitlementQueryOptions(params.entitlementSlug),
      ),
      context.queryClient.ensureQueryData(entitlementGroupsQueryOptions),
    ]),
});

function EntitlementDetailRouteLayout() {
  const access = useAiAccess();
  const { entitlementSlug } = Route.useParams();
  const search = Route.useSearch();

  const { data: entitlement } = useSuspenseQuery(
    entitlementQueryOptions(entitlementSlug),
  );

  // The dialog stands over any tab of the page, so it is told the path it is on, and the page
  // beneath it is that path without `mode`, never the root of the entitlement.
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const dialog = useRouteDialog({ pathname, search: { mode: 'configure' } });
  const closeConfigure = () => {
    dialog.leave({
      search: (previous) => ({ ...previous, mode: undefined }),
      to: '.',
    });
  };

  if (isAiEntitlement(entitlement.type) && !access.available) return null;
  return (
    <EntitlementDetailPageContent
      entitlement={entitlement}
      entitlementSlug={entitlementSlug}
    >
      {search.mode === 'configure' ? (
        <EntitlementFormDialog
          open
          entitlement={entitlement}
          onSuccess={closeConfigure}
          onOpenChange={(open) => {
            if (!open) {
              closeConfigure();
            }
          }}
        />
      ) : null}
      <Suspense fallback={null}>
        <Outlet />
      </Suspense>
    </EntitlementDetailPageContent>
  );
}
