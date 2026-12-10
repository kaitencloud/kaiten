import { isApiError, isProblemCode } from '@/lib/errors';
import {
  requireAiAccess,
  useAiAccess,
  isAiEntitlement,
} from '@/domains/ai-credits';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, notFound, Outlet } from '@tanstack/react-router';
import { Suspense } from 'react';
import {
  EntitlementDetailPageContent,
  entitlementGroupsQueryOptions,
  entitlementQueryOptions,
} from '@/features/entitlements';

// The values of the entitlement are edited in place on its page, so no address
// opens an edit dialog: an old `?mode=configure` link lands on the page.
export const Route = createFileRoute('/catalog/entitlements/$entitlementSlug')({
  component: EntitlementDetailRouteLayout,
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

  const { data: entitlement } = useSuspenseQuery(
    entitlementQueryOptions(entitlementSlug),
  );

  if (isAiEntitlement(entitlement.type) && !access.available) return null;
  return (
    <EntitlementDetailPageContent
      entitlement={entitlement}
      entitlementSlug={entitlementSlug}
    >
      <Suspense fallback={null}>
        <Outlet />
      </Suspense>
    </EntitlementDetailPageContent>
  );
}
