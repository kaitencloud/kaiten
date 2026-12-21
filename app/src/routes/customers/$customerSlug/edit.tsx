import { createFileRoute, redirect } from '@tanstack/react-router';
import { getCustomerDetailTarget } from '@/features/customers';

// An old link to edit a customer: its fields are edited in place on its page,
// which this leads to.
export const buildCustomerDetailEditRedirect = (customerSlug: string) => ({
  ...getCustomerDetailTarget(customerSlug),
  replace: true,
});

export const Route = createFileRoute('/customers/$customerSlug/edit')({
  beforeLoad: ({ params: { customerSlug } }) => {
    throw redirect(buildCustomerDetailEditRedirect(customerSlug));
  },
});
