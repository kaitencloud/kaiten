import { describe, expect, it } from 'vite-plus/test';
import type { InstanceReading } from '@/domains/instance-standing';
import {
  availableSignals,
  buildSignalRow,
  countSignal,
  type InstanceSignalRow,
  matchesSignal,
  SIGNAL_KEYS,
  type SignalKey,
  termFacetOf,
} from '../logic/signals';
import type { SubscriptionSummary } from '../logic/subscription-dates';

const NOW = new Date('2026-10-07T12:00:00.000Z');
const day = (offset: number) =>
  new Date(NOW.getTime() + offset * 86_400_000).toISOString();

const reading = (standing: InstanceReading['standing']) =>
  ({ instanceSlug: 'x', standing }) as InstanceReading;
const subscription = (
  overrides: Partial<SubscriptionSummary>,
): SubscriptionSummary => ({
  cancelAtPeriodEnd: false,
  currentPeriodEnd: day(8),
  rawStatus: 'ACTIVE',
  status: 'ACTIVE',
  ...overrides,
});

/** One instance for each way to be counted, and a few that are counted by nothing. */
const ROWS: InstanceSignalRow[] = [
  buildSignalRow(
    { endLicenseDate: day(-6), slug: 'expired' },
    { now: NOW, reading: reading('silent'), subscription: null },
  ),
  buildSignalRow(
    { endLicenseDate: day(-1), slug: 'expired-and-past-due' },
    {
      now: NOW,
      reading: reading('atLimit'),
      subscription: subscription({
        pastDueSince: day(-30),
        rawStatus: 'PAST_DUE',
        status: 'PAST_DUE',
      }),
    },
  ),
  buildSignalRow(
    { endLicenseDate: day(30), slug: 'soon-thirty' },
    { now: NOW, reading: reading('watch'), subscription: subscription({}) },
  ),
  buildSignalRow(
    { endLicenseDate: day(31), slug: 'later-thirty-one' },
    {
      now: NOW,
      reading: reading('healthy'),
      subscription: subscription({ cancelAtPeriodEnd: true }),
    },
  ),
  buildSignalRow(
    { endLicenseDate: day(10), slug: 'soon-on-trial' },
    {
      now: NOW,
      reading: null,
      subscription: subscription({
        rawStatus: 'TRIAL',
        status: 'TRIAL',
        trialEndsAt: day(6),
      }),
    },
  ),
  buildSignalRow(
    { endLicenseDate: null, slug: 'open-ended' },
    { now: NOW, reading: reading('silent'), subscription: null },
  ),
];

const slugs = (rows: InstanceSignalRow[]) => rows.map((row) => row.instanceSlug);

describe('the signals of an instance', () => {
  it('reads the term from the instance, the subscription dates from the subscription and the standing from the reading', () => {
    const [expired, pastDue, , cancelling, trial] = ROWS;

    expect(expired?.term.kind).toBe('expired');
    expect(expired?.trial).toBeNull();
    expect(expired?.nextDue).toBeNull();
    expect(pastDue?.nextDue).toEqual({ kind: 'pastDue', since: day(-30) });
    expect(cancelling?.nextDue).toEqual({ at: day(8), kind: 'cancellation' });
    expect(trial?.trial).toEqual({ endsAt: day(6), over: false });
    expect(trial?.standing).toBeNull();
  });
});

describe('the counts', () => {
  const expected: Record<SignalKey, string[]> = {
    atLimit: ['expired-and-past-due'],
    expired: ['expired', 'expired-and-past-due'],
    pastDue: ['expired-and-past-due'],
    silent: ['expired', 'open-ended'],
    soon: ['soon-thirty', 'soon-on-trial'],
    trial: ['soon-on-trial'],
    watch: ['soon-thirty'],
  };

  it.each(SIGNAL_KEYS)(
    'counts %s the rows it filters to, and they are the same set',
    (key) => {
      const filtered = ROWS.filter((row) => matchesSignal(row, key));

      expect(slugs(filtered)).toEqual(expected[key]);
      expect(countSignal(ROWS, key)).toBe(filtered.length);
    },
  );

  it('counts a term at thirty days as soon and at thirty-one as neither soon nor expired', () => {
    const [soon, later] = [ROWS[2], ROWS[3]];

    expect(soon && termFacetOf(soon)).toBe('soon');
    expect(later && termFacetOf(later)).toBe('later');
  });

  it('counts a term with no end as none of the terms', () => {
    const open = ROWS.at(-1) as InstanceSignalRow;

    expect(matchesSignal(open, 'expired')).toBe(false);
    expect(matchesSignal(open, 'soon')).toBe(false);
  });

  it('counts an instance in each of the signals that hold of it', () => {
    const row = ROWS[1] as InstanceSignalRow;

    expect(
      SIGNAL_KEYS.filter((key) => matchesSignal(row, key)),
    ).toEqual(['expired', 'pastDue', 'atLimit']);
  });
});

describe('availableSignals', () => {
  it('has them all once everything was read, in the order they are shown', () => {
    expect(availableSignals({ billing: true, standing: true })).toEqual([
      'expired',
      'soon',
      'trial',
      'pastDue',
      'atLimit',
      'watch',
      'silent',
    ]);
  });

  it('drops the counts of billing without billing, and those of the standing without the summary', () => {
    expect(availableSignals({ billing: false, standing: true })).toEqual([
      'expired',
      'soon',
      'atLimit',
      'watch',
      'silent',
    ]);
    expect(availableSignals({ billing: true, standing: false })).toEqual([
      'expired',
      'soon',
      'trial',
      'pastDue',
    ]);
    expect(availableSignals({ billing: false, standing: false })).toEqual([
      'expired',
      'soon',
    ]);
  });
});
