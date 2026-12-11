import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vite-plus/test';
import { buildSignalRow } from '@/domains/instance-signals';
import { useBillingTexts } from '@/test-fixtures/billing-test-support';
import { useFixedDate } from '@/test-fixtures/fixed-date';
import {
  LastActivityCell,
  NextDueCell,
  StandingCell,
  TermEndCell,
  TrialEndCell,
} from '../signal-cells';
import {
  day,
  METER,
  NOW,
  reading,
  signalsOf,
  subscription,
  WINDOW,
} from '@/test-fixtures/instance-signals-fixtures';

useBillingTexts();
useFixedDate(NOW);

const row = (
  options: Partial<Parameters<typeof buildSignalRow>[1]> & {
    endsAt?: string | null;
  } = {},
) =>
  buildSignalRow(
    { endLicenseDate: options.endsAt ?? null, slug: 'x' },
    {
      now: NOW,
      reading: options.reading ?? null,
      subscription: options.subscription ?? null,
    },
  );

describe('TermEndCell', () => {
  it('says an expired term in days gone by, and tones it as a failure', () => {
    const { container } = render(<TermEndCell row={row({ endsAt: day(-6) })} />);

    expect(screen.getByText('Oct 1, 2026')).toBeVisible();
    expect(screen.getByText('expired 6 days ago')).toBeVisible();
    expect(container.querySelector('[data-term]')).toHaveAttribute(
      'data-term',
      'expired',
    );
  });

  it('says a term still to run in days, and tones it as a warning only when it is soon', () => {
    const { unmount } = render(<TermEndCell row={row({ endsAt: day(30) })} />);
    expect(screen.getByText('in 30 days')).toHaveClass('bg-warning-subtle');
    unmount();
    render(<TermEndCell row={row({ endsAt: day(31) })} />);
    expect(screen.getByText('in 31 days')).not.toHaveClass('bg-warning-subtle');
  });

  it('says today for a term that ends later the same UTC day, and an expired one that ended today', () => {
    const { unmount } = render(
      <TermEndCell row={row({ endsAt: '2026-10-07T20:00:00.000Z' })} />,
    );
    expect(screen.getByText('today')).toBeVisible();
    unmount();
    render(<TermEndCell row={row({ endsAt: '2026-10-07T08:00:00.000Z' })} />);
    expect(screen.getByText('expired today')).toBeVisible();
  });

  it('says nothing but a dash, for a screen reader to read as "no end date", of a term with none', () => {
    render(<TermEndCell row={row({ endsAt: null })} />);

    expect(screen.getByText('No end date')).toHaveClass('sr-only');
    expect(screen.queryByText(/days/)).toBeNull();
  });
});

describe('TrialEndCell and NextDueCell', () => {
  const signals = signalsOf([]);

  it('says the end of a trial that is running, with its distance', () => {
    render(
      <TrialEndCell
        row={row({
          subscription: subscription({
            rawStatus: 'TRIAL',
            status: 'TRIAL',
            trialEndsAt: day(6),
          }),
        })}
        signals={signals}
      />,
    );

    expect(screen.getByText('Oct 13, 2026')).toBeVisible();
    expect(screen.getByText('in 6 days')).toBeVisible();
  });

  it.each([
    ['earlier today, which is over', -3_600_000, 'expired today'],
    ['later today, which is still to come', 3_600_000, 'today'],
  ])('says a trial that ends %s as "%s"', (_name, offset, text) => {
    render(
      <TrialEndCell
        row={row({
          subscription: subscription({
            rawStatus: 'TRIAL',
            status: 'TRIAL',
            trialEndsAt: new Date(NOW.getTime() + offset).toISOString(),
          }),
        })}
        signals={signals}
      />,
    );

    expect(screen.getByText(text)).toBeVisible();
  });

  it('says nothing of an instance that is not on trial', () => {
    render(<TrialEndCell row={row({ subscription: subscription() })} signals={signals} />);

    expect(screen.queryByText(/days/)).toBeNull();
  });

  it('has a placeholder while the subscriptions are read', () => {
    render(
      <NextDueCell
        row={row()}
        signals={signalsOf([], { billing: false, standing: true }, { billing: true })}
      />,
    );

    expect(screen.getByTestId('signal-cell-pending')).toBeVisible();
  });

  it.each([
    [
      'a renewal',
      subscription(),
      ['Oct 15, 2026', 'Renewal'],
    ],
    [
      'the end of a subscription set to cancel at the end of its period',
      subscription({ cancelAtPeriodEnd: true }),
      ['Oct 15, 2026', 'Subscription ends'],
    ],
    [
      'since when a subscription is past due',
      subscription({
        pastDueSince: '2026-09-01T00:00:00.000Z',
        rawStatus: 'PAST_DUE',
        status: 'PAST_DUE',
      }),
      ['Past due since Sep 1, 2026'],
    ],
  ])('says %s', (_name, summary, texts) => {
    render(<NextDueCell row={row({ subscription: summary })} signals={signals} />);

    for (const text of texts) {
      expect(screen.getByText(text)).toBeVisible();
    }
  });

  it('says past due with no date when the API sent none', () => {
    render(
      <NextDueCell
        row={row({
          subscription: subscription({
            rawStatus: 'PAST_DUE',
            status: 'PAST_DUE',
          }),
        })}
        signals={signals}
      />,
    );

    expect(screen.getByText('Past due')).toBeVisible();
  });
});

