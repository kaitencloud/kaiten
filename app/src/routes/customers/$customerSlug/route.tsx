import { createFileRoute, Outlet, useNavigate } from '@tanstack/react-router';
import { Suspense } from 'react';
import { z } from 'zod';
import {
  CustomerDetailPageContent,
  customerQueryOptions,
  getCustomerDetailTarget,
} from '@/features/customers';

// `kaiten_setup_session` is what Stripe's page brings the customer back with once a
// payment method is saved: the page checks it with the API, then drops it. The
// fields of the customer are edited in place on the page, so no address opens
// an edit dialog.
const customerDetailSearchSchema = z
  .object({
    kaiten_setup_session: z.string().min(1).optional().catch(undefined),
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
      <Suspense fallback={null}>
        <Outlet />
      </Suspense>
    </CustomerDetailPageContent>
  );
}
