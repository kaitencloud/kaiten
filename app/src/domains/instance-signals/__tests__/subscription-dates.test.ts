import { describe, expect, it } from 'vite-plus/test';
import {
  dateSortKey,
  nextDueOf,
  runningTrialOf,
  type SubscriptionSummary,
} from '../logic/subscription-dates';

const NOW = new Date('2026-10-07T12:00:00.000Z');

const summary = (overrides: Partial<SubscriptionSummary>): SubscriptionSummary => ({
  cancelAtPeriodEnd: false,
  currentPeriodEnd: '2026-10-15T00:00:00.000Z',
  rawStatus: 'ACTIVE',
  status: 'ACTIVE',
  ...overrides,
});

describe('nextDueOf', () => {
  it('is the renewal of an active subscription', () => {
    expect(nextDueOf(summary({}))).toEqual({
      at: '2026-10-15T00:00:00.000Z',
      kind: 'renewal',
    });
  });

  it('is the end of the subscription when it is set to cancel at the end of its period', () => {
    expect(nextDueOf(summary({ cancelAtPeriodEnd: true }))).toEqual({
      at: '2026-10-15T00:00:00.000Z',
      kind: 'cancellation',
    });
  });

  it('is the date a subscription went past due, or past due with no date when none was sent', () => {
    expect(
      nextDueOf(
        summary({
          pastDueSince: '2026-09-01T00:00:00.000Z',
          rawStatus: 'PAST_DUE',
          status: 'PAST_DUE',
        }),
      ),
    ).toEqual({ kind: 'pastDue', since: '2026-09-01T00:00:00.000Z' });
    expect(
      nextDueOf(summary({ rawStatus: 'PAST_DUE', status: 'PAST_DUE' })),
    ).toEqual({ kind: 'pastDue', since: null });
  });

  it('is nothing for a subscription that is not billing, for a trial, and for an instance nobody subscribed', () => {
    expect(
      nextDueOf(summary({ rawStatus: 'CANCELED', status: 'CANCELED' })),
    ).toBeNull();
    expect(
      nextDueOf(summary({ rawStatus: 'TRIAL', status: 'TRIAL' })),
    ).toBeNull();
    expect(
      nextDueOf(summary({ rawStatus: 'PAUSED', status: undefined })),
    ).toBeNull();
    expect(nextDueOf(null)).toBeNull();
  });
});

describe('runningTrialOf', () => {
  it('is the end of a trial that is running', () => {
    expect(
      runningTrialOf(
        summary({
          rawStatus: 'TRIAL',
          status: 'TRIAL',
          trialEndsAt: '2026-10-13T00:00:00.000Z',
        }),
        NOW,
      ),
    ).toEqual({ endsAt: '2026-10-13T00:00:00.000Z', over: false });
    expect(
      runningTrialOf(summary({ rawStatus: 'TRIAL', status: 'TRIAL' }), NOW),
    ).toEqual({ endsAt: null, over: false });
  });

  it('says a trial whose end has passed is over, from the instant', () => {
    const ending = (at: string) =>
      runningTrialOf(
        summary({ rawStatus: 'TRIAL', status: 'TRIAL', trialEndsAt: at }),
        NOW,
      );

    expect(ending('2026-10-07T11:59:59.000Z')?.over).toBe(true);
    expect(ending('2026-10-07T12:00:00.000Z')?.over).toBe(true);
    expect(ending('2026-10-07T12:00:01.000Z')?.over).toBe(false);
  });

  it('is none for any other state, whatever date a subscription carries', () => {
    expect(
      runningTrialOf(summary({ trialEndsAt: '2026-10-13T00:00:00.000Z' }), NOW),
    ).toBeNull();
    expect(runningTrialOf(null, NOW)).toBeNull();
  });
});

describe('dateSortKey', () => {
  it('is the time of a date, and nothing for none', () => {
    expect(dateSortKey('2026-10-15T00:00:00.000Z')).toBe(
      Date.parse('2026-10-15T00:00:00.000Z'),
    );
    expect(dateSortKey(null)).toBeUndefined();
    expect(dateSortKey(undefined)).toBeUndefined();
    expect(dateSortKey('garbage')).toBeUndefined();
  });
});
