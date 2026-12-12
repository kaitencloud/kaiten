import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { HttpResponse } from 'msw/http';
import { server } from '@/__tests__/msw-server';
import { handleListVouchers } from '@/api-client/msw.gen';
import { useVouchers } from '../hooks/use-vouchers';
import { useFixedDate } from '@/test-fixtures/fixed-date';

const access = vi.hoisted(() => ({ billing: true, scope: true }));
vi.mock('../queries/billing-capabilities', () => ({ useBillingCapabilities: () => ({ isEnabled: access.billing, isPending: false }) }));
vi.mock('../hooks/use-can-perform', () => ({ useCanPerform: (action: string) => action === 'vouchers.list' && access.scope }));
useFixedDate('2026-12-11T10:00:00Z');
function render(enabled = true) {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook(({ enabled }: { enabled: boolean }) => useVouchers({ enabled }), { initialProps: { enabled }, wrapper });
}
beforeEach(() => { access.billing = true; access.scope = true; });
describe('optional vouchers', () => {
  it.each(['billing', 'scope'] as const)('sends nothing without %s', async (missing) => {
    access[missing] = false;
    const calls = vi.fn(() => HttpResponse.json({ items: [], hasMore: false }));
    server.use(handleListVouchers(calls));
    const { result } = render();
    await waitFor(() => expect(result.current.status).toBe('unavailable'));
    expect(calls).not.toHaveBeenCalled();
  });
  it('sends nothing while disabled and loads when enabled', async () => {
    const calls = vi.fn(() => HttpResponse.json({ items: [], hasMore: false }));
    server.use(handleListVouchers(calls));
    const { result, rerender } = render(false);
    expect(result.current.status).toBe('unavailable');
    expect(calls).not.toHaveBeenCalled();
    rerender({ enabled: true });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(calls).toHaveBeenCalledTimes(1);
    rerender({ enabled: false });
    expect(result.current.status).toBe('unavailable');
  });
  it.each([403, 503])('drops a failed %s read without retry', async (status) => {
    const calls = vi.fn(() => HttpResponse.json({ status, title: 'Refused' }, { status }));
    server.use(handleListVouchers(calls));
    const { result } = render();
    await waitFor(() => expect(result.current.status).toBe('unavailable'));
    expect(calls).toHaveBeenCalledTimes(1);
  });
  it('reads an empty catalogue as ready, not unavailable', async () => {
    server.use(handleListVouchers(() => HttpResponse.json({ items: [], hasMore: false })));
    const { result } = render();
    await waitFor(() => expect(result.current).toEqual({ status: 'ready', vouchers: [] }));
  });
});
