import { createFileRoute, stripSearchParams } from '@tanstack/react-router';
import {
  CustomerWatchPageContent,
  type CustomersWatchSearch,
  customersWatchSearchSchema,
  DEFAULT_WATCH_RANGE,
} from '@/features/customers';

// A leaf on purpose, with nothing under it: a static segment wins over the
// `$customerSlug` one, so this path is the customers to watch even for a customer whose
// slug is `watch`, as `instances` and `checkout-sessions` are. The period the standing
// is read over and the level the list is narrowed to travel in the address, so a link
// opens the page on them; the default period is left out of it.
export const Route = createFileRoute('/customers/watch')({
  component: CustomersWatchRoute,
  validateSearch: customersWatchSearchSchema,
  search: {
    middlewares: [
      stripSearchParams<CustomersWatchSearch>({ range: DEFAULT_WATCH_RANGE }),
    ],
  },
});

function CustomersWatchRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  return (
    <CustomerWatchPageContent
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
