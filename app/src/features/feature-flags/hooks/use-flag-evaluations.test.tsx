import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { HttpResponse } from 'msw/http';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { handleGetDashboardSummary } from '@/api-client/msw.gen';
import { dashboardSummaryQueryOptions, type DashboardSummaryRange } from '@/domains/instance-standing';
import { sessionToken } from '@/test-fixtures/billing-test-support';
import { useFixedDate } from '@/test-fixtures/fixed-date';
import { buildDashboardSummary } from '../../../../e2e/app/_support/model/dashboard-summary';
import { useFlagEvaluations } from './use-flag-evaluations';

const getAuthToken = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth-token', () => ({ getAuthToken }));
const NOW = new Date('2026-12-11T10:00:00Z');
useFixedDate(NOW);
const scopes = ['read:customers', 'read:instances', 'read:licenses'];
const summary = (range: DashboardSummaryRange = '30d') => buildDashboardSummary({ now: NOW, range });
const refusal = (status: number) => HttpResponse.json({ status, code: status === 403 ? 'Auth.MissingScope' : 'UNAVAILABLE', title: 'Refused', detail: 'Refused' }, { status });
function render(client = new QueryClient(), enabled = true) {
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const initialProps: { range: DashboardSummaryRange; enabled?: boolean } = { range: '30d', enabled };
  return { client, ...renderHook(({ range, enabled }: typeof initialProps) => useFlagEvaluations(range, { enabled }), { initialProps, wrapper }) };
}
beforeEach(() => { getAuthToken.mockReset(); getAuthToken.mockResolvedValue(sessionToken(scopes)); });

describe('optional flag evaluations', () => {
  it.each(scopes)('sends nothing without %s, even with cached figures', async (missing) => {
    getAuthToken.mockResolvedValue(sessionToken(scopes.filter((scope) => scope !== missing)));
    const calls = vi.fn(() => HttpResponse.json(summary()));
    server.use(handleGetDashboardSummary(calls));
    const client = new QueryClient();
    client.setQueryData(dashboardSummaryQueryOptions('30d').queryKey, summary());
    const { result } = render(client);
    await waitFor(() => expect(result.current.status).toBe('unavailable'));
    expect(calls).not.toHaveBeenCalled();
  });
  it('sends nothing while disabled and loads when enabled', async () => {
    const calls = vi.fn(() => HttpResponse.json(summary()));
    server.use(handleGetDashboardSummary(calls));
    const { result, rerender } = render(new QueryClient(), false);
    expect(result.current.status).toBe('unavailable');
    expect(calls).not.toHaveBeenCalled();
    rerender({ range: '30d', enabled: true });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(calls).toHaveBeenCalledTimes(1);
    rerender({ range: '30d', enabled: false });
    expect(result.current.status).toBe('unavailable');
  });
  it('is pending while the token is pending', () => {
    getAuthToken.mockReturnValue(new Promise(() => {}));
    expect(render().result.current.status).toBe('pending');
  });
  it.each([403, 503])('silently drops a %s without retry', async (status) => {
    const calls = vi.fn(() => refusal(status));
    server.use(handleGetDashboardSummary(calls));
    const { result } = render();
    await waitFor(() => expect(result.current.status).toBe('unavailable'));
    expect(calls).toHaveBeenCalledTimes(1);
  });
  it('has no reading when the feature flags block is absent', async () => {
    server.use(handleGetDashboardSummary(() => HttpResponse.json({ ...summary(), featureFlags: undefined })));
    const { result } = render();
    await waitFor(() => expect(result.current.status).toBe('unavailable'));
  });
  it('shares the generated cache and distinguishes zero from an absent flag', async () => {
    const data = summary();
    data.featureFlags = { total: 2, enabled: 2, evaluations: 10, notEvaluated: 1, perFlag: [
      { slug: 'busy', name: 'Busy', enabled: true, evaluations: 10 }, { slug: 'quiet', name: 'Quiet', enabled: true, evaluations: 0 },
    ] };
    const client = new QueryClient();
    client.setQueryData(dashboardSummaryQueryOptions('30d').queryKey, data);
    const { result } = render(client);
    await waitFor(() => expect(result.current.status).toBe('ready'));
    if (result.current.status !== 'ready') throw new Error('not ready');
    expect(result.current.evaluationOf('busy')?.ratio).toBe(1);
    expect(result.current.evaluationOf('quiet')).toMatchObject({ count: 0, ratio: 0, since: data.range.auditTrailFrom });
    expect(result.current.evaluationOf('absent')).toBeUndefined();
  });
  it('keeps successful figures after a failed refresh of the same period', async () => {
    let calls = 0;
    server.use(handleGetDashboardSummary(() => calls++ ? refusal(503) : HttpResponse.json(summary())));
    const { client, result } = render();
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await client.refetchQueries({ queryKey: dashboardSummaryQueryOptions('30d').queryKey });
    expect(result.current.status).toBe('ready');
    expect(calls).toBe(2);
  });
  it('keeps the previous period during loading, then drops a refused new period', async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    server.use(handleGetDashboardSummary(async ({ request }) => {
      if (new URL(request.url).searchParams.get('range') === '90d') { await gate; return refusal(403); }
      return HttpResponse.json(summary());
    }));
    const { result, rerender } = render();
    await waitFor(() => expect(result.current.status).toBe('ready'));
    rerender({ range: '90d' });
    expect(result.current).toMatchObject({ status: 'ready', isRefreshing: true, window: { range: '30d' } });
    release();
    await waitFor(() => expect(result.current.status).toBe('unavailable'));
  });
});
