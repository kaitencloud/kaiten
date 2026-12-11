import { describe, expect, it } from 'vite-plus/test';
import type { DashboardMeter } from '@/api-client';
import type { InstanceReading } from '@/domains/instance-standing';
import {
  day,
  NOW,
  reading,
  subscription,
} from '@/test-fixtures/instance-signals-fixtures';
import {
  instanceWatchSignals,
  STATUS_SEVERITY,
  WATCH_SIGNAL_KINDS,
  WATCH_SIGNAL_TONE,
  type WatchInstance,
  watchCustomers,
} from '../logic/customer-watch';
import { buildSignalRow, type SignalReads } from '../logic/signals';
import type { SubscriptionSummary } from '../logic/subscription-dates';

type Seed = WatchInstance & {
  lifecycleStage?: string;
  reading?: InstanceReading | null;
  subscription?: SubscriptionSummary | null;
};

const ALL: SignalReads = { billing: true, standing: true };

const instance = (
  slug: string,
  overrides: Partial<Omit<Seed, 'customer'>> & { customer?: string } = {},
): Seed => {
  const { customer = 'acme', ...rest } = overrides;

  return {
    customer: { name: customer.toUpperCase(), slug: customer },
    deploymentZoneId: 'zone-1',
    endLicenseDate: day(200),
    license: { lifecycleState: 'PUBLISHED' },
    name: slug,
    reading: reading('healthy'),
    slug,
    status: 'HEALTHY',
    ...rest,
  };
};

const rowOf =
  (reads: SignalReads = ALL) =>
  (seed: Seed) =>
    buildSignalRow(seed, {
      now: NOW,
      reading: reads.standing ? (seed.reading ?? null) : null,
      subscription: reads.billing ? (seed.subscription ?? null) : null,
    });

const watch = (seeds: Seed[], reads: SignalReads = ALL) =>
  watchCustomers(seeds, rowOf(reads), reads);

const only = (seeds: Seed[], reads: SignalReads = ALL) => {
  const result = watch(seeds, reads);
  expect(result.rows).toHaveLength(1);

  return result.rows[0] as (typeof result.rows)[number];
};

describe('the signals of a customer', () => {
  it.each([
    ['incident', instance('a', { status: 'INCIDENT' }), 'act'],
    [
      'atLimit',
      instance('a', { reading: reading('atLimit') }),
      'act',
    ],
    [
      'pastDue',
      instance('a', {
        subscription: subscription({
          pastDueSince: day(-9),
          rawStatus: 'PAST_DUE',
          status: 'PAST_DUE',
        }),
      }),
      'act',
    ],
    ['termExpired', instance('a', { endLicenseDate: day(-1) }), 'act'],
    ['degraded', instance('a', { status: 'DEGRADED' }), 'look'],
    ['watch', instance('a', { reading: reading('watch') }), 'look'],
    ['silent', instance('a', { reading: reading('silent') }), 'look'],
    ['termSoon', instance('a', { endLicenseDate: day(30) }), 'look'],
    [
      'trial',
      instance('a', {
        subscription: subscription({
          rawStatus: 'TRIAL',
          status: 'TRIAL',
          trialEndsAt: day(5),
        }),
      }),
      'look',
    ],
    [
      'archivedVersion',
      instance('a', { license: { lifecycleState: 'ARCHIVED' } }),
      'look',
    ],
    ['noZone', instance('a', { deploymentZoneId: null }), 'look'],
  ] as const)('%s alone is the only signal, and gives the level of its tone', (kind, seed, tone) => {
    const row = only([seed]);

    expect(row.signals.map((signal) => signal.kind)).toEqual([kind]);
    expect(row.signals[0]?.tone).toBe(tone);
    expect(row.level).toBe(tone);
    expect(row.weight).toEqual({
      act: tone === 'act' ? 1 : 0,
      look: tone === 'look' ? 1 : 0,
    });
  });

  it('has a tone for every signal, in the order the row lists them', () => {
    expect(Object.keys(WATCH_SIGNAL_TONE).sort()).toEqual(
      [...WATCH_SIGNAL_KINDS].sort(),
    );
    expect(WATCH_SIGNAL_KINDS.slice(0, 4).map((kind) => WATCH_SIGNAL_TONE[kind])).toEqual([
      'act',
      'act',
      'act',
      'act',
    ]);
  });

  it('is nothing to report for a healthy customer whose reads are all in', () => {
    const row = only([instance('a'), instance('b')]);

    expect(row.signals).toEqual([]);
    expect(row.level).toBe('calm');
    expect(watch([instance('a')]).complete).toBe(true);
  });

  it('is to act on as soon as one signal calls for an action, whatever else it has to look at', () => {
    const row = only([
      instance('a', { deploymentZoneId: null, endLicenseDate: day(-2) }),
    ]);

    expect(row.signals.map((signal) => signal.kind)).toEqual([
      'termExpired',
      'noZone',
    ]);
    expect(row.level).toBe('act');
    expect(row.weight).toEqual({ act: 1, look: 1 });
  });

  it('gathers the signals of several instances, with the instances that raise each', () => {
    const row = only([
      instance('prod', { reading: reading('atLimit') }),
      instance('legacy', {
        endLicenseDate: day(-6),
        license: { lifecycleState: 'ARCHIVED' },
      }),
      instance('test', { reading: reading('atLimit'), status: 'DEGRADED' }),
    ]);

    expect(row.signals.map((signal) => [signal.kind, signal.instances.map((i) => i.slug)])).toEqual([
      ['atLimit', ['prod', 'test']],
      ['termExpired', ['legacy']],
      ['degraded', ['test']],
      ['archivedVersion', ['legacy']],
    ]);
    expect(row.weight).toEqual({ act: 3, look: 2 });
  });

  it('does not take the lifecycle stage for a signal', () => {
    const row = only([instance('a', { lifecycleStage: 'AT_RISK' })]);

    expect(row.signals).toEqual([]);
    expect(row.level).toBe('calm');
  });

  it('reads one instance on its own', () => {
    const seed = instance('a', { status: 'INCIDENT', deploymentZoneId: null });

    expect(instanceWatchSignals(seed, rowOf()(seed))).toEqual([
      'incident',
      'noZone',
    ]);
  });
});

