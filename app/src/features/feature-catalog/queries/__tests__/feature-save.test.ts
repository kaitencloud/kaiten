import { HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { Feature, FeatureWritable } from '@/api-client';
import { handleGetFeature, handleUpdateFeature } from '@/api-client/msw.gen';
import { refusal } from '@/test-fixtures/billing-test-support';
import { buildFeature } from '../../../../../e2e/app/_support/fixtures';
import {
  featureFormValuesToUpdateBody,
  featureToFormValues,
} from '../../schemas';
import { saveFeatureOnFresh } from '../feature-save';

const NOW = new Date('2026-08-15T10:00:00.000Z');

const stored = buildFeature({
  description: 'Dim the console.',
  name: 'Dark mode',
  slug: 'dark-mode',
  stage: 'BETA',
  tags: ['appearance', 'ui'],
  target: { period: '2027-Q1', stage: 'GA' },
});

/** The edit of a form that opened on `stored` and changed `change`, as the hook of the form says it. */
const edit = (change: Partial<ReturnType<typeof featureToFormValues>>) => ({
  edited: featureFormValuesToUpdateBody({
    ...featureToFormValues(stored, NOW),
    ...change,
  }),
  featureSlug: 'dark-mode',
  opened: featureFormValuesToUpdateBody(featureToFormValues(stored, NOW)),
});

/** Serves the Feature as the API holds it now and records what it is asked to replace it with. */
function serve(now: Feature) {
  const reads: Array<string | null> = [];
  const writes: FeatureWritable[] = [];
  server.use(
    handleGetFeature(() => {
      reads.push('read');
      return HttpResponse.json(now);
    }),
    handleUpdateFeature(async ({ request }) => {
      writes.push((await request.json()) as FeatureWritable);
      return HttpResponse.json(now);
    }),
  );

  return { reads, writes };
}

describe('saving a Feature', () => {
  it('reads the Feature again from the API, not from a cache, before it writes', async () => {
    const { reads, writes } = serve(stored);
    const fetched = vi.spyOn(globalThis, 'fetch');

    await saveFeatureOnFresh(edit({ name: 'Night mode' }));

    const sent = fetched.mock.calls
      .map(([input]) => input)
      .filter((input): input is Request => input instanceof Request);
    fetched.mockRestore();
    expect(sent.map((request) => [request.method, request.cache])).toEqual([
      ['GET', 'no-store'],
      ['PUT', 'default'],
    ]);
    expect(reads).toEqual(['read']);
    expect(writes).toHaveLength(1);
  });

  it('puts the change on top of the Feature as it is now, and sends the rest of it as it is', async () => {
    const { writes } = serve(stored);

    await saveFeatureOnFresh(edit({ name: 'Night mode' }));

    expect(writes).toEqual([
      {
        description: 'Dim the console.',
        name: 'Night mode',
        slug: 'dark-mode',
        tags: ['appearance', 'ui'],
        target: { period: '2027-Q1', stage: 'GA' },
      },
    ]);
  });

  it('never sends a stage, though the Feature is at one and the form holds it', async () => {
    const { writes } = serve(stored);

    await saveFeatureOnFresh(edit({ stage: 'ARCHIVED', name: 'Night mode' }));

    expect(writes).toHaveLength(1);
    expect('stage' in (writes[0] as object)).toBe(false);
  });

  it('never sends a stage when another tab moved the Feature to another one since the form opened', async () => {
    const { writes } = serve({ ...stored, stage: 'GA' });

    await saveFeatureOnFresh(edit({ name: 'Night mode' }));

    expect(writes).toHaveLength(1);
    expect('stage' in (writes[0] as object)).toBe(false);
    expect(writes[0]?.name).toBe('Night mode');
  });

  it('keeps what another tab changed in what the form did not change', async () => {
    const { writes } = serve({
      ...stored,
      name: 'Dark mode (renamed)',
      tags: ['appearance', 'theme', 'ui'],
      target: { period: '2027-Q3', stage: 'GA' },
    });

    await saveFeatureOnFresh(edit({ description: 'Dim the whole console.' }));

    expect(writes).toEqual([
      {
        description: 'Dim the whole console.',
        name: 'Dark mode (renamed)',
        slug: 'dark-mode',
        tags: ['appearance', 'theme', 'ui'],
        target: { period: '2027-Q3', stage: 'GA' },
      },
    ]);
  });

  it('lets the form win on a member that both changed', async () => {
    const { writes } = serve({ ...stored, name: 'Dark mode (renamed elsewhere)' });

    await saveFeatureOnFresh(edit({ name: 'Dark mode (renamed here)' }));

    expect(writes[0]?.name).toBe('Dark mode (renamed here)');
  });

  it('removes the target that was cleared, and sends the description that was emptied as absent', async () => {
    const { writes } = serve(stored);

    await saveFeatureOnFresh(edit({ description: '', targetStage: 'NONE' }));

    const sent = JSON.parse(JSON.stringify(writes[0]));
    expect(sent).toEqual({
      name: 'Dark mode',
      slug: 'dark-mode',
      tags: ['appearance', 'ui'],
    });
    expect('target' in sent).toBe(false);
    expect('description' in sent).toBe(false);
  });

  it('sends the tags the form holds when it changed them', async () => {
    const { writes } = serve(stored);

    await saveFeatureOnFresh(edit({ tags: ['appearance', 'ui', 'beta'] }));

    expect(writes[0]?.tags).toEqual(['appearance', 'beta', 'ui']);
  });

  it('writes nothing for a Feature deleted meanwhile: the read is refused and the update cannot bring it back', async () => {
    const writes: unknown[] = [];
    server.use(
      handleGetFeature(() =>
        refusal(404, {
          code: 'GetFeature.NotFound',
          detail: 'Feature "dark-mode" not found',
        }),
      ),
      handleUpdateFeature(async ({ request }) => {
        writes.push(await request.json());
        return HttpResponse.json(stored);
      }),
    );

    await expect(saveFeatureOnFresh(edit({ name: 'Night mode' }))).rejects.toBeDefined();

    expect(writes).toEqual([]);
  });

  it('answers the Feature the API answered', async () => {
    const answered = { ...stored, name: 'Night mode' };
    serve(answered);

    await expect(saveFeatureOnFresh(edit({ name: 'Night mode' }))).resolves.toEqual(
      answered,
    );
  });
});
