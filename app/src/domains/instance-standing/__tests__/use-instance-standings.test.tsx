import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { HttpResponse } from 'msw/http';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { DashboardSummary } from '@/api-client';
import { getDashboardSummaryQueryKey } from '@/api-client/@tanstack/react-query.gen';
import { handleGetDashboardSummary } from '@/api-client/msw.gen';
import { sessionToken } from '@/test-fixtures/billing-test-support';
import { buildDashboardSummary } from '../../../../e2e/app/_support/model/dashboard-summary';
import {
  dashboardSummaryQueryOptions,
  useDashboardSummaryAccess,
  useInstanceStandings,
} from '..';

const getAuthToken = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth-token', () => ({ getAuthToken }));

const NOW = new Date('2026-12-11T10:00:00Z');
const SUMMARY_SCOPES = ['read:customers', 'read:instances', 'read:licenses'];

const summary = (range: '7d' | '30d' | '90d' = '30d') =>
  buildDashboardSummary({ now: NOW, range });

/** Counts the requests of the summary, and answers each with `respond`. */
function answerSummary(
  respond: (range: string | null) => Response | DashboardSummary,
) {
  const requests: Array<string | null> = [];
  server.use(
    handleGetDashboardSummary(({ request }) => {
      const range = new URL(request.url).searchParams.get('range');
      requests.push(range);
      const answer = respond(range);
      return answer instanceof Response ? answer : HttpResponse.json(answer);
    }),
  );

  return requests;
}

const problem = (status: number, code = 'Auth.MissingScope') =>
  HttpResponse.json(
    { code, detail: 'refused', status, title: 'refused' },
    { headers: { 'Content-Type': 'application/problem+json' }, status },
  );

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

function render<T>(hook: () => T, client = new QueryClient()) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );

  return { client, ...renderHook(hook, { wrapper }) };
}

beforeEach(() => {
  getAuthToken.mockReset();
  getAuthToken.mockResolvedValue(sessionToken(SUMMARY_SCOPES));
});

describe('useDashboardSummaryAccess', () => {
  it('is not an answer while the token is being read', () => {
    getAuthToken.mockReturnValue(new Promise(() => {}));

    const { result } = render(() => useDashboardSummaryAccess());

    expect(result.current).toEqual({ allowed: false, isPending: true });
  });

  it('allows a session that holds the three scopes the summary needs', async () => {
    const { result } = render(() => useDashboardSummaryAccess());

    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(result.current.allowed).toBe(true);
  });

  it.each(SUMMARY_SCOPES)('refuses a session without %s', async (missing) => {
    getAuthToken.mockResolvedValue(
      sessionToken(SUMMARY_SCOPES.filter((scope) => scope !== missing)),
    );

    const { result } = render(() => useDashboardSummaryAccess());

    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(result.current.allowed).toBe(false);
  });

  it('allows the scopes a wildcard covers', async () => {
    getAuthToken.mockResolvedValue(sessionToken(['read:*']));

    const { result } = render(() => useDashboardSummaryAccess());

    await waitFor(() => expect(result.current.allowed).toBe(true));
  });

  it('gives a token that says nothing of its scopes the benefit of the doubt', async () => {
    getAuthToken.mockResolvedValue(undefined);

    const { result } = render(() => useDashboardSummaryAccess());

    await waitFor(() => expect(result.current.allowed).toBe(true));
  });
});