describe('the worst status', () => {
  it('orders the statuses: incident, then degraded, then maintenance, then healthy', () => {
    expect(STATUS_SEVERITY).toEqual([
      'INCIDENT',
      'DEGRADED',
      'MAINTENANCE',
      'HEALTHY',
    ]);
    const worst = (...statuses: Seed['status'][]) =>
      only(statuses.map((status, index) => instance(`i${index}`, { status })))
        .worstStatus;

    expect(worst('HEALTHY', 'MAINTENANCE', 'DEGRADED', 'INCIDENT')).toBe('INCIDENT');
    expect(worst('MAINTENANCE', 'DEGRADED', 'HEALTHY')).toBe('DEGRADED');
    expect(worst('HEALTHY', 'MAINTENANCE')).toBe('MAINTENANCE');
    expect(worst('HEALTHY', 'HEALTHY')).toBe('HEALTHY');
  });

  it('reads a status the API leaves out as healthy', () => {
    expect(only([instance('a', { status: null })]).worstStatus).toBe('HEALTHY');
  });

  it('shows a maintenance on the customer and never counts it as a signal', () => {
    const row = only([instance('a', { status: 'MAINTENANCE' })]);

    expect(row.worstStatus).toBe('MAINTENANCE');
    expect(row.signals).toEqual([]);
    expect(row.level).toBe('calm');
    expect(WATCH_SIGNAL_KINDS).not.toContain('maintenance');
  });
});

describe('the order of the customers', () => {
  const customers = [
    instance('calm', { customer: 'calm' }),
    instance('look-two', { customer: 'look-two', deploymentZoneId: null }),
    instance('look-two-b', { customer: 'look-two', status: 'DEGRADED' }),
    instance('look-one', { customer: 'look-one', deploymentZoneId: null }),
    instance('act-one', { customer: 'act-one', status: 'INCIDENT' }),
    instance('act-two', { customer: 'act-two', status: 'INCIDENT' }),
    instance('act-two-b', { customer: 'act-two', endLicenseDate: day(-3) }),
    instance('act-look', {
      customer: 'act-look',
      deploymentZoneId: null,
      status: 'INCIDENT',
    }),
  ];

  const order = (seeds: Seed[]) =>
    watch(seeds).rows.map((row) => row.customer.slug);

  it('puts those to act on first, then those to look at, then the rest', () => {
    expect(order(customers)).toEqual([
      'act-two',
      'act-look',
      'act-one',
      'look-two',
      'look-one',
      'calm',
    ]);
  });

  it('orders by the signals that call for an action, then for a look, then by name', () => {
    const rows = watch(customers).rows;

    expect(rows.map((row) => [row.weight.act, row.weight.look])).toEqual([
      [2, 0],
      [1, 1],
      [1, 0],
      [0, 2],
      [0, 1],
      [0, 0],
    ]);
    // Equal weights fall back to the name.
    expect(
      order([
        instance('b', { customer: 'b', status: 'INCIDENT' }),
        instance('a', { customer: 'a', status: 'INCIDENT' }),
      ]),
    ).toEqual(['a', 'b']);
  });

  it('is the same whatever the order the instances come in', () => {
    const expected = order(customers);

    expect(order([...customers].reverse())).toEqual(expected);
    expect(order([...customers.slice(3), ...customers.slice(0, 3)])).toEqual(expected);
  });

  it('counts the customers of each level over the whole list', () => {
    expect(watch(customers).counts).toEqual({ act: 3, calm: 1, look: 2 });
  });
});

