import { QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vite-plus/test';
import {
  createTestClient,
  sessionToken,
} from '@/test-fixtures/billing-test-support';
import { useFeatureWriteAccess } from '../use-feature-write-access';

const getAuthToken = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth-token', () => ({ getAuthToken }));

/** What the gate says for a session whose token is `token`, once the token has been read. */
async function accessOf(token: string | undefined) {
  getAuthToken.mockResolvedValue(token);
  const client = createTestClient();
  const view = renderHook(() => useFeatureWriteAccess(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  const first = view.result.current;
  await waitFor(() => expect(view.result.current.isPending).toBe(false));

  return { first, settled: view.result.current };
}

describe('the gate that says whether a Feature may be written', () => {
  it('says nothing is allowed yet while the token is being read, so that no control is drawn then', async () => {
    const { first } = await accessOf(sessionToken(['write:features']));

    expect(first).toEqual({ allowed: false, isPending: true });
  });

  it.each([
    ['write:features', ['write:features']],
    ['write:features among others', ['read:customers', 'write:features']],
    ['write:*', ['write:*']],
  ])('allows a session that holds %s', async (_name, scopes) => {
    const { settled } = await accessOf(sessionToken(scopes));

    expect(settled).toEqual({ allowed: true, isPending: false });
  });

  it.each([
    ['read:features alone', ['read:features']],
    ['read:*', ['read:*']],
    ['the write scope of another area', ['read:features', 'write:customers']],
    ['the scope of the feature flags, which is not the Features’', ['write:feature_flags']],
  ])('does not allow a session that holds %s', async (_name, scopes) => {
    const { settled } = await accessOf(sessionToken(scopes));

    expect(settled).toEqual({ allowed: false, isPending: false });
  });

  it('allows a session whose token says nothing of scopes: the API has the last word', async () => {
    const { settled } = await accessOf(sessionToken([]));

    expect(settled).toEqual({ allowed: true, isPending: false });
  });

  it('allows a session with no token to read, which is the application suite and the local console', async () => {
    const { settled } = await accessOf(undefined);

    expect(settled).toEqual({ allowed: true, isPending: false });
  });
});
