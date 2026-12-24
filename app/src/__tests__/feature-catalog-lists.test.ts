import { describe, expect, it } from 'vite-plus/test';
import type { Feature, FeatureHistoryEntry } from '@/api-client';
import {
  buildFeature,
  buildFeatureRecord,
  featureSeedOf,
} from '../../e2e/app/_support/fixtures';
import {
  featureHistoryQueryOf,
  featureListQueryOf,
} from '../../e2e/app/_support/model/feature-catalog-queries';
import {
  createLongHistoryFeatureCatalogModel,
  createManyFeaturesCatalogModel,
} from '../../e2e/app/feature-catalog/feature-catalog.scenarios';
import { catalog, refused } from './feature-catalog-test-support';

// What the mocks standing in for the lists of the Features answer: the order
// of the rows, the filters, and the pages with their cursors, as the API reads
// them (api/internal/modules/features/listfeatures, listfeaturehistory and
// shared/pagination).

type Page<Row> = { hasMore: boolean; items: Row[]; nextCursor?: string };

/** Every page of a list, from the first, asking each for the cursor the one before gave. */
function walk<Row>(read: (cursor?: string) => Page<Row>): Page<Row>[] {
  const pages: Page<Row>[] = [];
  let cursor: string | undefined;
  do {
    const page = read(cursor);
    pages.push(page);
    cursor = page.nextCursor;
  } while (cursor);

  return pages;
}

const minute = (index: number) =>
  new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString();

/** `count` Features created a minute apart, the last the newest. */
const features = (
  count: number,
  extra: Partial<Feature> = {},
  prefix = 'feature',
): Feature[] =>
  Array.from({ length: count }, (_, i) =>
    buildFeature({
      createdAt: minute(i),
      name: `Feature ${i}`,
      slug: `${prefix}-${String(i).padStart(3, '0')}`,
      ...extra,
    }),
  );