describe('StandingCell', () => {
  it('shows the badge and the meter that decides it', () => {
    const { container } = render(
      <StandingCell
        row={row({ reading: reading('atLimit', { headline: METER }) })}
        signals={signalsOf([])}
      />,
    );

    expect(container.querySelector('[data-standing]')).toHaveAttribute(
      'data-standing',
      'atLimit',
    );
    const meter = container.querySelector('[data-meter]');
    expect(meter).toHaveTextContent('Seats: 50 of 50');
    // The full reading is on hover and read out to assistive technology.
    expect(meter).toHaveAttribute(
      'title',
      'Seats: 50 of 50 seats (Limit reached)',
    );
    expect(meter?.querySelector('.sr-only')).toHaveTextContent(
      'seats (Limit reached)',
    );
  });

  it('says there is no meter for an instance none decides, and nothing for one the summary does not list', () => {
    const { unmount } = render(
      <StandingCell
        row={row({ reading: reading('healthy') })}
        signals={signalsOf([])}
      />,
    );
    expect(screen.getByText('No metered entitlement')).toBeVisible();
    unmount();
    const empty = render(<StandingCell row={row()} signals={signalsOf([])} />);
    expect(empty.container).toBeEmptyDOMElement();
  });

  it('has a placeholder while the summary is read', () => {
    render(
      <StandingCell
        row={row()}
        signals={signalsOf([], { billing: true, standing: false }, { standing: true })}
      />,
    );

    expect(screen.getByTestId('signal-cell-pending')).toBeVisible();
  });
});

describe('LastActivityCell', () => {
  const signals = signalsOf([]);

  it('says the latest of the last report and the last read, and which it was', () => {
    render(
      <LastActivityCell
        row={row({
          reading: reading('healthy', {
            lastReadAt: '2026-10-06T08:30:00.000Z',
            lastReportAt: '2026-10-04T09:00:00.000Z',
          }),
        })}
        signals={signals}
      />,
    );

    expect(screen.getByText(/Oct 6, 2026/)).toBeVisible();
    expect(screen.getByText('Read')).toBeVisible();
  });

  it('says since when there is nothing, once for both records when they start the same day', () => {
    render(
      <LastActivityCell
        row={row({ reading: reading('silent') })}
        signals={signals}
      />,
    );

    expect(
      screen.getByText('No accepted report or read since Sep 8, 2026'),
    ).toBeVisible();
    expect(screen.queryByText(/never/i)).toBeNull();
  });

  it('names both starts when a retention cuts one of the records', () => {
    const cut = signalsOf([]);
    render(
      <LastActivityCell
        row={row({ reading: reading('silent') })}
        signals={{
          ...cut,
          standing: {
            ...cut.standing,
            window: { ...WINDOW, usageHistoryFrom: '2026-09-28T00:00:00.000Z' },
          },
        }}
      />,
    );

    expect(
      screen.getByText(
        'No accepted report since Sep 28, 2026, no read since Sep 8, 2026',
      ),
    ).toBeVisible();
  });

  it('is empty for an instance the summary does not list', () => {
    const { container } = render(
      <LastActivityCell row={row()} signals={signals} />,
    );

    expect(container).toBeEmptyDOMElement();
  });
});