describe('useInstanceStandings', () => {
  it('reads the summary of the period and gives the standing of each instance with its window', async () => {
    const requests = answerSummary(() => summary());

    const { result } = render(() => useInstanceStandings());

    await waitFor(() => expect(result.current.status).toBe('ready'));
    if (result.current.status !== 'ready') {
      throw new Error('not ready');
    }
    const expected = summary().usageReports.byInstance;
    expect(result.current.readings).toHaveLength(expected.length);
    expect(result.current.readingOf(expected[0].instanceSlug)?.standing).toBe(
      expected[0].standing,
    );
    expect(result.current.window.range).toBe('30d');
    expect(requests).toEqual(['30d']);
  });

  it('asks for the period it is given', async () => {
    const requests = answerSummary((range) =>
      summary(range as '7d' | '30d' | '90d'),
    );

    const { result } = render(() => useInstanceStandings('7d'));

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(requests).toEqual(['7d']);
  });

  it('is pending while the token is being read, and sends nothing', async () => {
    getAuthToken.mockReturnValue(new Promise(() => {}));
    const requests = answerSummary(() => summary());

    const { result } = render(() => useInstanceStandings());
    await settle();

    expect(result.current).toEqual({ status: 'pending' });
    expect(requests).toHaveLength(0);
  });

  it('is pending while the summary is being read', async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      handleGetDashboardSummary(async () => {
        await gate;
        return HttpResponse.json(summary());
      }),
    );

    const { result } = render(() => useInstanceStandings());
    await settle();

    expect(result.current).toEqual({ status: 'pending' });
    release();
    await waitFor(() => expect(result.current.status).toBe('ready'));
  });

  it.each([
    ['read:instances alone', ['read:instances']],
    ['read:customers and read:instances', ['read:customers', 'read:instances']],
  ])(
    'is unavailable, and sends nothing, to a session with %s',
    async (_name, scopes) => {
      getAuthToken.mockResolvedValue(sessionToken(scopes));
      const requests = answerSummary(() => summary());

      const { result } = render(() => useInstanceStandings());

      await waitFor(() =>
        expect(result.current).toEqual({ status: 'unavailable' }),
      );
      await settle();
      expect(requests).toHaveLength(0);
    },
  );

  it('is unavailable when the API refuses the read, and does not ask again', async () => {
    const requests = answerSummary(() => problem(403));

    const { result } = render(() => useInstanceStandings());

    await waitFor(() =>
      expect(result.current).toEqual({ status: 'unavailable' }),
    );
    await settle();
    expect(requests).toHaveLength(1);
  });

  it('is unavailable when the read fails, and does not retry it', async () => {
    const requests = answerSummary(() => problem(503, 'UNAVAILABLE'));

    const { result } = render(() => useInstanceStandings());

    await waitFor(() =>
      expect(result.current).toEqual({ status: 'unavailable' }),
    );
    await settle();
    expect(requests).toHaveLength(1);
  });

  it('is unavailable when the answer is not a summary', async () => {
    server.use(handleGetDashboardSummary(() => HttpResponse.text('<html>')));

    const { result } = render(() => useInstanceStandings());

    await waitFor(() =>
      expect(result.current).toEqual({ status: 'unavailable' }),
    );
  });

  it('does not show a summary that is already cached to a session that may not read it', async () => {
    getAuthToken.mockResolvedValue(sessionToken(['read:instances']));
    const client = new QueryClient();
    client.setQueryData(
      dashboardSummaryQueryOptions('30d').queryKey,
      summary(),
    );

    const { result } = render(() => useInstanceStandings(), client);

    await waitFor(() =>
      expect(result.current).toEqual({ status: 'unavailable' }),
    );
  });

  it('shares the cache entry of the dashboard for the same period', async () => {
    const requests = answerSummary(() => summary());
    const client = new QueryClient();
    await client.fetchQuery(dashboardSummaryQueryOptions('30d'));
    expect(requests).toHaveLength(1);

    const { result } = render(() => useInstanceStandings('30d'), client);

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(requests).toHaveLength(1);
    expect(dashboardSummaryQueryOptions('30d').queryKey).toEqual(
      getDashboardSummaryQueryKey({ query: { range: '30d' } }),
    );
  });

  it('keeps one entry per period', () => {
    expect(dashboardSummaryQueryOptions('7d').queryKey).not.toEqual(
      dashboardSummaryQueryOptions('90d').queryKey,
    );
  });

  it('keeps the last readings when a later read fails', async () => {
    let calls = 0;
    answerSummary(() => (calls++ === 0 ? summary() : problem(503, 'UNAVAILABLE')));
    const { client, result } = render(() => useInstanceStandings());
    await waitFor(() => expect(result.current.status).toBe('ready'));

    await client
      .refetchQueries({ queryKey: dashboardSummaryQueryOptions('30d').queryKey })
      .catch(() => {});

    expect(calls).toBe(2);
    expect(result.current.status).toBe('ready');
  });
});

describe('useInstanceStandings when the period changes', () => {
  /** A summary read held back until `release`, per period. */
  function holdSummaries(held: Set<string>) {
    const gates = new Map<string, () => void>();
    server.use(
      handleGetDashboardSummary(async ({ request }) => {
        const range = new URL(request.url).searchParams.get('range') ?? '';
        if (held.has(range)) {
          await new Promise<void>((resolve) => gates.set(range, resolve));
        }

        return HttpResponse.json(summary(range as '7d' | '30d' | '90d'));
      }),
    );

    // Lets a read through once it has reached the API.
    return (range: string) =>
      waitFor(() => expect(gates.has(range)).toBe(true)).then(() =>
        gates.get(range)?.(),
      );
  }

  function renderRanges(client = new QueryClient()) {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );

    return renderHook(
      ({ range }: { range: '7d' | '30d' | '90d' }) =>
        useInstanceStandings(range),
      { initialProps: { range: '30d' as '7d' | '30d' | '90d' }, wrapper },
    );
  }

  it('keeps the readings of the previous period in place while the next one is read, and says so', async () => {
    const release = holdSummaries(new Set(['90d']));
    const { rerender, result } = renderRanges();
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const before = result.current;

    rerender({ range: '90d' });

    // Not pending: nothing the page drew from the readings goes away.
    expect(result.current.status).toBe('ready');
    if (result.current.status !== 'ready' || before.status !== 'ready') {
      throw new Error('not ready');
    }
    expect(result.current.isRefreshing).toBe(true);
    expect(result.current.window.range).toBe('30d');
    expect(result.current.readings).toHaveLength(before.readings.length);

    await release('90d');
    await waitFor(() => {
      if (result.current.status !== 'ready') {
        throw new Error('not ready');
      }
      expect(result.current.isRefreshing).toBe(false);
    });
    if (result.current.status === 'ready') {
      expect(result.current.window.range).toBe('90d');
    }
  });

  it('is unavailable when the next period is refused after another was read, and a third can still be read', async () => {
    answerSummary((range) =>
      range === '7d' ? problem(503, 'UNAVAILABLE') : summary(range as '30d' | '90d'),
    );
    const { rerender, result } = renderRanges();
    await waitFor(() => expect(result.current.status).toBe('ready'));

    rerender({ range: '7d' });
    await waitFor(() =>
      expect(result.current).toEqual({ status: 'unavailable' }),
    );

    rerender({ range: '90d' });
    await waitFor(() => {
      if (result.current.status !== 'ready') {
        throw new Error('not ready');
      }
      expect(result.current.window.range).toBe('90d');
    });
  });
});

