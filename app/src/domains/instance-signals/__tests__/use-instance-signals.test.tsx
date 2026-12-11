import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { HttpResponse } from 'msw/http';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { handleGetDashboardSummary } from '@/api-client/msw.gen';
import type { InstancesBilling } from '@/domains/billing';
import { useFixedDate } from '@/test-fixtures/fixed-date';
import { sessionToken } from '@/test-fixtures/billing-test-support';
import { buildDashboardSummary } from '../../../../e2e/app/_support/model/dashboard-summary';
import { useInstanceSignals } from '..';

const getAuthToken = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth-token', () => ({ getAuthToken }));

const NOW = new Date('2026-10-07T12:00:00.000Z');
const SUMMARY_SCOPES = ['read:customers', 'read:instances', 'read:licenses'];

useFixedDate(NOW);

const SUMMARY = buildDashboardSummary({ now: NOW, range: '30d' });
const KNOWN = SUMMARY.usageReports.byInstance[0];

const billing = (overrides: Partial<InstancesBilling> = {}): InstancesBilling => ({
  available: true,
  isPending: false,
  summaryOf: (slug) =>
    slug === 'acme-prod'
      ? {
          cancelAtPeriodEnd: false,
          currentPeriodEnd: '2026-10-15T00:00:00.000Z',
          rawStatus: 'ACTIVE',
          status: 'ACTIVE',
        }
      : null,
  ...overrides,
});

const NO_BILLING = billing({ available: false, summaryOf: () => null });

function answerSummary() {
  const requests: string[] = [];
  server.use(
    handleGetDashboardSummary(({ request }) => {
      requests.push(new URL(request.url).searchParams.get('range') ?? '');

      return HttpResponse.json(SUMMARY);
    }),
  );

  return requests;
}

function render(
  options: Parameters<typeof useInstanceSignals>[0],
  client = new QueryClient(),
) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );

  return renderHook(
    (props: Parameters<typeof useInstanceSignals>[0]) =>
      useInstanceSignals(props),
    { initialProps: options, wrapper },
  );
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

beforeEach(() => {
  getAuthToken.mockReset();
  getAuthToken.mockResolvedValue(sessionToken(SUMMARY_SCOPES));
});