describe('the list of the Features', () => {
  it('is newest first by creation, then by id', () => {
    const at = minute(0);
    const model = catalog({
      features: [
        buildFeature({ createdAt: at, id: 'b', name: 'B', slug: 'bb' }),
        buildFeature({ createdAt: minute(1), id: 'a', name: 'A', slug: 'aa' }),
        buildFeature({ createdAt: at, id: 'c', name: 'C', slug: 'cc' }),
        buildFeature({ createdAt: at, id: 'a2', name: 'A2', slug: 'a2' }),
      ],
    });

    expect(model.listFeatures().items.map(({ id }) => id)).toEqual([
      'a',
      'c',
      'b',
      'a2',
    ]);
  });

  it('is ordered by creation, not by the last change of stage or of anything else', () => {
    const model = catalog({
      features: [
        buildFeature({ createdAt: minute(0), name: 'Old', slug: 'old' }),
        buildFeature({ createdAt: minute(1), name: 'New', slug: 'new-one' }),
      ],
    });

    model.changeFeatureStage('old', { stage: 'ALPHA' });
    model.updateFeature('old', { name: 'Older', slug: 'old', stage: 'ALPHA' });

    expect(model.listFeatures().items.map(({ slug }) => slug)).toEqual([
      'new-one',
      'old',
    ]);
  });

  describe('narrowed by what is repeated in the request', () => {
    const model = catalog({
      features: [
        buildFeature({
          createdAt: minute(0),
          name: 'A',
          slug: 'aa',
          stage: 'GA',
          tags: ['export', 'reporting'],
        }),
        buildFeature({
          createdAt: minute(1),
          name: 'B',
          slug: 'bb',
          stage: 'BETA',
          tags: ['export'],
        }),
        buildFeature({
          createdAt: minute(2),
          name: 'C',
          slug: 'cc',
          stage: 'ARCHIVED',
          tags: ['reporting'],
        }),
        buildFeature({ createdAt: minute(3), name: 'D', slug: 'dd' }),
      ],
    });
    const slugs = (query: Parameters<typeof model.listFeatures>[0]) =>
      model.listFeatures(query).items.map(({ slug }) => slug);

    it('lists every stage, ARCHIVED included, when no stage is asked for', () => {
      expect(slugs({})).toEqual(['dd', 'cc', 'bb', 'aa']);
    });

    it('keeps the Features at any of the stages asked for', () => {
      expect(slugs({ stage: ['GA', 'BETA'] })).toEqual(['bb', 'aa']);
      expect(slugs({ stage: ['ARCHIVED'] })).toEqual(['cc']);
    });

    it('keeps the Features that carry every one of the tags asked for', () => {
      expect(slugs({ tag: ['export'] })).toEqual(['bb', 'aa']);
      expect(slugs({ tag: ['export', 'reporting'] })).toEqual(['aa']);
      expect(slugs({ tag: ['missing'] })).toEqual([]);
    });

    it('combines the two', () => {
      expect(slugs({ stage: ['GA', 'ARCHIVED'], tag: ['reporting'] })).toEqual([
        'cc',
        'aa',
      ]);
    });

    it('reads the request as the wire carries it, a parameter repeated and one with no value left out', () => {
      const query = new URLSearchParams(
        'stage=GA&stage=BETA&tag=export&cursor=&limit=',
      );

      expect(featureListQueryOf(query)).toEqual({
        cursor: '',
        entitlement: null,
        flag: null,
        limit: '',
        release: null,
        stage: ['GA', 'BETA'],
        tag: ['export'],
      });
      expect(slugs(featureListQueryOf(query))).toEqual(['bb', 'aa']);
      expect(
        featureListQueryOf(new URLSearchParams('stage=&tag=')),
      ).toMatchObject({ stage: [], tag: [] });
    });

    it('drops a repeated parameter whose first value is empty, and keeps the empty values that follow one', () => {
      // The API reads the first value to know the parameter is there, then every value.
      const first = featureListQueryOf(
        new URLSearchParams('stage=&stage=GA&tag=&tag=export'),
      );
      const later = featureListQueryOf(
        new URLSearchParams('stage=GA&stage=&tag=export&tag='),
      );

      expect(first).toMatchObject({ stage: [], tag: [] });
      expect(slugs(first)).toEqual(['dd', 'cc', 'bb', 'aa']);
      expect(later).toMatchObject({ stage: ['GA', ''], tag: ['export', ''] });
      // An empty stage is no stage, and an empty tag is no tag, where each is.
      expect(
        refused(() => model.listFeatures(later), 422, 'UNPROCESSABLE').errors,
      ).toEqual([
        {
          location: 'query.stage[1]',
          message:
            'expected value to be one of "PLANNED, ALPHA, BETA, GA, DEPRECATED, ARCHIVED"',
          value: '',
        },
        {
          location: 'query.tag[1]',
          message:
            'expected string to match pattern ^[a-z0-9]+(-[a-z0-9]+)*$',
          value: '',
        },
      ]);
    });

    it('refuses a stage that is not one, where it is', () => {
      const problem = refused(
        () => model.listFeatures({ stage: ['GA', 'LIVE'] }),
        422,
        'UNPROCESSABLE',
      );

      expect(problem.errors).toEqual([
        {
          location: 'query.stage[1]',
          message:
            'expected value to be one of "PLANNED, ALPHA, BETA, GA, DEPRECATED, ARCHIVED"',
          value: 'LIVE',
        },
      ]);
    });
  });

  describe('in pages', () => {
    it('serves fifty rows unless it is told, at most two hundred, with the cursor of the next page', () => {
      const model = catalog({ features: features(230) });

      const [first, second] = walk((cursor) => model.listFeatures({ cursor }));
      const [big, rest] = walk((cursor) =>
        model.listFeatures({ cursor, limit: 200 }),
      );

      expect(first?.items).toHaveLength(50);
      expect(first?.hasMore).toBe(true);
      expect(first?.nextCursor).toEqual(expect.any(String));
      expect(second?.items[0]?.slug).toBe('feature-179');
      expect(big?.items).toHaveLength(200);
      expect(rest?.items).toHaveLength(30);
      expect(rest?.hasMore).toBe(false);
      expect(rest).not.toHaveProperty('nextCursor');
    });

    it('walks 230 Features past one request of 200, each once, in the order of the list', () => {
      const model = createManyFeaturesCatalogModel();
      const all = model.listFeatures({ limit: 200 });

      const pages = walk((cursor) => model.listFeatures({ cursor, limit: 200 }));

      expect(pages.map((page) => page.items.length)).toEqual([200, 30]);
      expect(pages.flatMap((page) => page.items)).toEqual([
        ...all.items,
        ...pages[1]!.items,
      ]);
      expect(
        new Set(pages.flatMap((page) => page.items.map(({ slug }) => slug))).size,
      ).toBe(230);
    });

    it('keeps the filters from one page to the next when the request repeats them', () => {
      const model = catalog({
        features: [
          ...features(10, { stage: 'GA', tags: ['x'] }, 'shipped'),
          ...features(7, { tags: ['x'] }, 'planned'),
        ],
      });

      const pages = walk((cursor) =>
        model.listFeatures({ cursor, limit: 4, stage: ['GA'], tag: ['x'] }),
      );

      expect(pages.map((page) => page.items.length)).toEqual([4, 4, 2]);
      expect(pages.flatMap((page) => page.items).every((f) => f.stage === 'GA')).toBe(
        true,
      );
    });

    it('resumes after the row a cursor names even if that Feature is gone, and shows one created since only if it comes later in the list', () => {
      const model = catalog({ features: features(6) });
      const first = model.listFeatures({ limit: 2 });
      expect(first.items.map(({ slug }) => slug)).toEqual(['feature-005', 'feature-004']);

      model.deleteFeature('feature-004');
      model.createFeature({ name: 'Newest', slug: 'newest-one' });

      expect(
        model
          .listFeatures({ cursor: first.nextCursor, limit: 2 })
          .items.map(({ slug }) => slug),
      ).toEqual(['feature-003', 'feature-002']);
    });

    it('refuses a limit that is not 1 to 200 as the schema does, and names it', () => {
      const model = catalog({ features: features(3) });

      // The value is the number the API parsed, or the text it could not.
      for (const [limit, message, value] of [
        [0, 'expected number >= 1', 0],
        [-3, 'expected number >= 1', -3],
        [201, 'expected number <= 200', 201],
        ['0', 'expected number >= 1', 0],
        ['abc', 'invalid integer', 'abc'],
        ['1.5', 'invalid integer', '1.5'],
        // Anything a 64-bit integer holds is a number, and the bounds speak.
        [99_999_999_999, 'expected number <= 200', 99_999_999_999],
        ['3000000000', 'expected number <= 200', 3_000_000_000],
        ['-3000000000', 'expected number >= 1', -3_000_000_000],
        ['9223372036854775808', 'invalid integer', '9223372036854775808'],
        ['-9223372036854775809', 'invalid integer', '-9223372036854775809'],
      ] as const) {
        expect(
          refused(() => model.listFeatures({ limit }), 422, 'UNPROCESSABLE')
            .errors,
        ).toEqual([{ location: 'query.limit', message, value }]);
      }
      // The largest 64-bit integer is past what a number holds exactly: only its words are told.
      expect(
        refused(
          () => model.listFeatures({ limit: '9223372036854775807' }),
          422,
          'UNPROCESSABLE',
        ).errors?.[0]?.message,
      ).toBe('expected number <= 200');
      expect(model.listFeatures({ limit: '2' }).items).toHaveLength(2);
      expect(model.listFeatures({ limit: 200 }).items).toHaveLength(3);
    });

    it('refuses a cursor that is no position of this list: one that does not decode, and one that has no instant or no id', () => {
      const model = catalog({ features: features(3) });
      const encode = (text: string) => btoa(text).replace(/=+$/, '');
      const id = '4a6e3a3e-0d63-4f0e-9a52-0b3d5f6c7e11';
      const at = '2026-01-01T00:00:00Z';

      for (const cursor of [
        '!!',
        'abc',
        'x'.repeat(5),
        encode('not json'),
        encode('[1]'),
        encode('5'),
        encode('null'),
        encode('{}'),
        // The cursors of the history, and of nothing: no instant, or no id.
        encode(`{"id":"${id}"}`),
        encode('{"seq":3}'),
        encode(`{"createdAt":"${at}"}`),
        encode('{"id":4}'),
        // An instant that is none, or the zero one, and an id that is none, or the nil one.
        encode(`{"createdAt":3,"id":"${id}"}`),
        encode(`{"createdAt":"yesterday","id":"${id}"}`),
        encode(`{"createdAt":"2026-01-01","id":"${id}"}`),
        encode(`{"createdAt":"0001-01-01T00:00:00Z","id":"${id}"}`),
        encode(`{"createdAt":"0001-01-01T01:00:00+01:00","id":"${id}"}`),
        encode(`{"createdAt":"${at}","id":"csv-export"}`),
        encode(`{"createdAt":"${at}","id":"${'0'.repeat(8)}-0000-0000-0000-${'0'.repeat(12)}"}`),
      ]) {
        const problem = refused(
          () => model.listFeatures({ cursor }),
          400,
          'ListFeatures.InvalidCursor',
        );
        expect(problem.message).toBe('invalid cursor');
      }
    });

    it('resumes after a position that is no row, which has only to be an instant and an id', () => {
      const model = catalog({ features: features(3) });
      const encode = (text: string) => btoa(text).replace(/=+$/, '');
      const id = '4a6e3a3e-0d63-4f0e-9a52-0b3d5f6c7e11';
      const after = (at: string) =>
        model
          .listFeatures({ cursor: encode(`{"createdAt":"${at}","id":"${id}"}`) })
          .items.map(({ slug }) => slug);

      expect(after('2026-01-01T00:01:30Z')).toEqual(['feature-001', 'feature-000']);
      expect(after('2026-01-01T01:01:30+01:00')).toEqual(['feature-001', 'feature-000']);
      expect(after('2026-01-01T01:00:00Z')).toEqual([
        'feature-002',
        'feature-001',
        'feature-000',
      ]);
      expect(after('2025-12-31T00:00:00Z')).toEqual([]);
      // The id of a Feature the model holds, or held, is an id as well.
      model.deleteFeature('feature-001');
      expect(
        model
          .listFeatures({
            cursor: encode('{"createdAt":"2026-01-01T00:01:00Z","id":"feature-feature-001"}'),
          })
          .items.map(({ slug }) => slug),
      ).toEqual(['feature-000']);
    });
  });
});

