import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import type { Instance } from '@/api-client';
import {
  customerQueryOptions,
  getCustomerDetailTarget,
} from '@/features/customers';
import { InstanceFormDialog } from '@/features/instances';
import { useRouteDialog } from '@/hooks/use-route-dialog';

export const Route = createFileRoute('/customers/$customerSlug/instances/new/')(
  {
    component: NewCustomerInstanceRoute,
    pendingComponent: () => null,
  },
);

function NewCustomerInstanceRoute() {
  const { customerSlug } = Route.useParams();

  return <CustomerScopedInstanceDialog customerSlug={customerSlug} />;
}

export function CustomerScopedInstanceDialog({
  customerSlug,
}: {
  customerSlug: string;
}) {
  // The path of this route, built from its param and not the router's current one: the dialog is
  // still drawn while the page the person went back to loads. `Route.fullPath` holds `$customerSlug`,
  // which no address equals.
  const dialog = useRouteDialog({
    pathname: `/customers/${customerSlug}/instances/new`,
  });
  const { data: customer } = useSuspenseQuery(
    customerQueryOptions(customerSlug),
  );
  // The page of the customer is the page beneath the dialog.
  const backToCustomer = () => {
    dialog.leave(getCustomerDetailTarget(customerSlug));
  };
  // Land on the instance just created, in the place of the dialog's entry, rather than back
  // on its customer.
  const openCreatedInstance = (instance: Instance) => {
    if (!instance.slug) {
      backToCustomer();
      return;
    }

    dialog.replaceWith({
      to: '/customers/instances/$instanceSlug',
      params: { instanceSlug: instance.slug },
    });
  };

  return (
    <InstanceFormDialog
      open
      lockedCustomer={{ id: customer.id, name: customer.name }}
      onSuccess={openCreatedInstance}
      onOpenChange={(open) => {
        if (!open) {
          backToCustomer();
        }
      }}
    />
  );
}
