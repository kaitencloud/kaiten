import { describe, expect, it } from 'vite-plus/test';
import { matchesSignal } from '@/domains/instance-signals';
import { signalFilterFields } from '../signal-filters';
import {
  day,
  reading,
  type Seed,
  signalsOf,
  subscription,
} from '@/test-fixtures/instance-signals-fixtures';

const t = ((key: string) => key) as unknown as Parameters<
  typeof signalFilterFields
>[0];

const SEEDS: Seed[] = [
  { endLicenseDate: day(-2), reading: reading('silent'), slug: 'expired' },
  {
    endLicenseDate: day(20),
    reading: reading('atLimit'),
    slug: 'soon',
    subscription: subscription({
      pastDueSince: day(-4),
      rawStatus: 'PAST_DUE',
      status: 'PAST_DUE',
    }),
  },
  {
    endLicenseDate: day(120),
    reading: reading('watch'),
    slug: 'later',
    subscription: subscription({
      rawStatus: 'TRIAL',
      status: 'TRIAL',
      trialEndsAt: day(3),
    }),
  },
  { endLicenseDate: null, reading: reading('healthy'), slug: 'open' },
];

const ids = (reads: { billing: boolean; standing: boolean }) =>
  signalFilterFields(t, signalsOf(SEEDS, reads)).map((field) => field.id);

describe('signalFilterFields', () => {
  it('offers the filters of the columns it has', () => {
    expect(ids({ billing: true, standing: true })).toEqual([
      'term',
      'trial',
      'pastDue',
      'standing',
    ]);
  });

  it('leaves out the filters of a read that is missing, as its columns are', () => {
    expect(ids({ billing: false, standing: true })).toEqual(['term', 'standing']);
    expect(ids({ billing: true, standing: false })).toEqual([
      'term',
      'trial',
      'pastDue',
    ]);
    expect(ids({ billing: false, standing: false })).toEqual(['term']);
  });

  it('reads each row as the counts do, so that a filter and a count never disagree', () => {
    const signals = signalsOf(SEEDS);
    const fields = new Map(
      signalFilterFields(t, signals).map((field) => [field.id, field]),
    );
    const instances = SEEDS.map(({ endLicenseDate, slug }) => ({
      endLicenseDate,
      slug,
    }));
    const term = (slug: string) =>
      fields.get('term')?.accessor(instances.find((i) => i.slug === slug) as never);

    expect(term('expired')).toBe('expired');
    expect(term('soon')).toBe('soon');
    expect(term('later')).toBe('later');
    expect(term('open')).toBe('open');
    for (const instance of instances) {
      const row = signals.rowOf(instance);
      expect(fields.get('trial')?.accessor(instance as never)).toBe(
        matchesSignal(row, 'trial'),
      );
      expect(fields.get('pastDue')?.accessor(instance as never)).toBe(
        matchesSignal(row, 'pastDue'),
      );
      expect(fields.get('standing')?.accessor(instance as never)).toBe(
        row.standing?.standing,
      );
    }
  });

  it('offers the four states of a term and the four standings as options', () => {
    const fields = signalFilterFields(t, signalsOf(SEEDS));

    expect(fields[0]?.options?.map((option) => option.value)).toEqual([
      'expired',
      'soon',
      'later',
      'open',
    ]);
    expect(
      fields.find((field) => field.id === 'standing')?.options?.map((o) => o.value),
    ).toEqual(['atLimit', 'watch', 'silent', 'healthy']);
  });
});
