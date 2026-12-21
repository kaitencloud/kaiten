import {
  buildSignalRow,
  type InstanceSignals,
  type SubscriptionSummary,
  watchCustomers,
} from '@/domains/instance-signals';
import type { InstanceReading } from '@/domains/instance-standing';
import type { GetInstancesWithRelationsQuery } from '@/api-client/graphql/graphql';
import {
  day,
  NOW,
  reading,
  signalsOf,
  subscription,
} from './instance-signals-fixtures';

export { day, NOW, reading, subscription };

type WatchedInstance =
  GetInstancesWithRelationsQuery['instances']['items'][number];

type Seed = {
  customer: string;
  endsIn?: number;
  license?: 'ARCHIVED' | 'PUBLISHED';
  name: string;
  reading?: InstanceReading | null;
  status?: WatchedInstance['status'];
  subscription?: SubscriptionSummary | null;
  zone?: boolean;
};

/** An instance of the list, as the customers to watch read it. */
export const watched = ({
  customer: customerName,
  endsIn,
  license,
  zone,
  ...seed
}: Seed): WatchedInstance & Seed =>
  ({
    createdAt: day(-100),
    customer: {
      id: `customer-${customerName}`,
      name: customerName,
      slug: customerName.toLowerCase(),
    },
    customerId: `customer-${customerName}`,
    deploymentZoneId: zone === false ? null : 'zone',
    description: '',
    endLicenseDate: day(endsIn ?? 200),
    integrations: {},
    license: {
      id: 'license-pro',
      lifecycleState: license ?? 'PUBLISHED',
      name: 'Pro',
      type: 'PAID',
    },
    licenseId: 'license-pro',
    lifecycleStage: null,
    metadata: null,
    slug: seed.name.toLowerCase().replaceAll(' ', '-'),
    startLicenseDate: day(-300),
    status: seed.status ?? 'HEALTHY',
    ...seed,
  }) as unknown as WatchedInstance & Seed;

/**
 * Five customers over seven instances: Delta gathers signals over three instances,
 * Echo is in maintenance and nothing else, Foxtrot has nothing to report, Golf has
 * one instance with no zone and Hotel a term that is over.
 */
export const WATCH_INSTANCES = [
  watched({
    customer: 'Delta',
    name: 'Delta Production',
    reading: reading('atLimit'),
    subscription: subscription({
      pastDueSince: day(-12),
      rawStatus: 'PAST_DUE',
      status: 'PAST_DUE',
    }),
    endsIn: -6,
  }),
  watched({
    customer: 'Delta',
    name: 'Delta Mexico',
    reading: reading('watch'),
    status: 'DEGRADED',
  }),
  watched({
    customer: 'Delta',
    name: 'Delta Legacy',
    license: 'ARCHIVED',
    reading: reading('silent'),
  }),
  watched({ customer: 'Echo', name: 'Echo Production', status: 'MAINTENANCE' }),
  watched({ customer: 'Foxtrot', name: 'Foxtrot Production' }),
  watched({ customer: 'Golf', name: 'Golf Sandbox', zone: false }),
  watched({ customer: 'Hotel', name: 'Hotel Production', endsIn: -2 }),
];

export const watchOf = (
  signals: InstanceSignals,
  instances: readonly (WatchedInstance & Seed)[] = WATCH_INSTANCES,
) => watchCustomers(instances, signals.rowOf, signals.reads);

/** The signals of a page whose reads are as said, over `WATCH_INSTANCES`. */
export const watchSignals = (
  reads = { billing: true, standing: true },
  pending: { billing?: boolean; standing?: boolean } = {},
) => signalsOf(WATCH_INSTANCES, reads, pending);

export { buildSignalRow };