describe('useInstanceSignals', () => {
  it('joins the term, the subscription and the standing of an instance, and counts all seven signals', async () => {
    answerSummary();

    const { result } = render({ billing: billing() });
    await waitFor(() => expect(result.current.reads.standing).toBe(true));

    expect(result.current.reads).toEqual({ billing: true, standing: true });
    expect(result.current.keys).toHaveLength(7);
    expect(result.current.standing.window?.range).toBe('30d');
    const row = result.current.rowOf({
      endLicenseDate: '2026-10-25T00:00:00.000Z',
      slug: KNOWN.instanceSlug,
    });
    expect(row.standing?.standing).toBe(KNOWN.standing);
    expect(row.term).toMatchObject({ days: 18, kind: 'future', soon: true });
    expect(
      result.current.rowOf({ endLicenseDate: null, slug: 'acme-prod' })
        .nextDue,
    ).toEqual({ at: '2026-10-15T00:00:00.000Z', kind: 'renewal' });
  });

  it('reads today once, as the page opens', async () => {
    answerSummary();

    const { result, rerender } = render({ billing: billing() });
    const first = result.current.now;
    expect(first.toISOString()).toBe(NOW.toISOString());

    // The clock moves on, and something the signals depend on changes: they are
    // computed again, and today is still the day the page opened.
    vi.setSystemTime(new Date('2026-10-09T12:00:00.000Z'));
    rerender({ billing: billing({ available: false, summaryOf: () => null }) });

    expect(result.current.billing.columns).toBe(false);
    expect(result.current.now).toBe(first);
    expect(result.current.now.toISOString()).toBe(NOW.toISOString());
    expect(
      result.current.rowOf({ endLicenseDate: '2026-10-25T00:00:00.000Z', slug: 'x' }).term,
    ).toMatchObject({ days: 18 });
  });

  it('gives an instance the summary does not list no standing, and still counts the others', async () => {
    answerSummary();

    const { result } = render({ billing: billing() });
    await waitFor(() => expect(result.current.reads.standing).toBe(true));

    expect(
      result.current.rowOf({ endLicenseDate: null, slug: 'created-since' })
        .standing,
    ).toBeNull();
  });

  it('asks for the period it is given', async () => {
    const requests = answerSummary();

    const { result } = render({ billing: billing(), range: '7d' });
    await waitFor(() => expect(result.current.reads.standing).toBe(true));

    expect(requests).toEqual(['7d']);
  });

  it('keeps a row as it was until the instance is given again', async () => {
    answerSummary();
    const { result } = render({ billing: billing() });
    await waitFor(() => expect(result.current.reads.standing).toBe(true));
    const instance = { endLicenseDate: null, slug: 'acme-prod' };

    expect(result.current.rowOf(instance)).toBe(result.current.rowOf(instance));
    expect(result.current.rowOf({ ...instance })).not.toBe(
      result.current.rowOf(instance),
    );
  });

  it('has the columns of the standing, with their cells waiting, while the summary is being read', async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      handleGetDashboardSummary(async () => {
        await gate;

        return HttpResponse.json(SUMMARY);
      }),
    );

    const { result } = render({ billing: billing() });
    await waitFor(() => expect(result.current.standing.columns).toBe(true));

    expect(result.current.standing.isPending).toBe(true);
    // Nothing is counted from a read that is not in.
    expect(result.current.reads.standing).toBe(false);
    expect(result.current.keys).not.toContain('atLimit');
    release();
    await waitFor(() => expect(result.current.standing.isPending).toBe(false));
    expect(result.current.keys).toContain('atLimit');
  });

  it('drops the standing, its counts and its window, with no error, when the summary is refused', async () => {
    // The default answer of the tests: the session holds the scopes and the API refuses.
    const { result } = render({ billing: billing() });

    await waitFor(() => expect(result.current.standing.isPending).toBe(false));

    expect(result.current.standing).toEqual({
      // The session may read it, the read was refused: the period can still be chosen.
      canChoosePeriod: true,
      columns: false,
      isPending: false,
      isRefreshing: false,
      window: null,
    });
    expect(result.current.keys).toEqual(['expired', 'soon', 'trial', 'pastDue']);
    // The rest keeps working.
    expect(
      result.current.rowOf({ endLicenseDate: null, slug: 'acme-prod' })
        .nextDue,
    ).not.toBeNull();
  });

  it('asks for nothing, and has no column of the standing, for a session without a scope the summary needs', async () => {
    getAuthToken.mockResolvedValue(sessionToken(['read:instances']));
    const requests = answerSummary();

    const { result } = render({ billing: billing() });
    await waitFor(() => expect(result.current.standing.isPending).toBe(false));
    await settle();

    expect(result.current.standing.columns).toBe(false);
    expect(requests).toEqual([]);
  });

  it('does not draw the columns of the standing while the token is being read', async () => {
    getAuthToken.mockReturnValue(new Promise(() => {}));
    answerSummary();

    const { result } = render({ billing: billing() });
    await settle();

    expect(result.current.standing.columns).toBe(false);
  });

  it('drops the dates of the subscription and their counts where there is no Billing column', async () => {
    answerSummary();

    const { result } = render({ billing: NO_BILLING });
    await waitFor(() => expect(result.current.reads.standing).toBe(true));

    expect(result.current.billing.columns).toBe(false);
    expect(result.current.reads.billing).toBe(false);
    expect(result.current.keys).toEqual([
      'expired',
      'soon',
      'atLimit',
      'watch',
      'silent',
    ]);
    // The term is the instance's own.
    expect(
      result.current.rowOf({
        endLicenseDate: '2026-10-01T00:00:00.000Z',
        slug: 'acme-prod',
      }).term.kind,
    ).toBe('expired');
  });

  it('has the billing columns while the subscriptions are being read, and counts them once they have been', async () => {
    answerSummary();

    const { result } = render({
      billing: billing({ isPending: true, summaryOf: () => null }),
    });
    await waitFor(() => expect(result.current.reads.standing).toBe(true));

    expect(result.current.billing).toEqual({ columns: true, isPending: true });
    expect(result.current.reads.billing).toBe(false);
    expect(result.current.keys).not.toContain('trial');
  });
});

