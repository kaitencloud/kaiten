import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vite-plus/test';
import { day, NOW } from '@/test-fixtures/instance-signals-fixtures';
import { useBillingTexts } from '@/test-fixtures/billing-test-support';
import { useFixedDate } from '@/test-fixtures/fixed-date';
import { TermEndCell } from '../components/term-end-cell';
import { termOf } from '../logic/term';

useBillingTexts();
useFixedDate(NOW);

describe('TermEndCell', () => {
  it('says an expired term in days gone by, and tones it as a failure', () => {
    const { container } = render(<TermEndCell term={termOf(day(-6), NOW)} />);

    expect(screen.getByText('Oct 1, 2026')).toBeVisible();
    expect(screen.getByText('expired 6 days ago')).toBeVisible();
    expect(container.querySelector('[data-term]')).toHaveAttribute(
      'data-term',
      'expired',
    );
  });

  it('says a term still to run in days, and tones it as a warning only when it is soon', () => {
    const { unmount } = render(<TermEndCell term={termOf(day(30), NOW)} />);
    expect(screen.getByText('in 30 days')).toHaveClass('bg-warning-subtle');
    unmount();
    render(<TermEndCell term={termOf(day(31), NOW)} />);
    expect(screen.getByText('in 31 days')).not.toHaveClass('bg-warning-subtle');
  });

  it('says today for a term that ends later the same UTC day, and an expired one that ended today', () => {
    const { unmount } = render(
      <TermEndCell term={termOf('2026-10-07T20:00:00.000Z', NOW)} />,
    );
    expect(screen.getByText('today')).toBeVisible();
    unmount();
    render(<TermEndCell term={termOf('2026-10-07T08:00:00.000Z', NOW)} />);
    expect(screen.getByText('expired today')).toBeVisible();
  });

  it('says nothing but a dash, for a screen reader to read as "no end date", of a term with none', () => {
    render(<TermEndCell term={termOf(null, NOW)} />);

    expect(screen.getByText('No end date')).toHaveClass('sr-only');
    expect(screen.queryByText(/days/)).toBeNull();
  });
});
