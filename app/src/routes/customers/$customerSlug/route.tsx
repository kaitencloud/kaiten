import { useSuspenseQuery } from '@tanstack/react-query';
import {
  createFileRoute,
  Outlet,
  useNavigate,
  useRouterState,
} from '@tanstack/react-router';
import { Suspense } from 'react';
import { z } from 'zod';
import {
  CustomerDetailPageContent,
  CustomerFormDialog,
  customerQueryOptions,
  getCustomerDetailTarget,
} from '@/features/customers';
import { useRouteDialog } from '@/hooks/use-route-dialog';

// `kaiten_setup_session` is what Stripe's page brings the customer back with once a
// payment method is saved: the page checks it with the API, then drops it.
const customerDetailSearchSchema = z
  .object({
    kaiten_setup_session: z.string().min(1).optional().catch(undefined),
    mode: z.enum(['configure']).optional(),
  })
  .loose();

export const Route = createFileRoute('/customers/$customerSlug')({
  component: CustomerDetailRouteLayout,
  validateSearch: (search) => customerDetailSearchSchema.parse(search),
  beforeLoad: async ({ context, params: { customerSlug } }) => {
    const customer = await context.queryClient.ensureQueryData(
      customerQueryOptions(customerSlug),
    );

    return { getTitle: () => customer.name };
  },
  loader: ({ context, params: { customerSlug } }) => {
    return context.queryClient.ensureQueryData(
      customerQueryOptions(customerSlug),
    );
  },
});

function CustomerDetailRouteLayout() {
  const navigate = useNavigate();
  const { customerSlug } = Route.useParams();
  const search = Route.useSearch();

  const { data: customer } = useSuspenseQuery(
    customerQueryOptions(customerSlug),
  );

  // The dialog stands over any path of the page (its /overview, or the dialog that creates an
  // instance), so it is told the one it is on, and the page beneath it is that path without
  // `mode`, never the root of the customer.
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

  const dropSetupSession = () => {
    navigate({
      ...getCustomerDetailTarget(customerSlug),
      replace: true,
      search: (previous) => ({ ...previous, kaiten_setup_session: undefined }),
    });
  };

  return (
    <CustomerDetailPageContent
      customerSlug={customerSlug}
      onSetupHandled={dropSetupSession}
      setupSessionId={search.kaiten_setup_session}
    >
      {search.mode === 'configure' ? (
        <CustomerFormDialog
          open
          customer={customer}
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
    </CustomerDetailPageContent>
  );
}
