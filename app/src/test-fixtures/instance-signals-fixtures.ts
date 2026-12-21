import type { DashboardMeter } from '@/api-client';
import {
  availableSignals,
  buildSignalRow,
  type InstanceSignals,
  type SignalInstance,
  type SubscriptionSummary,
} from '@/domains/instance-signals';
import type {
  InstanceReading,
  StandingWindow,
} from '@/domains/instance-standing';

export const NOW = new Date('2026-10-07T12:00:00.000Z');

export const day = (offset: number) =>
  new Date(NOW.getTime() + offset * 86_400_000).toISOString();

export const WINDOW: StandingWindow = {
  auditTrailDays: 30,
  auditTrailFrom: '2026-09-08T00:00:00.000Z',
  coveredDays: 30,
  coveredFrom: '2026-09-08T00:00:00.000Z',
  days: 30,
  from: '2026-09-07T12:00:00.000Z',
  range: '30d',
  to: NOW.toISOString(),
  usageHistoryDays: 30,
  usageHistoryFrom: '2026-09-08T00:00:00.000Z',
} as unknown as StandingWindow;

export const METER = {
  aboveWarning: false,
  entitlementName: 'Seats',
  entitlementSlug: 'seats',
  granted: 50,
  limitReached: true,
  maxAllowed: 50,
  ratio: 1,
  unit: 'seats',
  used: 50,
} as DashboardMeter;

export const reading = (
  standing: InstanceReading['standing'],
  overrides: Partial<InstanceReading> = {},
): InstanceReading =>
  ({
    headline: null,
    instanceSlug: 'x',
    lastReadAt: null,
    lastReportAt: null,
    silent: standing === 'silent',
    standing,
    ...overrides,
  }) as InstanceReading;

export const subscription = (
  overrides: Partial<SubscriptionSummary> = {},
): SubscriptionSummary => ({
  cancelAtPeriodEnd: false,
  currentPeriodEnd: day(8),
  rawStatus: 'ACTIVE',
  status: 'ACTIVE',
  ...overrides,
});

export type Seed = SignalInstance & {
  reading?: InstanceReading | null;
  subscription?: SubscriptionSummary | null;
};

/** The signals of a page whose reads are as the options say, over the instances given. */
export function signalsOf(
  seeds: readonly Seed[],
  reads: { billing: boolean; standing: boolean } = {
    billing: true,
    standing: true,
  },
  pending: { billing?: boolean; standing?: boolean } = {},
): InstanceSignals {
  return {
    billing: {
      columns: reads.billing || Boolean(pending.billing),
      isPending: Boolean(pending.billing),
    },
    keys: availableSignals(reads),
    now: NOW,
    reads,
    rowOf: (instance) => {
      const seed = seeds.find((candidate) => candidate.slug === instance.slug);

      return buildSignalRow(instance, {
        now: NOW,
        reading: reads.standing ? (seed?.reading ?? null) : null,
        subscription: reads.billing ? (seed?.subscription ?? null) : null,
      });
    },
    standing: {
      canChoosePeriod: true,
      columns: reads.standing || Boolean(pending.standing),
      isPending: Boolean(pending.standing),
      isRefreshing: false,
      window: reads.standing ? WINDOW : null,
    },
  };
}
