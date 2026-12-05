import { createFileRoute } from '@tanstack/react-router';
import type { Customer } from '@/api-client';
import { CustomerFormDialog, CustomersPageContent } from '@/features/customers';
import { useRouteDialog } from '@/hooks/use-route-dialog';

export const Route = createFileRoute('/customers/new/')({
  component: NewCustomerRoute,
  pendingComponent: () => null,
});

function NewCustomerRoute() {
  // The path of this route, not the router's current one: the dialog is still drawn while the page
  // the person went back to loads, and it must not take that page for its own address.
  const dialog = useRouteDialog({ pathname: Route.fullPath });
  // The list is the page beneath the dialog.
  const backToList = () => {
    dialog.leave({ to: '/customers' });
  };
  // Land on what was just created, in the place of the dialog's entry: the next step is
  // almost always to add an instance to it or to check it, not to look for it in the list.
  const openCreatedCustomer = (customer: Customer) => {
    if (!customer.slug) {
      backToList();
      return;
    }

    dialog.replaceWith({
      to: '/customers/$customerSlug',
      params: { customerSlug: customer.slug },
    });
  };

  return (
    <CustomersPageContent>
      <CustomerFormDialog
        open
        onSuccess={openCreatedCustomer}
        onOpenChange={(open) => {
          if (!open) {
            backToList();
          }
        }}
      />
    </CustomersPageContent>
  );
}