describe('the history of a Feature', () => {
  it('is newest first in the order it was recorded, whatever the dates say', () => {
    const model = catalog(
      featureSeedOf([
        buildFeatureRecord({
          name: 'A',
          slug: 'aa',
          steps: [
            { at: '2026-01-01T00:00:00.000Z', stage: [null, 'PLANNED'] },
            { at: '2026-01-10T00:00:00.000Z', stage: ['PLANNED', 'ALPHA'] },
            // Recorded last, dated before the one recorded before it.
            { at: '2026-01-05T00:00:00.000Z', stage: ['ALPHA', 'BETA'] },
          ],
        }),
      ]),
    );

    model.changeFeatureStage('aa', { stage: 'GA' });

    expect(model.listFeatureHistory('aa').items.map(({ id }) => id)).toEqual([
      'feature-history-1',
      'aa-entry-3',
      'aa-entry-2',
      'aa-entry-1',
    ]);
  });

  it('puts the target a Feature was created with above the stage it was created at, which share an instant', () => {
    const model = catalog();
    model.createFeature({
      name: 'A',
      slug: 'aa',
      target: { period: '2027', stage: 'GA' },
    });

    const [target, stage] = model.listFeatureHistory('aa').items;

    expect([target?.kind, stage?.kind]).toEqual(['TARGET', 'STAGE']);
    expect(target?.occurredAt).toBe(stage?.occurredAt);
  });

  it('is in pages of fifty unless it is told, at most two hundred, with the cursor of the next', () => {
    const model = createLongHistoryFeatureCatalogModel();
    const read = (limit?: number) => (cursor?: string) =>
      model.listFeatureHistory('report-builder', { cursor, limit });

    const byDefault = walk<FeatureHistoryEntry>(read());
    const byHundred = walk<FeatureHistoryEntry>(read(100));
    const whole = model.listFeatureHistory('report-builder', { limit: 200 });

    expect(byDefault.map((page) => page.items.length)).toEqual([50, 50, 25]);
    expect(byDefault.map((page) => page.hasMore)).toEqual([true, true, false]);
    expect(byHundred.map((page) => page.items.length)).toEqual([100, 25]);
    expect(whole.items).toHaveLength(125);
    expect(whole).not.toHaveProperty('nextCursor');
    for (const pages of [byDefault, byHundred]) {
      expect(pages.flatMap((page) => page.items)).toEqual(whole.items);
    }
    // The first entry of the last page is the second recorded; the very first is the creation.
    expect(whole.items.at(-1)).toMatchObject({
      kind: 'STAGE',
      stage: { from: null, to: 'PLANNED' },
    });
  });

  it('names the last entry of a page by its id, and carries nothing else', () => {
    const model = catalog();
    model.createFeature({
      name: 'A',
      slug: 'aa',
      target: { period: '2027', stage: 'GA' },
    });
    model.changeFeatureStage('aa', { stage: 'ALPHA' });

    const first = model.listFeatureHistory('aa', { limit: 1 });
    const second = model.listFeatureHistory('aa', {
      cursor: first.nextCursor,
      limit: 1,
    });
    const key: unknown = JSON.parse(atob(first.nextCursor!.replaceAll('-', '+').replaceAll('_', '/')));

    expect(key).toEqual({ id: first.items[0]?.id });
    expect(second.items.map(({ kind }) => kind)).toEqual(['TARGET']);
    expect(second.hasMore).toBe(true);
  });

  describe('refuses a cursor that is not one of its own', () => {
    const encode = (text: string) => btoa(text).replace(/=+$/, '');
    const id = '4a6e3a3e-0d63-4f0e-9a52-0b3d5f6c7e11';
    const model = catalog({ features: features(1) });
    model.createFeature({
      name: 'A',
      slug: 'aa',
      target: { period: '2027', stage: 'GA' },
    });

    it('when it names no entry: it does not decode, or it holds no id, or one that is none', () => {
      for (const cursor of [
        '!!',
        encode('nope'),
        encode('{}'),
        encode('null'),
        encode('[2]'),
        // A position of the history of another API: a seq, not an id.
        encode('{"seq":1}'),
        encode('{"id":4}'),
        encode('{"id":"csv-export"}'),
        encode('{"id":"00000000-0000-0000-0000-000000000000"}'),
      ]) {
        const problem = refused(
          () => model.listFeatureHistory('feature-000', { cursor }),
          400,
          'ListFeatureHistory.InvalidCursor',
        );
        expect(problem.message).toBe('invalid cursor');
      }
    });

    it('when it names an entry that is not in the history of this Feature: another Feature\'s, the list\'s, one nowhere', () => {
      const theirs = model.listFeatureHistory('aa', { limit: 1 }).nextCursor;
      const list = model.listFeatures({ limit: 1 }).nextCursor;

      for (const cursor of [
        theirs,
        list,
        encode(`{"id":"${id}"}`),
        encode(`{"createdAt":"2026-01-01T00:00:00Z","id":"${id}"}`),
      ]) {
        refused(
          () => model.listFeatureHistory('feature-000', { cursor }),
          400,
          'ListFeatureHistory.InvalidCursor',
        );
      }
      // Read in its own Feature's history, the same cursor goes on.
      expect(
        model.listFeatureHistory('aa', { cursor: theirs }).items.map(({ kind }) => kind),
      ).toEqual(['STAGE']);
    });
  });

  it('refuses a limit that is not 1 to 200, where it is', () => {
    const model = catalog({ features: features(1) });

    for (const [limit, message] of [
      [0, 'expected number >= 1'],
      [201, 'expected number <= 200'],
    ] as const) {
      expect(
        refused(
          () => model.listFeatureHistory('feature-000', { limit }),
          422,
          'UNPROCESSABLE',
        ).errors,
      ).toEqual([{ location: 'query.limit', message, value: limit }]);
    }
    expect(
      model.listFeatureHistory('feature-000', { limit: 200 }).items,
    ).toHaveLength(1);
  });

  it('checks the limit, then the cursor, then the Feature, then the entry the cursor names', () => {
    const model = catalog({ features: features(1) });
    const encode = (text: string) => btoa(text).replace(/=+$/, '');
    const unknown = encode('{"id":"4a6e3a3e-0d63-4f0e-9a52-0b3d5f6c7e11"}');

    refused(
      () => model.listFeatureHistory('ghost', { cursor: '!!', limit: 0 }),
      422,
      'UNPROCESSABLE',
    );
    // A cursor that is refused is refused for a Feature that is not there too.
    refused(
      () => model.listFeatureHistory('ghost', { cursor: '!!' }),
      400,
      'ListFeatureHistory.InvalidCursor',
    );
    refused(
      () => model.listFeatureHistory('ghost', { cursor: encode('{"seq":1}') }),
      400,
      'ListFeatureHistory.InvalidCursor',
    );
    // One that is an id is looked up in a history, so the Feature comes first.
    refused(
      () => model.listFeatureHistory('ghost', { cursor: unknown }),
      404,
      'ListFeatureHistory.NotFound',
    );
    refused(
      () => model.listFeatureHistory('feature-000', { cursor: unknown }),
      400,
      'ListFeatureHistory.InvalidCursor',
    );
    const problem = refused(
      () => model.listFeatureHistory('ghost'),
      404,
      'ListFeatureHistory.NotFound',
    );
    expect(problem.message).toBe('Feature "ghost" not found');
  });

  it('is read from the wire as it is asked for', () => {
    expect(
      featureHistoryQueryOf(new URLSearchParams('cursor=abc&limit=20')),
    ).toEqual({ cursor: 'abc', limit: '20' });
  });
});