describe('a read that is missing', () => {
  const seeds = [
    instance('a', {
      reading: reading('atLimit'),
      subscription: subscription({
        pastDueSince: day(-9),
        rawStatus: 'PAST_DUE',
        status: 'PAST_DUE',
      }),
    }),
    instance('b', {
      reading: reading('silent'),
      subscription: subscription({
        rawStatus: 'TRIAL',
        status: 'TRIAL',
        trialEndsAt: day(3),
      }),
    }),
  ];

  it('drops the consumption signals and the last activity without the standing', () => {
    const result = watch(seeds, { billing: true, standing: false });
    const row = result.rows[0] as (typeof result.rows)[number];

    expect(row.signals.map((signal) => signal.kind)).toEqual(['pastDue', 'trial']);
    expect(row.worstStanding).toBeNull();
    expect(row.lastActivity).toBeNull();
    expect(row.hasStanding).toBe(false);
    expect(result.complete).toBe(false);
  });

  it('drops past due and the trials without billing', () => {
    const result = watch(seeds, { billing: false, standing: true });

    expect(
      (result.rows[0] as (typeof result.rows)[number]).signals.map((signal) => signal.kind),
    ).toEqual(['atLimit', 'silent']);
    expect(result.complete).toBe(false);
  });

  it('says nothing is known, not that there is nothing, for a customer with no signal while a read is missing', () => {
    const healthy = [instance('a')];

    expect(watch(healthy, { billing: false, standing: true }).complete).toBe(false);
    expect(watch(healthy, { billing: true, standing: false }).complete).toBe(false);
    expect(watch(healthy, { billing: false, standing: false }).complete).toBe(false);
    // The level is still what the reads that are in say.
    expect(
      watch(healthy, { billing: false, standing: false }).counts,
    ).toEqual({ act: 0, calm: 1, look: 0 });
  });

  it('keeps the signals of the instances themselves with neither read', () => {
    const result = watch(
      [
        instance('a', { status: 'INCIDENT' }),
        instance('b', { endLicenseDate: day(-1) }),
        instance('c', { license: { lifecycleState: 'ARCHIVED' } }),
        instance('d', { deploymentZoneId: null }),
      ],
      { billing: false, standing: false },
    );

    expect(
      (result.rows[0] as (typeof result.rows)[number]).signals.map((signal) => signal.kind),
    ).toEqual(['incident', 'termExpired', 'archivedVersion', 'noZone']);
  });
});

describe('an instance the summary does not list', () => {
  it('has no standing, raises no consumption signal and does not make its customer silent', () => {
    const row = only([instance('created-since', { reading: null })]);

    expect(row.signals).toEqual([]);
    expect(row.level).toBe('calm');
    expect(row.hasStanding).toBe(false);
    expect(row.worstStanding).toBeNull();
  });

  it('leaves the others of its customer to speak', () => {
    const row = only([
      instance('listed', { reading: reading('watch') }),
      instance('created-since', { reading: null }),
    ]);

    expect(row.signals.map((signal) => signal.kind)).toEqual(['watch']);
    expect(row.worstStanding?.instance.slug).toBe('listed');
    expect(row.hasStanding).toBe(true);
  });
});

describe('the worst standing and the last activity', () => {
  const meter = (ratio: number) => ({ ratio }) as DashboardMeter;

  it('takes the worst standing, and the fuller meter among equals', () => {
    const row = only([
      instance('healthy', { reading: reading('healthy') }),
      instance('low', { reading: reading('watch', { headline: meter(0.82) }) }),
      instance('high', { reading: reading('watch', { headline: meter(0.97) }) }),
    ]);

    expect(row.worstStanding?.instance.slug).toBe('high');
    expect(row.worstStanding?.reading.standing).toBe('watch');
  });

  it('takes the latest report or read of any instance, and says whose it is', () => {
    const row = only([
      instance('a', {
        reading: reading('healthy', { lastReportAt: day(-5) }),
      }),
      instance('b', {
        reading: reading('healthy', {
          lastReadAt: day(-1),
          lastReportAt: day(-9),
        }),
      }),
      instance('c', { reading: reading('silent') }),
    ]);

    expect(row.lastActivity).toEqual({ at: day(-1), instance: expect.objectContaining({ slug: 'b' }) });
  });

  it('has none when every instance is silent in the window, which is not never', () => {
    const row = only([
      instance('a', { reading: reading('silent') }),
      instance('b', { reading: reading('silent') }),
    ]);

    expect(row.lastActivity).toBeNull();
    expect(row.hasStanding).toBe(true);
  });

  it('takes the term nearest to its end, the most overdue first', () => {
    const row = only([
      instance('later', { endLicenseDate: day(90) }),
      instance('over', { endLicenseDate: day(-4) }),
      instance('soon', { endLicenseDate: day(10) }),
    ]);

    expect(row.nearestTerm?.instance.slug).toBe('over');
    expect(row.nearestTerm?.term.kind).toBe('expired');
  });

  it('has no term for a customer none of whose instances has an end date', () => {
    expect(only([instance('a', { endLicenseDate: null })]).nearestTerm).toBeNull();
  });
});

describe('a customer with no instance', () => {
  it('has no row: only customers with an instance are listed', () => {
    const result = watch([]);

    expect(result.rows).toEqual([]);
    expect(result.counts).toEqual({ act: 0, calm: 0, look: 0 });
    expect(result.complete).toBe(true);
  });
});
