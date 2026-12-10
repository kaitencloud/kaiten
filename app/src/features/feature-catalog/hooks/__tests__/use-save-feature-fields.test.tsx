import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { Feature, FeatureWritable } from '@/api-client';
import { handleGetFeature, handleUpdateFeature } from '@/api-client/msw.gen';
import { refusal } from '@/test-fixtures/billing-test-support';
import { buildFeature } from '../../../../../e2e/app/_support/fixtures';
import { useSaveFeatureFields } from '../use-save-feature-fields';

const { invalidateFeatureQueriesMock } = vi.hoisted(() => ({
  invalidateFeatureQueriesMock: vi.fn(),
}));

vi.mock('../../queries/feature-query-invalidation', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('../../queries/feature-query-invalidation')
  >()),
  invalidateFeatureQueries: invalidateFeatureQueriesMock,
}));

// A Feature at Beta, with a description, tags and a target: what the page shows.
const SHOWN = buildFeature({
  description: 'Dim the console.',
  name: 'Dark mode',
  slug: 'dark-mode',
  stage: 'BETA',
  tags: ['appearance', 'ui'],
  target: { period: '2027-Q1', stage: 'GA' },
});

let queryClient: QueryClient;
let updates: FeatureWritable[];

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

/** Serves the Feature as the API holds it now, and records what it is asked to replace it with. */
function serve(stored: Feature) {
  server.use(
    handleGetFeature(() => HttpResponse.json(stored)),
    handleUpdateFeature(async ({ request }) => {
      const body = (await request.json()) as FeatureWritable;
      updates.push(body);

      return HttpResponse.json({ ...stored, ...body });
    }),
  );
}

const renderSave = () =>
  renderHook(() => useSaveFeatureFields(SHOWN), { wrapper }).result;

/** The body as it went over the wire: a member left `undefined` is not in it. */
const sent = () => JSON.parse(JSON.stringify(updates));

describe('saving a field of a Feature edited in place', () => {
  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
    });
    updates = [];
    invalidateFeatureQueriesMock.mockReset();
    invalidateFeatureQueriesMock.mockResolvedValue(undefined);
  });

  it('sends the Feature as it stands with the one field changed, never a stage, then refreshes what shows it', async () => {
    serve(SHOWN);
    const save = renderSave();

    await act(() => save.current({ name: 'Night mode' }));

    expect(sent()).toEqual([
      {
        description: 'Dim the console.',
        name: 'Night mode',
        slug: 'dark-mode',
        tags: ['appearance', 'ui'],
        target: { period: '2027-Q1', stage: 'GA' },
      },
    ]);
    expect('stage' in (updates[0] as object)).toBe(false);
    expect(invalidateFeatureQueriesMock).toHaveBeenCalledWith(
      queryClient,
      'dark-mode',
    );
  });

  it('keeps what changed on the server since the page read the Feature: a tag another tab added stays', async () => {
    serve({
      ...SHOWN,
      name: 'Dark mode (renamed)',
      tags: ['appearance', 'theme', 'ui'],
    });
    const save = renderSave();

    await act(() => save.current({ description: 'Dim the whole console.' }));

    expect(sent()).toEqual([
      {
        description: 'Dim the whole console.',
        name: 'Dark mode (renamed)',
        slug: 'dark-mode',
        tags: ['appearance', 'theme', 'ui'],
        target: { period: '2027-Q1', stage: 'GA' },
      },
    ]);
  });

  it('removes a description that was cleared: the body has none, not an empty one', async () => {
    serve(SHOWN);
    const save = renderSave();

    await act(() => save.current({ description: undefined }));

    expect(sent()).toEqual([
      {
        name: 'Dark mode',
        slug: 'dark-mode',
        tags: ['appearance', 'ui'],
        target: { period: '2027-Q1', stage: 'GA' },
      },
    ]);
  });

  it('removes a target that was taken away', async () => {
    serve(SHOWN);
    const save = renderSave();

    await act(() => save.current({ target: undefined }));

    expect(sent()).toEqual([
      {
        description: 'Dim the console.',
        name: 'Dark mode',
        slug: 'dark-mode',
        tags: ['appearance', 'ui'],
      },
    ]);
  });

  it('writes nothing for a Feature deleted since the page read it, and rejects with the refusal', async () => {
    serve(SHOWN);
    server.use(
      handleGetFeature(() =>
        refusal(404, {
          code: 'GetFeature.NotFound',
          detail: 'Feature "dark-mode" not found',
        }),
      ),
    );
    const save = renderSave();

    await expect(
      act(() => save.current({ name: 'Night mode' })),
    ).rejects.toBeDefined();
    expect(updates).toEqual([]);
    expect(invalidateFeatureQueriesMock).not.toHaveBeenCalled();
  });
});
