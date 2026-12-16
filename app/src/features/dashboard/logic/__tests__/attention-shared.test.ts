import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { TEST_ZONES, useTimeZone } from '@/test-fixtures/time-zone';
import {
  type AttentionLine,
  billingStatusKey,
  billingStatusLabel,
  instanceEntitlementsPath,
  instancePath,
  meterLabel,
  meterMax,
  pushMore,
  quietChecks,
  whenDays,
} from '../attention-shared';
import { meter, none, summaryWith, t } from './summary-fixtures';

describe('meterMax', () => {
  it('reads the most a report is accepted up to first', () => {
    expect(meterMax(meter({ maxAllowed: 22, granted: 20 }))).toBe('22');
  });

  it('keeps a maximum of zero rather than falling back to the grant', () => {
    expect(meterMax(meter({ maxAllowed: 0, granted: 20 }))).toBe('0');
  });

  it('falls back to the grant when nothing refuses', () => {
    expect(meterMax(meter({ maxAllowed: null, granted: 1500 }))).toBe('1,500');
  });

  it('reads infinity for a meter with neither', () => {
    expect(meterMax(meter({ maxAllowed: null, granted: null }))).toBe('∞');
  });
});

describe('meterLabel', () => {
  it('names the customer, the entitlement, the use and the maximum', () => {
    expect(meterLabel(meter({ used: 12.5, maxAllowed: 20 }))).toBe(
      'Acme · Seats 12.5/20',
    );
  });
});

describe('whenDays', () => {
  describe.each(TEST_ZONES)('in $zone', ({ zone, utcMoment }) => {
    useTimeZone(zone, utcMoment);

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-10-07T12:00:00.000Z'));
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('says today for a date that is past or now', () => {
      expect(whenDays('2026-10-01T12:00:00.000Z', t)).toBe(
        'Pages.Dashboard.time.today',
      );
      expect(whenDays('2026-10-07T12:00:00.000Z', t)).toBe(
        'Pages.Dashboard.time.today',
      );
    });

    it('counts the days to a date that is ahead, a part of a day as one', () => {
      expect(whenDays('2026-10-08T12:00:00.000Z', t)).toBe(
        'Pages.Dashboard.time.inDays {"count":1}',
      );
      expect(whenDays('2026-10-07T13:00:00.000Z', t)).toBe(
        'Pages.Dashboard.time.inDays {"count":1}',
      );
      expect(whenDays('2026-10-19T12:00:00.000Z', t)).toBe(
        'Pages.Dashboard.time.inDays {"count":12}',
      );
    });
  });
});

describe('billingStatusKey', () => {
  it.each([
    ['ACTIVE', false, 'renews'],
    ['ACTIVE', true, 'endsAtPeriodEnd'],
    ['TRIAL', false, 'trial'],
    ['TRIAL', true, 'endsAtPeriodEnd'],
    ['PAST_DUE', false, 'pastDue'],
    ['PAST_DUE', true, 'pastDue'],
    ['CANCELED', false, 'canceled'],
    ['INCOMPLETE', false, 'incomplete'],
    ['PAUSED', false, 'other'],
    ['', false, 'other'],
  ])('reads %s (cancel at period end: %s) as %s', (status, cancel, key) => {
    expect(billingStatusKey(status, cancel)).toBe(key);
  });

  it('does not end a subscription that was not told to', () => {
    expect(billingStatusKey('ACTIVE')).toBe('renews');
  });
});

describe('billingStatusLabel', () => {
  it('says there is no subscription for a blank status', () => {
    expect(billingStatusLabel(t, null, false)).toBe(
      'Pages.Dashboard.comingUp.noSubscription',
    );
    expect(billingStatusLabel(t, undefined, false)).toBe(
      'Pages.Dashboard.comingUp.noSubscription',
    );
  });

  it('names a status it does not know rather than calling it healthy', () => {
    expect(billingStatusLabel(t, 'PAUSED', false)).toBe(
      'Pages.Dashboard.comingUp.other {"status":"PAUSED"}',
    );
  });

  it('words a status it knows', () => {
    expect(billingStatusLabel(t, 'PAST_DUE', false)).toBe(
      'Pages.Dashboard.comingUp.pastDue',
    );
    expect(billingStatusLabel(t, 'ACTIVE', true)).toBe(
      'Pages.Dashboard.comingUp.endsAtPeriodEnd',
    );
  });
});

describe('pushMore', () => {
  const run = (remaining: number) => {
    const lines: AttentionLine[] = [];
    pushMore(lines, 'limit-more', 'destructive', remaining, t, '/somewhere');
    return lines;
  };

  it('adds one line that counts what was left out', () => {
    expect(run(2)).toEqual([
      {
        id: 'limit-more',
        tone: 'destructive',
        count: 2,
        title: 'Pages.Dashboard.attention.more {"count":2}',
        action: { label: 'Pages.Dashboard.fleet.viewAll', to: '/somewhere' },
      },
    ]);
  });

  it('adds nothing when nothing was left out', () => {
    expect(run(0)).toEqual([]);
  });

  it('adds nothing for a negative remainder, a count under the top', () => {
    expect(run(-2)).toEqual([]);
  });
});

describe('the paths of a line', () => {
  it('leads to the instance and to its entitlements', () => {
    expect(instancePath('acme-prod')).toBe('/customers/instances/acme-prod');
    expect(instanceEntitlementsPath('acme-prod')).toBe(
      '/customers/instances/acme-prod/entitlements',
    );
  });
});

describe('quietChecks', () => {
  const checks = ['limitsReached', 'nearThreshold', 'silentInstances'] as const;

  it('names the checks that ran and found nothing', () => {
    const summary = summaryWith({
      checked: ['limitsReached', 'nearThreshold', 'silentInstances'],
      nearThreshold: { count: 1, items: [meter()] },
    });

    expect(quietChecks(summary, checks, t)).toEqual([
      'Pages.Dashboard.attention.checks.limitsReached {"defaultValue":"limitsReached"}',
      'Pages.Dashboard.attention.checks.silentInstances {"defaultValue":"silentInstances"}',
    ]);
  });

  it('leaves out a check the scopes excluded, even with a count of zero', () => {
    const summary = summaryWith({
      checked: ['limitsReached'],
      limitsReached: none,
    });

    expect(quietChecks(summary, checks, t)).toHaveLength(1);
  });

  it('adds billing when the view read it and found it quiet', () => {
    const summary = summaryWith({ checked: [] });

    expect(quietChecks(summary, [], t, { checked: true, quiet: true })).toEqual([
      'Pages.Dashboard.attention.checks.latePayments',
    ]);
    expect(quietChecks(summary, [], t, { checked: true, quiet: false })).toEqual(
      [],
    );
    expect(quietChecks(summary, [], t, { checked: false, quiet: true })).toEqual(
      [],
    );
  });
});
