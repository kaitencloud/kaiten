import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vite-plus/test';
import { useBillingTexts } from '@/test-fixtures/billing-test-support';
import {
  watched,
  watchOf,
  watchSignals,
} from '@/test-fixtures/customer-watch-fixtures';
import { signalsOf } from '@/test-fixtures/instance-signals-fixtures';
import { WatchTable } from '../watch-table';
import { toEntries } from '../watch-entries';

useBillingTexts();

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    params,
    to,
    ...props
  }: {
    children: React.ReactNode;
    params?: Record<string, string>;
    to: string;
  }) => (
    <a href={to.replace(/\$(\w+)/g, (_, key) => params?.[key] ?? '')} {...props}>
      {children}
    </a>
  ),
}));

function renderTable(reads = { billing: true, standing: true }, pending = {}) {
  const signals = watchSignals(reads, pending);
  const watch = watchOf(signals);
  window.localStorage.clear();

  return render(
    <QueryClientProvider client={new QueryClient()}>
      <WatchTable
        complete={watch.complete}
        entries={toEntries(watch.rows, signals.rowOf)}
        signals={signals}
      />
    </QueryClientProvider>,
  );
}

const customers = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .filter((row) => row.querySelector('[data-level]'))
    .map((row) => within(row).getAllByRole('link')[0]?.textContent);

describe('WatchTable', () => {
  it('lists the customers in the order of urgency it is given, until a column is sorted', () => {
    renderTable();

    expect(customers()).toEqual(['Delta', 'Hotel', 'Golf', 'Echo', 'Foxtrot']);
  });

  it('has a link to the page of each customer', () => {
    renderTable();

    expect(screen.getByRole('link', { name: 'Delta' })).toHaveAttribute('href', '/customers/delta');
  });

  it.each([
    ['watch', '/customers/watch/overview'],
    ['new', '/customers/new/overview'],
    ['checkout-sessions', '/customers/checkout-sessions/overview'],
    ['acme', '/customers/acme'],
  ])(
    'links the customer whose slug is %s to %s, the page of that customer',
    (slug, href) => {
      const instance = watched({ customer: slug, name: `${slug} Production` });
      const signals = signalsOf([instance]);
      const watch = watchOf(signals, [instance]);
      window.localStorage.clear();

      render(
        <QueryClientProvider client={new QueryClient()}>
          <WatchTable
            complete={watch.complete}
            entries={toEntries(watch.rows, signals.rowOf)}
            signals={signals}
          />
        </QueryClientProvider>,
      );

      expect(screen.getByRole('link', { name: slug })).toHaveAttribute('href', href);
    },
  );

  it('opens a customer to list its instances, each linking to the instance', async () => {
    const user = userEvent.setup();
    renderTable();
    expect(screen.queryByRole('link', { name: 'Delta Mexico' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Instances of Delta' }));

    expect(screen.getByRole('link', { name: 'Delta Mexico' })).toHaveAttribute(
      'href',
      '/customers/instances/delta-mexico',
    );
    expect(screen.getAllByRole('link', { name: /^Delta / })).toHaveLength(3);
    // The customers are still the five rows with a level.
    expect(customers()).toHaveLength(5);
  });

  it('sorts the customers and the instances of an open customer by the same weight, the most urgent first', async () => {
    const user = userEvent.setup();
    renderTable();
    await user.click(screen.getByRole('button', { name: 'Instances of Delta' }));

    await user.click(within(screen.getByRole('columnheader', { name: /Signals/ })).getByRole('button'));

    // Hotel (one signal to act on) comes after Delta (many), and Golf (one to look at) after it.
    expect(customers().slice(0, 3)).toEqual(['Delta', 'Hotel', 'Golf']);
    // Delta Production raises three to act on, Mexico and Legacy two to look at: the first is the most urgent.
    const instanceNames = screen
      .getAllByRole('link', { name: /^Delta / })
      .map((link) => link.textContent);
    expect(instanceNames[0]).toBe('Delta Production');
    expect(instanceNames.at(-1)).not.toBe('Delta Production');
  });

  it('has the standing and the last activity where the summary is read, and not otherwise', () => {
    const { unmount } = renderTable();
    expect(screen.getByRole('columnheader', { name: /Worst standing/ })).toBeVisible();
    expect(screen.getByRole('columnheader', { name: /Last activity/ })).toBeVisible();
    unmount();

    renderTable({ billing: true, standing: false });
    expect(screen.queryByRole('columnheader', { name: /Worst standing/ })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: /Last activity/ })).toBeNull();
    expect(screen.getByRole('columnheader', { name: /Nearest term end/ })).toBeVisible();
  });

  it('holds the place of the standing while the summary is read', () => {
    renderTable({ billing: true, standing: false }, { standing: true });

    expect(screen.getAllByTestId('watch-cell-pending').length).toBeGreaterThan(0);
  });

  it('says the level of each customer in words', () => {
    renderTable();

    const row = (name: string) =>
      screen.getByRole('link', { name }).closest('tr') as HTMLElement;
    expect(within(row('Delta')).getByText('To act on', { selector: '[data-level]' })).toBeVisible();
    expect(within(row('Golf')).getByText('To look at', { selector: '[data-level]' })).toBeVisible();
    expect(within(row('Foxtrot')).getByText('Nothing to report', { selector: '[data-level]' })).toBeVisible();
  });

  it('says "no known signal" in the place of "nothing to report" while a read is missing', () => {
    renderTable({ billing: false, standing: true });

    const row = screen.getByRole('link', { name: 'Foxtrot' }).closest('tr') as HTMLElement;
    expect(within(row).getByText('No known signal', { selector: '[data-level]' })).toBeVisible();
  });
});
