import { createFileRoute, stripSearchParams } from '@tanstack/react-router';
import {
  DEFAULT_INSTANCES_RANGE,
  InstancesPageContent,
  type InstancesSearch,
  instancesSearchSchema,
} from '@/features/instances';

// The period the standing is read over and the count the list is narrowed to
// travel in the address, so a link opens the list on them. The default period is
// left out of it, so `/customers/instances` stays `/customers/instances`.
export const Route = createFileRoute('/customers/instances/')({
  component: InstancesRoute,
  validateSearch: instancesSearchSchema,
  search: {
    middlewares: [
      stripSearchParams<InstancesSearch>({ range: DEFAULT_INSTANCES_RANGE }),
    ],
  },
});

function InstancesRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  return (
    <InstancesPageContent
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
