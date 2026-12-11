import { createFileRoute } from '@tanstack/react-router';
import { customersWithInstancesQueryOptions } from '@/domains/customer-management';
import {
  CustomersPageContent,
  customersSearchSchema,
  normalizeCustomersSearch,
} from '@/features/customers';

// The way the customers are shown (`?view=watch` for the customers to watch, the table
// being the default) and what the watch view reads (its period, its level) travel in the
// address, so a link opens the page on them. The table, the 30 days and an empty level are
// left out of it, so `/customers` stays `/customers`.
export const Route = createFileRoute('/customers/')({
  component: CustomersRoute,
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(customersWithInstancesQueryOptions),
  validateSearch: customersSearchSchema,
  search: {
    middlewares: [({ next, search }) => normalizeCustomersSearch(next(search))],
  },
});

function CustomersRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  return (
    <CustomersPageContent
      onSearchChange={(change) =>
        void navigate({
          replace: true,
          search: (previous) => ({ ...previous, ...change }),
        })
      }
      search={search}
    />
  );
}
