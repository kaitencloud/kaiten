import {
  createFileRoute,
  redirect,
  stripSearchParams,
} from '@tanstack/react-router';
import { readBillingScreenOffered } from '@/domains/billing';
import { dashboardSummaryQueryOptions } from '@/domains/instance-standing';
import {
  DashboardPage,
  type DashboardSearch,
  dashboardSearchSchema,
  DEFAULT_DASHBOARD_RANGE,
  DEFAULT_DASHBOARD_VIEW,
  toDashboardSearch,
} from '@/features/dashboard';

// The period and the view travel in the address, so a link opens the dashboard
// on them and a reload keeps them. A value that is the default is left out of
// the address, so `/dashboard` stays `/dashboard`. The loader has the summary
// ready before the page draws.
export const Route = createFileRoute('/dashboard/')({
  component: DashboardRoute,
  // The schema itself, so that a link may leave the period and the view out
  // while the page always reads both.
  validateSearch: dashboardSearchSchema,
  // The router writes the validated search back into the address: without
  // this, `/dashboard` would read `/dashboard?range=30d&view=customers`.
  search: {
    middlewares: [
      stripSearchParams<DashboardSearch>({
        range: DEFAULT_DASHBOARD_RANGE,
        view: DEFAULT_DASHBOARD_VIEW,
      }),
    ],
  },
  // Only the link that opens Billing waits to know whether it is there: the other
  // views show its tab when the answer comes.
  beforeLoad: async ({ context, search }) => {
    if (
      search.view === 'billing' &&
      !(await readBillingScreenOffered(context.queryClient, 'health.read'))
    ) {
      throw redirect({
        replace: true,
        search: toDashboardSearch({
          range: search.range,
          view: DEFAULT_DASHBOARD_VIEW,
        }),
        to: '/dashboard',
      });
    }
  },
  loaderDeps: ({ search }) => ({ range: search.range }),
  loader: ({ context, deps }) =>
    context.queryClient.ensureQueryData(
      dashboardSummaryQueryOptions(deps.range),
    ),
});

function DashboardRoute() {
  const { range, view } = Route.useSearch();
  const navigate = Route.useNavigate();

  return (
    <DashboardPage
      view={view}
      range={range}
      onRangeChange={(next) =>
        navigate({
          search: toDashboardSearch({ range: next, view }),
          replace: true,
        })
      }
    />
  );
}
