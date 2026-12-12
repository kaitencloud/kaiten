import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw/http';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { handleGetDashboardSummary } from '@/api-client/msw.gen';
import {
  sessionToken,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import { WATCH_INSTANCES } from '@/test-fixtures/customer-watch-fixtures';
import { useFixedDate } from '@/test-fixtures/fixed-date';
import { buildDashboardSummary } from '../../../../../../e2e/app/_support/model/dashboard-summary';
import type { CustomersWatchSearch } from '../../../schemas/customers-watch-search.schema';
import { CustomerWatchView } from '../customer-watch-view';

// The page that follows the period of its address: what it draws from the readings of
// one period stays while the next is read, and the control that chooses the period is
// drawn from the address, so it is there whatever the reads do.

const getAuthToken = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth-token', () => ({ getAuthToken }));

const stable = vi.hoisted(() => ({
  billing: {
    available: false,
    isPending: false,
    summaryOf: () => null,
  },
  instances: { data: undefined as unknown },
}));

vi.mock('@/domains/billing', () => ({
  useInstancesBilling: () => stable.billing,
}));
vi.mock('@/domains/customer-management', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/domains/customer-management')>()),
  useInstancesWithRelations: () => stable.instances,
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}));

const NOW = new Date('2026-10-07T12:00:00.000Z');
useFixedDate(NOW);
type Range = '7d' | '30d' | '90d';

const problem = () =>
  HttpResponse.json(
    { code: 'UNAVAILABLE', detail: 'down', status: 503, title: 'down' },
    { headers: { 'Content-Type': 'application/problem+json' }, status: 503 },
  );

/** Answers the summary of each period, holding some back until they are let through. */
function answerSummaries({
  held = [],
  refused = [],
}: { held?: Range[]; refused?: Range[] } = {}) {
  const gates = new Map<string, () => void>();
  server.use(
    handleGetDashboardSummary(async ({ request }) => {
      const range = new URL(request.url).searchParams.get('range') as Range;
      if (refused.includes(range)) {
        return problem();
      }
      if (held.includes(range)) {
        await new Promise<void>((resolve) => gates.set(range, resolve));
      }

      return HttpResponse.json(buildDashboardSummary({ now: NOW, range }));
    }),
  );

  return (range: Range) =>
    waitFor(() => expect(gates.has(range)).toBe(true)).then(() =>
      gates.get(range)?.(),
    );
}

function renderPage(search: CustomersWatchSearch) {
  const onSearchChange = vi.fn();
  const client = new QueryClient();
  const tree = (current: CustomersWatchSearch) => (
    <QueryClientProvider client={client}>
      <CustomerWatchView
        onSearchChange={onSearchChange}
        search={current}
      />
    </QueryClientProvider>
  );
  const view = render(tree(search));

  return {
    ...view,
    onSearchChange,
    // The address changes: the page is given the new search, as the route does.
    follow: (next: CustomersWatchSearch) => view.rerender(tree(next)),
  };
}

const period = (label: string) => screen.getByRole('button', { name: label });
const rowNames = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .filter((row) => row.querySelector('[data-level]'))
    .map((row) => within(row).getAllByRole('link')[0]?.textContent);

beforeEach(() => {
  getAuthToken.mockReset();
  getAuthToken.mockResolvedValue(
    sessionToken(['read:customers', 'read:instances', 'read:licenses']),
  );
  stable.instances = { data: { instances: { items: WATCH_INSTANCES } } };
  window.localStorage.clear();
});

useBillingTexts();

describe('CustomerWatchView when the period changes', () => {
  it('keeps the control, its focus, the window, the counts and the narrowing while the next period is read', async () => {
    const release = answerSummaries({ held: ['90d'] });
    const page = renderPage({ level: 'act', range: '30d' });
    await waitFor(() => expect(screen.getByTestId('standing-window')).toHaveTextContent(/Reports and reads from/));
    expect(rowNames()).toEqual(['Delta', 'Hotel']);
    const counts = screen.getByTestId('customer-level-act').getAttribute('data-count');
    const control = period('90 days');
    control.focus();

    page.follow({ level: 'act', range: '90d' });

    // The same button is still there, still focused, now the pressed one, with the pending mark.
    expect(period('90 days')).toBe(control);
    expect(control).toHaveFocus();
    expect(control).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('standing-period-pending')).toBeInTheDocument();
    // The period being read says what it reads, and the one the readings are of says its window.
    expect(screen.getByTestId('standing-window')).toHaveTextContent(/over the last 90 days/);
    expect(screen.getByTestId('standing-window-30d')).toHaveTextContent(/Reports and reads from/);
    expect(screen.getByTestId('customer-level-act')).toHaveAttribute('data-count', counts);
    // Narrowed to the customers to act on all along: the full list does not flash.
    expect(rowNames()).toEqual(['Delta', 'Hotel']);

    await release('90d');
    await waitFor(() =>
      expect(screen.queryByTestId('standing-period-pending')).toBeNull(),
    );
    expect(control).toHaveFocus();
    expect(rowNames()).toEqual(['Delta', 'Hotel']);
  });

  it('still draws the control when the read of the next period is refused, and lets another be pressed', async () => {
    answerSummaries({ refused: ['7d'] });
    const page = renderPage({ level: undefined, range: '30d' });
    await waitFor(() => expect(screen.getByTestId('standing-window')).toHaveTextContent(/Reports and reads from/));

    page.follow({ level: undefined, range: '7d' });
    await waitFor(() => expect(screen.queryByRole('columnheader', { name: /Worst standing/ })).toBeNull());
    expect(screen.getByTestId('standing-window')).toHaveTextContent(/over the last 7 days/);

    // No standing, no window sentence, no error; the period can still be chosen.
    expect(screen.queryByRole('alert')).toBeNull();
    expect(period('7 days')).toHaveAttribute('aria-pressed', 'true');
    await userEvent.setup().click(period('90 days'));
    expect(page.onSearchChange).toHaveBeenCalledWith({ range: '90d' });

    page.follow({ level: undefined, range: '90d' });
    await waitFor(() => expect(screen.getByTestId('standing-window')).toHaveTextContent(/Reports and reads from/));
  });
});
