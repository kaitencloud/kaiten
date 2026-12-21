import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vite-plus/test';
import { watchCustomers } from '../logic/customer-watch';
import { watched, watchSignals, WATCH_INSTANCES } from '@/test-fixtures/customer-watch-fixtures';
import { reading, signalsOf } from '@/test-fixtures/instance-signals-fixtures';
import { useBillingTexts } from '@/test-fixtures/billing-test-support';
import { SignalBadges } from '../components/signal-badges';

useBillingTexts();

const rows = (reads?: { billing: boolean; standing: boolean }) => {
  const signals = watchSignals(reads);

  return watchCustomers(WATCH_INSTANCES, signals.rowOf, signals.reads).rows;
};
const customer = (name: string, reads?: { billing: boolean; standing: boolean }) =>
  rows(reads).find((row) => row.customer.name === name)!;

describe('SignalBadges', () => {
  it('groups the signals of a customer behind the words "To act on" and "To look at", each as a badge with a word', () => {
    const delta = customer('Delta');
    const { container } = render(<SignalBadges complete signals={delta.signals} />);

    const act = within(container.querySelector('[data-tone="act"]') as HTMLElement);
    expect(act.getByText('To act on')).toBeVisible();
    for (const word of ['At limit', 'Past due', 'Term expired']) {
      expect(act.getByText(word)).toBeVisible();
    }
    const look = within(container.querySelector('[data-tone="look"]') as HTMLElement);
    expect(look.getByText('To look at')).toBeVisible();
    for (const word of ['Degraded', 'Watch', 'Silent', 'Archived version']) {
      expect(look.getByText(word)).toBeVisible();
    }
  });

  it('names the instance behind a signal, and the number of them when several raise it', () => {
    const delta = customer('Delta');
    const { container } = render(<SignalBadges complete signals={delta.signals} />);

    expect(container.querySelector('[data-signal="pastDue"]')).toHaveTextContent('Delta Production');
    expect(container.querySelector('[data-signal="pastDue"]')).toHaveAttribute('title', 'Delta Production');
  });

  it('gives the names of the instances behind a signal several raise as text, not only as a title', () => {
    const instances = [
      watched({ customer: 'Zulu', name: 'Zulu One', reading: reading('silent') }),
      watched({ customer: 'Zulu', name: 'Zulu Two', reading: reading('silent') }),
    ];
    const signals = signalsOf(instances);
    const zulu = watchCustomers(instances, signals.rowOf, signals.reads).rows[0]!;
    const { container } = render(<SignalBadges complete signals={zulu.signals} />);

    const badge = container.querySelector('[data-signal="silent"]') as HTMLElement;
    expect(badge).toHaveTextContent('2 instances');
    expect(badge.querySelector('.sr-only')).toHaveTextContent('Zulu One, Zulu Two');
    expect(badge).toHaveAttribute('title', 'Zulu One, Zulu Two');
  });

  it('says "nothing to report" for a customer with no signal while every read is in, and "no known signal" while one is missing', () => {
    const echo = customer('Echo');
    const { rerender } = render(<SignalBadges complete signals={echo.signals} />);
    expect(screen.getByText('Nothing to report')).toBeVisible();

    rerender(<SignalBadges complete={false} signals={echo.signals} />);
    expect(screen.getByText('No known signal')).toBeVisible();
    expect(screen.queryByText('Nothing to report')).toBeNull();
  });

  it('draws a customer with a maintenance and nothing else without a signal', () => {
    const echo = customer('Echo');

    expect(echo.worstStatus).toBe('MAINTENANCE');
    expect(echo.signals).toEqual([]);
  });

  it('lists the signals one instance raises itself, with no word of tone, and a dash for none', () => {
    const { container, rerender } = render(<SignalBadges complete kinds={['pastDue', 'termExpired']} />);
    expect(container.querySelectorAll('[data-signal]')).toHaveLength(2);
    expect(screen.queryByText('To act on')).toBeNull();

    rerender(<SignalBadges complete kinds={[]} />);
    expect(container.querySelectorAll('[data-signal]')).toHaveLength(0);
    expect(container).toHaveTextContent('—');
  });

  it('leaves out the signals of a read that is missing', () => {
    const delta = customer('Delta', { billing: false, standing: false });
    const { container } = render(<SignalBadges complete={false} signals={delta.signals} />);

    for (const kind of ['atLimit', 'pastDue', 'watch', 'silent']) {
      expect(container.querySelector(`[data-signal="${kind}"]`), kind).toBeNull();
    }
    expect(container.querySelector('[data-signal="termExpired"]')).not.toBeNull();
  });
});
