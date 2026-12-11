import type { DashboardInstanceReports, DashboardMeter } from '@/api-client';
import { DashboardAppModel } from '../_support/model/dashboard-app-model';
import {
  buildCalmDashboardSummary,
  countStandings,
  instanceReports,
  meter,
  withStandings,
} from '../_support/model/dashboard-summary';
import {
  createLifecycleBillingModel,
  createLifecycleInstancesModel,
  LIFECYCLE_INSTANCES,
  LIFECYCLE_NOW,
} from '../billing/lifecycle-world';

/**
 * The world the dates and the standing of the list of instances are read in: the
 * organization of the life of a subscription, whose instances are on every state
 * of a subscription, with a license term for each case and a dashboard summary
 * that gives each instance a standing. The page is frozen at `LIFECYCLE_NOW`
 * (2026-10-07T12:00:00Z).
 *
 * Terms: Initech Late and Hooli Production are over (six and seven days), Initech
 * Production ends in 18 days and Initech Leaving in exactly 30, which is still
 * soon; Initech Moving ends in 31, which is not; the others run to 2027-03-01.
 * Subscriptions: Initech Trial is on a trial that ends in six days, Initech Late
 * has been past due since 1 September, Initech Leaving is set to cancel at the end
 * of its period, Initech Production renews on 15 October, Hooli Production ended
 * and Initech Fresh was never subscribed.
 * Standing: Initech Production is at a limit, Initech Trial is above a warning
 * threshold, Initech Late and Hooli Production are silent, and the others are
 * healthy. The summary does not list Initech Fresh, as one created after it was
 * computed.
 */
export { LIFECYCLE_NOW as SIGNALS_NOW };

/** Every instance of the world, in the order the list shows them by name. */
export const SIGNALS_INSTANCE_NAMES = LIFECYCLE_INSTANCES.map(
  ({ name }) => name,
);

const TERMS = {
  'hooli-prod': '2026-09-30T00:00:00.000Z',
  'initech-late': '2026-10-01T00:00:00.000Z',
  'initech-leaving': '2026-11-06T00:00:00.000Z',
  'initech-moving': '2026-11-07T00:00:00.000Z',
  'initech-prod': '2026-10-25T00:00:00.000Z',
} as const;

export const createSignalsInstancesModel = () =>
  createLifecycleInstancesModel({ terms: TERMS });

export const createSignalsBillingModel = () => createLifecycleBillingModel();

const NOT_LISTED = 'initech-fresh';

function readingOf(
  slug: string,
): Pick<
  Parameters<typeof instanceReports>[1],
  | 'accepted'
  | 'lastReadDaysAgo'
  | 'lastReportDaysAgo'
  | 'rejected'
  | 'rejected24h'
> {
  switch (slug) {
    case 'initech-late':
    case 'hooli-prod':
      return { accepted: 0, lastReadDaysAgo: null, lastReportDaysAgo: null };
    case 'initech-prod':
      return {
        accepted: 480,
        lastReadDaysAgo: 0,
        lastReportDaysAgo: 0,
        rejected: 12,
        rejected24h: 4,
      };
    case 'initech-trial':
      return { accepted: 90, lastReadDaysAgo: 1, lastReportDaysAgo: 2 };
    default:
      return { accepted: 120, lastReadDaysAgo: 3, lastReportDaysAgo: 5 };
  }
}

const seatsOf = (
  slug: string,
  name: string,
  customerName: string,
  customerSlug: string,
  used: number,
): DashboardMeter =>
  meter({
    allowancePercent: 0,
    customerName,
    customerSlug,
    entitlementName: 'Seats',
    entitlementSlug: 'seats',
    granted: 50,
    instanceName: name,
    instanceSlug: slug,
    licenseName: 'Pro',
    unit: 'seats',
    used,
  });

/**
 * The dashboard summary of the world, for the period asked and the retention
 * given: a retention shorter than the period cuts the window the standing is read
 * over, which the period control says.
 */
export function createSignalsDashboardModel(
  retention?: ConstructorParameters<typeof DashboardAppModel>[1],
) {
  const now = new Date(LIFECYCLE_NOW);
  const rows: DashboardInstanceReports[] = [];
  const meters: DashboardMeter[] = [];
  for (const { customer, name, slug } of LIFECYCLE_INSTANCES) {
    if (slug === NOT_LISTED) {
      continue;
    }
    rows.push(
      instanceReports(now, {
        customerName: customer.name,
        customerSlug: customer.slug,
        instanceName: name,
        instanceSlug: slug,
        licenseName: 'Pro',
        ...readingOf(slug),
      }),
    );
    if (slug === 'initech-prod') {
      meters.push(seatsOf(slug, name, customer.name, customer.slug, 50));
    } else if (slug === 'initech-trial') {
      meters.push(seatsOf(slug, name, customer.name, customer.slug, 45));
    } else {
      meters.push(seatsOf(slug, name, customer.name, customer.slug, 12));
    }
  }
  const byInstance = withStandings(rows, meters);
  const calm = buildCalmDashboardSummary({ now, range: '30d' });

  return new DashboardAppModel(
    {
      ...calm,
      figures: {
        ...calm.figures,
        instances: {
          ...calm.figures.instances,
          byStanding: countStandings(byInstance),
        },
      },
      usageReports: { ...calm.usageReports, byInstance },
    },
    retention,
  );
}
