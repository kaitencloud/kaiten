import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vite-plus/test';
import {
  type CustomerFigures,
  customerFigures,
  buildSignalRow,
  type SubscriptionSummary,
} from '@/domains/instance-signals';
import type { InstanceReading } from '@/domains/instance-standing';
import { useBillingTexts } from '@/test-fixtures/billing-test-support';
import { useFixedDate } from '@/test-fixtures/fixed-date';
import { CustomerFiguresRow } from '../customer-figures-row';

useBillingTexts();

const NOW = new Date('2026-10-07T12:00:00.000Z');
useFixedDate(NOW);

const day = (offset: number) =>
  new Date(NOW.getTime() + offset * 86_400_000).toISOString();

type Seed = {
  endLicenseDate: string | null;
  name: string;
  slug: string;
  standing?: InstanceReading['standing'];
  subscription?: Partial<SubscriptionSummary>;
};

const SEEDS: Seed[] = [
  { endLicenseDate: day(-6), name: 'Late', slug: 'late', standing: 'silent', subscription: { pastDueSince: day(-9), rawStatus: 'PAST_DUE', status: 'PAST_DUE' } },
  { endLicenseDate: day(40), name: 'Prod', slug: 'prod', standing: 'atLimit' },
  { endLicenseDate: day(90), name: 'Trial', slug: 'trial', standing: 'watch', subscription: { rawStatus: 'TRIAL', status: 'TRIAL', trialEndsAt: day(5) } },
];

function figuresOf(
  seeds: Seed[],
  reads = { billing: true, standing: true },
): CustomerFigures<Seed> {
  return customerFigures(
    seeds,
    (seed) =>
      buildSignalRow(seed, {
        now: NOW,
        reading: reads.standing && seed.standing ? ({ standing: seed.standing } as InstanceReading) : null,
        subscription:
          reads.billing && seed.subscription
            ? { cancelAtPeriodEnd: false, currentPeriodEnd: day(8), rawStatus: 'ACTIVE', status: 'ACTIVE', ...seed.subscription }
            : null,
      }),
    reads,
  );
}

const figure = (key: string) => screen.getByTestId(`customer-figure-${key}`);

describe('CustomerFiguresRow', () => {
  it('shows the instances, the standings, the nearest term, the trials and what is past due', () => {
    render(<CustomerFiguresRow figures={figuresOf(SEEDS)} />);

    expect(figure('instances')).toHaveTextContent('3');
    expect(figure('atLimit')).toHaveTextContent('1');
    expect(figure('watch')).toHaveTextContent('1');
    expect(figure('silent')).toHaveTextContent('1');
    expect(figure('trial')).toHaveTextContent('1');
    expect(figure('trial')).toHaveTextContent('Next ends Oct 12, 2026');
    expect(figure('pastDue')).toHaveTextContent('1');
  });

  it('words a trial end that has passed as ended, when no trial end is still to come', () => {
    const over: Seed[] = [
      { endLicenseDate: day(90), name: 'Old', slug: 'old', subscription: { rawStatus: 'TRIAL', status: 'TRIAL', trialEndsAt: day(-2) } },
    ];
    render(<CustomerFiguresRow figures={figuresOf(over, { billing: true, standing: false })} />);

    expect(figure('trial')).toHaveTextContent('Ended Oct 5, 2026');
    expect(figure('trial')).not.toHaveTextContent('Next ends');
  });

  it('shows the most overdue term, with its instance and how long ago it ended', () => {
    render(<CustomerFiguresRow figures={figuresOf(SEEDS)} />);

    expect(figure('nearestTerm')).toHaveTextContent('Oct 1, 2026');
    expect(figure('nearestTerm')).toHaveTextContent('Late');
    expect(figure('nearestTerm')).toHaveTextContent('expired 6 days ago');
  });

  it('shows the next term to end when none is over', () => {
    render(<CustomerFiguresRow figures={figuresOf(SEEDS.slice(1))} />);

    expect(figure('nearestTerm')).toHaveTextContent('Nov 16, 2026');
    expect(figure('nearestTerm')).toHaveTextContent('in 40 days');
  });

  it('leaves out the standing without the summary, and the trials and the past due without billing', () => {
    const { rerender } = render(
      <CustomerFiguresRow figures={figuresOf(SEEDS, { billing: true, standing: false })} />,
    );
    expect(screen.queryByTestId('customer-figure-atLimit')).toBeNull();
    expect(screen.queryByTestId('customer-figure-silent')).toBeNull();
    expect(figure('trial')).toBeVisible();

    rerender(
      <CustomerFiguresRow figures={figuresOf(SEEDS, { billing: false, standing: true })} />,
    );
    expect(screen.queryByTestId('customer-figure-trial')).toBeNull();
    expect(screen.queryByTestId('customer-figure-pastDue')).toBeNull();
    expect(figure('atLimit')).toBeVisible();

    rerender(
      <CustomerFiguresRow figures={figuresOf(SEEDS, { billing: false, standing: false })} />,
    );
    expect(screen.getAllByTestId(/^customer-figure-/)).toHaveLength(2);
  });

  it('says there is no date for a customer with no instance', () => {
    render(<CustomerFiguresRow figures={figuresOf([])} />);

    expect(figure('instances')).toHaveTextContent('0');
    expect(figure('nearestTerm')).toHaveTextContent('No date');
  });
});
