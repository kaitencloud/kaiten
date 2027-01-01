import { QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { handleListFeatureLinkedFlags } from '@/api-client/msw.gen';
import { createTestClient, refusal } from '@/test-fixtures/billing-test-support';
import { buildFeatureFlagLink } from '../../../../../e2e/app/_support/fixtures';
import { useFlagLinkOfFeature } from '../use-flag-link-of-feature';

const OTHER = buildFeatureFlagLink({
  flag: { id: 'flag-other', slug: 'other' },
  role: 'GATING',
});
const ENDED = buildFeatureFlagLink({
  ended: { as: 'UNLINKED', at: '2026-02-20T12:00:00.000Z' },
  flag: { id: 'flag-mine', slug: 'mine' },
  id: 'ended',
  role: 'ROLLOUT',
});
// The flag was renamed since the page read it: the link is found by the id all the same.
const LIVE = buildFeatureFlagLink({
  flag: { id: 'flag-mine', slug: 'renamed' },
  id: 'live',
  role: 'KILL_SWITCH',
});

function linkHook() {
  const client = createTestClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );

  return renderHook(
    () => useFlagLinkOfFeature('new-checkout', { id: 'flag-mine' }),
    { wrapper },
  ).result;
}

describe('the link of a Feature to one flag', () => {
  it('is the live link of the flag with that id, among the links of the Feature', async () => {
    const asked: string[] = [];
    server.use(
      handleListFeatureLinkedFlags(({ params, request }) => {
        asked.push(
          `${String(params.featureSlug)}${new URL(request.url).search}`,
        );

        return HttpResponse.json([OTHER, ENDED, LIVE]);
      }),
    );
    const result = linkHook();

    expect(result.current.state).toBe('loading');
    await waitFor(() => expect(result.current.state).toBe('ready'));

    expect(result.current.link).toEqual(LIVE);
    expect(asked).toEqual(['new-checkout?includeEnded=false']);
  });

  it('is none when the Feature has no live link to the flag', async () => {
    server.use(
      handleListFeatureLinkedFlags(() => HttpResponse.json([OTHER, ENDED])),
    );
    const result = linkHook();

    await waitFor(() => expect(result.current.state).toBe('ready'));
    expect(result.current.link).toBeUndefined();
  });

  it('keeps the failure, and reads again when asked', async () => {
    server.use(
      handleListFeatureLinkedFlags(() => refusal(503, { detail: 'Down.' })),
    );
    const result = linkHook();
    await waitFor(() => expect(result.current.state).toBe('failed'));
    expect(result.current.error).toBeTruthy();

    server.use(handleListFeatureLinkedFlags(() => HttpResponse.json([LIVE])));
    result.current.retry();

    await waitFor(() => expect(result.current.state).toBe('ready'));
    expect(result.current.link).toEqual(LIVE);
  });
});