describe('useInstanceSignals when the period changes', () => {
  function holdSummaries(held: Set<string>, refused: Set<string> = new Set()) {
    const gates = new Map<string, () => void>();
    server.use(
      handleGetDashboardSummary(async ({ request }) => {
        const range = new URL(request.url).searchParams.get('range') ?? '';
        if (refused.has(range)) {
          return HttpResponse.json(
            { code: 'UNAVAILABLE', detail: 'down', status: 503, title: 'down' },
            {
              headers: { 'Content-Type': 'application/problem+json' },
              status: 503,
            },
          );
        }
        if (held.has(range)) {
          await new Promise<void>((resolve) => gates.set(range, resolve));
        }

        return HttpResponse.json(
          buildDashboardSummary({
            now: NOW,
            range: range as '7d' | '30d' | '90d',
          }),
        );
      }),
    );

    // Lets a read through once it has reached the API.
    return (range: string) =>
      waitFor(() => expect(gates.has(range)).toBe(true)).then(() =>
        gates.get(range)?.(),
      );
  }

  it('keeps the readings, the window, the counts and the control while another period is read, and marks it pending', async () => {
    const release = holdSummaries(new Set(['90d']));
    const { rerender, result } = render({ billing: billing(), range: '30d' });
    await waitFor(() => expect(result.current.reads.standing).toBe(true));
    const keys = result.current.keys;
    const instance = { endLicenseDate: null, slug: KNOWN.instanceSlug };
    expect(result.current.rowOf(instance).standing?.standing).toBe(KNOWN.standing);

    rerender({ billing: billing(), range: '90d' });

    expect(result.current.standing.isRefreshing).toBe(true);
    expect(result.current.standing.isPending).toBe(false);
    expect(result.current.standing.canChoosePeriod).toBe(true);
    // What was drawn from the previous period stays where it is.
    expect(result.current.standing.window?.range).toBe('30d');
    expect(result.current.standing.columns).toBe(true);
    expect(result.current.reads.standing).toBe(true);
    expect(result.current.keys).toEqual(keys);
    expect(result.current.rowOf(instance).standing?.standing).toBe(KNOWN.standing);

    await release('90d');
    await waitFor(() => expect(result.current.standing.isRefreshing).toBe(false));
    expect(result.current.standing.window?.range).toBe('90d');
  });

  it('keeps the period to choose when the read of the next one is refused, and reads another after it', async () => {
    holdSummaries(new Set(), new Set(['7d']));
    const { rerender, result } = render({ billing: billing(), range: '30d' });
    await waitFor(() => expect(result.current.reads.standing).toBe(true));

    rerender({ billing: billing(), range: '7d' });
    await waitFor(() => expect(result.current.reads.standing).toBe(false));

    // The standing is gone, the control is not: the page can still ask for another period.
    expect(result.current.standing.window).toBeNull();
    expect(result.current.standing.isPending).toBe(false);
    expect(result.current.standing.canChoosePeriod).toBe(true);

    rerender({ billing: billing(), range: '90d' });
    await waitFor(() =>
      expect(result.current.standing.window?.range).toBe('90d'),
    );
    expect(result.current.reads.standing).toBe(true);
    expect(result.current.standing.isRefreshing).toBe(false);
  });
});

