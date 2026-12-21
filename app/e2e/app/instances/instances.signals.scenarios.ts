import type {
  DashboardInstanceReports,
  DashboardMeter,
  Instance,
  License,
} from '@/api-client';
import { buildCustomer, buildLicense } from '../_support/fixtures';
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
  type LifecycleInstancesWorld,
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

const ZONE = 'deployment-zone-production';
const ARCHIVED_ID = 'license-pro-v1';

/** The three customers the lifecycle world does not have, one instance each. */
const EXTRAS = [
  // A maintenance and nothing else: shown on the customer, never counted.
  {
    customer: { name: 'Globex', slug: 'globex' },
    name: 'Globex Production',
    slug: 'globex-prod',
    status: 'MAINTENANCE',
    zoned: true,
  },
  // Nothing to report.
  {
    customer: { name: 'Umbrella', slug: 'umbrella' },
    name: 'Umbrella Production',
    slug: 'umbrella-prod',
    status: 'HEALTHY',
    zoned: true,
  },
  // One thing to look at: no deployment zone.
  {
    customer: { name: 'Soylent', slug: 'soylent' },
    name: 'Soylent Sandbox',
    slug: 'soylent-sandbox',
    status: 'HEALTHY',
    zoned: false,
  },
] as const;

/**
 * The world of the dates and the standing, reshaped for the customers to watch: every
 * instance sits in a zone but Initech Fresh, Initech Checkout is in an incident,
 * Initech Moving is degraded and Initech Shrinking runs a version that is archived.
 * Three customers join Initech and Hooli: Globex (a maintenance and nothing else),
 * Umbrella (nothing to report) and Soylent (one instance with no zone).
 *
 * Initech gathers eleven signals over its instances (four to act on), Hooli two
 * (a term over, and silence), Soylent one to look at, Globex and Umbrella none.
 */
function reshape(world: LifecycleInstancesWorld): LifecycleInstancesWorld {
  const [first] = world.instances;
  const archived: License = {
    ...buildLicense({
      description: 'Pro, version 1',
      familyId: 'family-pro',
      id: ARCHIVED_ID,
      lifecycleState: 'ARCHIVED',
      name: 'Pro',
      slug: 'pro-v1',
      type: 'PAID',
      version: '1',
    }),
  };
  const statuses: Record<string, Instance['status']> = {
    'initech-checkout': 'INCIDENT',
    'initech-moving': 'DEGRADED',
  };
  const instances: Instance[] = world.instances.map((instance) => ({
    ...instance,
    deploymentZoneId: instance.slug === 'initech-fresh' ? undefined : ZONE,
    status: statuses[instance.slug ?? ''] ?? instance.status,
    ...(instance.slug === 'initech-shrinking'
      ? { licenseId: ARCHIVED_ID, licenseSlug: 'pro-v1' }
      : {}),
  }));
  const extraCustomers = EXTRAS.map(({ customer }) =>
    buildCustomer({ id: `customer-${customer.slug}`, ...customer }),
  );
  const extraInstances: Instance[] = EXTRAS.map((extra) => ({
    ...(first as Instance),
    customerId: `customer-${extra.customer.slug}`,
    customerSlug: extra.customer.slug,
    deploymentZoneId: extra.zoned ? ZONE : undefined,
    description: `${extra.name} environment`,
    endLicenseDate: '2027-03-01T00:00:00.000Z',
    id: `instance-${extra.slug}`,
    name: extra.name,
    slug: extra.slug,
    status: extra.status,
  }));

  return {
    customers: [...world.customers, ...extraCustomers],
    instances: [...instances, ...extraInstances],
    licenses: [...world.licenses, archived],
  };
}

export const createSignalsInstancesModel = () =>
  createLifecycleInstancesModel({ reshape, terms: TERMS });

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
  const listed = [
    ...LIFECYCLE_INSTANCES,
    ...EXTRAS.map(({ customer, name, slug }) => ({ customer, name, slug })),
  ];
  for (const { customer, name, slug } of listed) {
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
