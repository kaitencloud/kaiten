import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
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
import { useFixedDate } from '@/test-fixtures/fixed-date';
import { buildDashboardSummary } from '../../../../../e2e/app/_support/model/dashboard-summary';
import type { InstancesSearch } from '../../schemas/instances-search.schema';
import { InstancesPageContent } from '../instances-page-content';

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
  useCheckoutSessionsOffered: () => false,
  useInstancesBilling: () => stable.billing,
}));
vi.mock('@/domains/customer-management', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/domains/customer-management')>()),
  useCustomersSectionTabs: () => [],
  useInstancesWithRelations: () => stable.instances,
}));
vi.mock('@/functionals/route-tabs', () => ({ RouteTabs: () => null }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}));
// What the table is told to narrow to is what matters here, not the table.
vi.mock('../instance-table', () => ({
  InstancesTable: ({
    activeSignal,
    period,
  }: {
    activeSignal?: string;
    period?: ReactNode;
  }) => (
    <div data-active={activeSignal ?? ''} data-testid="table">
      {/* The period is on the toolbar's line, which the table draws. */}
      <div role="toolbar">{period}</div>
    </div>
  ),
}));

const NOW = new Date('2026-10-07T12:00:00.000Z');
useFixedDate(NOW);
type Range = '7d' | '30d' | '90d';

const SUMMARY_ROW = (range: Range) =>
  buildDashboardSummary({ now: NOW, range }).usageReports.byInstance[0];

const problem = () =>
  HttpResponse.json(
    { code: 'UNAVAILABLE', detail: 'down', status: 503, title: 'down' },
    { headers: { 'Content-Type': 'application/problem+json' }, status: 503 },
  );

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

function renderPage(search: InstancesSearch) {
  const onSearchChange = vi.fn();
  const client = new QueryClient();
  const tree = (current: InstancesSearch) => (
    <QueryClientProvider client={client}>
      <InstancesPageContent onSearchChange={onSearchChange} search={current} />
    </QueryClientProvider>
  );
  const view = render(tree(search));

  return {
    ...view,
    onSearchChange,
    follow: (next: InstancesSearch) => view.rerender(tree(next)),
  };
}

const period = (label: string) => screen.getByRole('button', { name: label });

beforeEach(() => {
  getAuthToken.mockReset();
  getAuthToken.mockResolvedValue(
    sessionToken(['read:customers', 'read:instances', 'read:licenses']),
  );
  stable.instances = {
    data: {
      instances: {
        items: [
          {
            customer: { name: 'Acme', slug: 'acme' },
            endLicenseDate: '2026-10-01T00:00:00.000Z',
            name: 'Acme Prod',
            slug: SUMMARY_ROW('30d')?.instanceSlug ?? 'acme-prod',
          },
        ],
      },
    },
  };
  window.localStorage.clear();
});

useBillingTexts();

describe('InstancesPageContent when the period changes', () => {
  it('keeps the control, its focus, the window, the standing counts and the narrowing while the next period is read', async () => {
    const release = answerSummaries({ held: ['90d'] });
    const page = renderPage({ range: '30d', signal: 'atLimit' });
    await waitFor(() => expect(screen.getByTestId('standing-window')).toHaveTextContent(/Reports and reads from/));
    // The count of the standing is drawn, and the list is narrowed to it.
    expect(screen.getByTestId('instance-signal-atLimit')).toBeInTheDocument();
    expect(screen.getByTestId('table')).toHaveAttribute('data-active', 'atLimit');
    const control = period('90 days');
    control.focus();

    page.follow({ range: '90d', signal: 'atLimit' });

    expect(period('90 days')).toBe(control);
    expect(control).toHaveFocus();
    expect(control).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('standing-period-pending')).toBeInTheDocument();
    // The period being read says what it reads, and the one the readings are of says its window.
    expect(screen.getByTestId('standing-window')).toHaveTextContent(/over the last 90 days/);
    expect(screen.getByTestId('standing-window-30d')).toHaveTextContent(/Reports and reads from/);
    expect(screen.getByTestId('instance-signal-atLimit')).toBeInTheDocument();
    // Still narrowed: the whole list does not flash back.
    expect(screen.getByTestId('table')).toHaveAttribute('data-active', 'atLimit');

    await release('90d');
    await waitFor(() =>
      expect(screen.queryByTestId('standing-period-pending')).toBeNull(),
    );
    expect(control).toHaveFocus();
    expect(screen.getByTestId('table')).toHaveAttribute('data-active', 'atLimit');
  });

  it('still draws the control when the read of the next period is refused, and lets another be pressed', async () => {
    answerSummaries({ refused: ['7d'] });
    const page = renderPage({ range: '30d', signal: undefined });
    await waitFor(() => expect(screen.getByTestId('standing-window')).toHaveTextContent(/Reports and reads from/));

    page.follow({ range: '7d', signal: undefined });
    // The read is refused: the standing counts go, the period and what it reads stay.
    await waitFor(() => expect(screen.queryByTestId('instance-signal-atLimit')).toBeNull());
    expect(screen.getByTestId('standing-window')).toHaveTextContent(/over the last 7 days/);

    expect(period('7 days')).toHaveAttribute('aria-pressed', 'true');
    await userEvent.setup().click(period('90 days'));
    expect(page.onSearchChange).toHaveBeenCalledWith({ range: '90d' });

    page.follow({ range: '90d', signal: undefined });
    await waitFor(() => expect(screen.getByTestId('standing-window')).toHaveTextContent(/Reports and reads from/));
    expect(screen.getByTestId('instance-signal-atLimit')).toBeInTheDocument();
  });
});
