import { describe, expect, it } from 'vite-plus/test';
import type { InstanceReading } from '@/domains/instance-standing';
import { customerFigures } from '../logic/customer-figures';
import { buildSignalRow, type SignalInstance } from '../logic/signals';
import type { SubscriptionSummary } from '../logic/subscription-dates';

const NOW = new Date('2026-10-07T12:00:00.000Z');
const day = (offset: number) =>
  new Date(NOW.getTime() + offset * 86_400_000).toISOString();

type Seed = SignalInstance & {
  name: string;
  standing?: InstanceReading['standing'];
  subscription?: Partial<SubscriptionSummary>;
};

const instances: Seed[] = [
  { endLicenseDate: day(40), name: 'Prod', slug: 'prod', standing: 'atLimit' },
  {
    endLicenseDate: day(12),
    name: 'Trial',
    slug: 'trial',
    standing: 'watch',
    subscription: {
      rawStatus: 'TRIAL',
      status: 'TRIAL',
      trialEndsAt: day(5),
    },
  },
  {
    endLicenseDate: day(-4),
    name: 'Late',
    slug: 'late',
    standing: 'silent',
    subscription: {
      pastDueSince: day(-20),
      rawStatus: 'PAST_DUE',
      status: 'PAST_DUE',
    },
  },
  { endLicenseDate: day(90), name: 'New', slug: 'new' },
];

const rowOf = (instance: Seed) =>
  buildSignalRow(instance, {
    now: NOW,
    reading: instance.standing
      ? ({ standing: instance.standing } as InstanceReading)
      : null,
    subscription: instance.subscription
      ? {
          cancelAtPeriodEnd: false,
          currentPeriodEnd: day(8),
          rawStatus: 'ACTIVE',
          status: 'ACTIVE',
          ...instance.subscription,
        }
      : null,
  });

describe('customerFigures', () => {
  it('counts the instances, the standings, the trials and what is past due', () => {
    const figures = customerFigures(instances, rowOf, {
      billing: true,
      standing: true,
    });

    expect(figures.instances).toBe(4);
    // An instance the summary does not list is in none of them.
    expect(figures.standings).toEqual({
      atLimit: 1,
      healthy: 0,
      silent: 1,
      watch: 1,
    });
    expect(figures.trials).toBe(1);
    expect(figures.pastDue).toBe(1);
    expect(figures.nextTrialEnd).toMatchObject({
      endsAt: day(5),
      instance: { slug: 'trial' },
    });
  });

  it('takes the next trial end among those still to come, and a past one only when none is', () => {
    const trial = (name: string, endsAt: string): Seed => ({
      endLicenseDate: day(90),
      name,
      slug: name,
      subscription: { rawStatus: 'TRIAL', status: 'TRIAL', trialEndsAt: endsAt },
    });
    const reads = { billing: true, standing: false };

    const mixed = customerFigures(
      [trial('over', day(-3)), trial('later', day(9)), trial('soon', day(2))],
      rowOf,
      reads,
    );
    expect(mixed.trials).toBe(3);
    expect(mixed.nextTrialEnd).toMatchObject({
      endsAt: day(2),
      instance: { slug: 'soon' },
      over: false,
    });

    const onlyOver = customerFigures(
      [trial('recent', day(-1)), trial('older', day(-8))],
      rowOf,
      reads,
    );
    expect(onlyOver.nextTrialEnd).toMatchObject({
      endsAt: day(-8),
      instance: { slug: 'older' },
      over: true,
    });
  });

  it('takes the nearest term end, the most overdue one first when some are over', () => {
    const figures = customerFigures(instances, rowOf, {
      billing: true,
      standing: true,
    });

    expect(figures.nearestTerm?.instance.slug).toBe('late');
    expect(figures.nearestTerm?.term.kind).toBe('expired');
    expect(
      customerFigures(instances.slice(0, 2), rowOf, {
        billing: true,
        standing: true,
      }).nearestTerm?.instance.slug,
    ).toBe('trial');
  });

  it('leaves out the figures of a read that is missing, instead of reading them as zero', () => {
    const figures = customerFigures(instances, rowOf, {
      billing: false,
      standing: false,
    });

    expect(figures.standings).toBeNull();
    expect(figures.trials).toBeNull();
    expect(figures.pastDue).toBeNull();
    // The term and the count of instances are the instances' own.
    expect(figures.instances).toBe(4);
    expect(figures.nearestTerm?.instance.slug).toBe('late');
  });

  it('has nothing to say of a customer with no instance, or with none that has an end date', () => {
    const none = customerFigures([] as Seed[], rowOf, {
      billing: true,
      standing: true,
    });

    expect(none.instances).toBe(0);
    expect(none.nearestTerm).toBeNull();
    expect(none.nextTrialEnd).toBeNull();
    expect(none.trials).toBe(0);
    expect(
      customerFigures(
        [{ endLicenseDate: null, name: 'Open', slug: 'open' }],
        rowOf,
        { billing: true, standing: true },
      ).nearestTerm,
    ).toBeNull();
  });
});
