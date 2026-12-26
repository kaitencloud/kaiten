import { describe, expect, it } from 'vite-plus/test';
import type {
  Feature,
  FeatureHistoryEntry,
  FeatureWritable,
} from '@/api-client';
import { createMockHandlers, undeclaredApiRequest } from '@/e2e/msw/handlers';
import type { FeatureCatalogAppModel } from '../../e2e/app/_support/model/feature-catalog-app-model';
import { sessionTokenWithScopes } from '../../e2e/app/_support/session-scopes';
import { server } from './msw-server';
import {
  asBody,
  asChange,
  catalog,
  refused,
} from './feature-catalog-test-support';

// What the integration tests of the API state about the Features
// (api/tests/integrations/features), played on the model and on the mocks: the
// statuses, the codes and the words, the order the checks come in, the pages
// and their cursors, the filters. Each block says which test it follows.

const NUL = '\u0000';
const NAME_WORDS = "a Feature's name is valid UTF-8, without a NUL character";
const DESCRIPTION_WORDS =
  "a Feature's description is valid UTF-8, without a NUL character";
const NOTE_WORDS =
  'a note is 1 to 500 characters of valid UTF-8, not blank, without a NUL character';
const encode = (text: string) => btoa(text).replace(/=+$/, '');
const decode = (cursor: string): unknown =>
  JSON.parse(atob(cursor.replaceAll('-', '+').replaceAll('_', '/')));
const UUID = '4a6e3a3e-0d63-4f0e-9a52-0b3d5f6c7e11';

/** The model with one Feature, `csv-export`, whose state a refused call must leave alone. */
function oneFeature() {
  const model = catalog();
  model.createFeature({ name: 'CSV export', slug: 'csv-export' });

  return model;
}

const unchanged = (model: FeatureCatalogAppModel, call: () => unknown) => {
  const before = model.snapshot();
  const clock = model.now();
  call();
  expect(model.snapshot()).toEqual(before);
  expect(model.now()).toBe(clock);
};

describe('createFeature, as its integration tests state it', () => {
  it('declares the Feature at any of the six stages, and only PLANNED can be deleted', () => {
    const model = catalog();

    for (const stage of [
      'PLANNED',
      'ALPHA',
      'BETA',
      'GA',
      'DEPRECATED',
      'ARCHIVED',
    ] as const) {
      const slug = `at-${stage.toLowerCase()}`;
      const created = model.createFeature({ name: slug, slug, stage });
      const [opening, ...others] = model.listFeatureHistory(slug).items;

      expect(created).toMatchObject({
        deletable: stage === 'PLANNED',
        stage,
        stageSince: created.createdAt,
      });
      expect(others).toEqual([]);
      expect(opening).toMatchObject({
        kind: 'STAGE',
        occurredAt: created.stageSince,
        stage: { from: null, to: stage },
      });
    }
  });

  it('counts the tags as sent: twenty repeats of one are twenty, and the Feature holds it once', () => {
    const model = catalog();
    const twenty = Array.from({ length: 20 }, () => 'export');
    const twentyOne = [...twenty, 'export'];

    const created = model.createFeature({
      name: 'CSV export',
      slug: 'csv-export',
      tags: twenty,
    });
    const updated = model.updateFeature('csv-export', {
      name: 'CSV export',
      slug: 'csv-export',
      tags: ['b', 'a', 'b'],
    });

    expect(created.tags).toEqual(['export']);
    expect(updated.tags).toEqual(['a', 'b']);
    for (const call of [
      () =>
        model.createFeature({ name: 'x', slug: 'pdf-export', tags: twentyOne }),
      () =>
        model.updateFeature('csv-export', {
          name: 'x',
          slug: 'csv-export',
          tags: twentyOne,
        }),
    ]) {
      expect(refused(call, 422, 'UNPROCESSABLE').errors).toEqual([
        {
          location: 'body.tags',
          message: 'expected array length <= 20',
          value: twentyOne,
        },
      ]);
    }
  });

  it('keeps the slug of an archived Feature taken', () => {
    const model = oneFeature();
    model.changeFeatureStage('csv-export', { stage: 'ARCHIVED' });

    refused(
      () => model.createFeature({ name: 'Again', slug: 'csv-export' }),
      409,
      'CreateFeature.SlugConflict',
    );
    expect(model.listFeatures().items).toHaveLength(1);
  });

  describe('refuses a Feature the schema refuses, and writes nothing', () => {
    const base = { name: 'CSV export', slug: 'csv-export' };
    const tooManyTags = Array.from({ length: 21 }, (_, i) => `tag-${i}`);
    const cases: Record<string, unknown> = {
      'a slug off the pattern': { ...base, slug: 'CSV Export' },
      'a one-character slug': { ...base, slug: 'c' },
      'no name': { slug: 'csv-export' },
      'an empty name': { ...base, name: '' },
      'a name over 100 characters': { ...base, name: 'n'.repeat(101) },
      'a description over 2000': { ...base, description: 'd'.repeat(2001) },
      'an unknown stage': { ...base, stage: 'SHIPPED' },
      'a tag in capitals': { ...base, tags: ['Reporting'] },
      'a tag with a double hyphen': { ...base, tags: ['csv--export'] },
      'a tag over 50 characters': { ...base, tags: ['t'.repeat(51)] },
      'a NUL in a tag': { ...base, tags: [`csv${NUL}export`] },
      'more than 20 tags': { ...base, tags: tooManyTags },
      "a day as the target's period": {
        ...base,
        target: { period: '2027-03-01', stage: 'GA' },
      },
      'a fifth quarter': {
        ...base,
        target: { period: '2027-Q5', stage: 'GA' },
      },
      'a week': { ...base, target: { period: '2027-W12', stage: 'GA' } },
      'a target without its period': { ...base, target: { stage: 'GA' } },
      'a target without its stage': { ...base, target: { period: '2027' } },
      'a target at an unknown stage': {
        ...base,
        target: { period: '2027', stage: 'LATER' },
      },
    };

    for (const [name, body] of Object.entries(cases)) {
      it(name, () => {
        const model = catalog();

        unchanged(model, () =>
          refused(
            () => model.createFeature(asBody(body)),
            422,
            'UNPROCESSABLE',
          ),
        );
      });
    }
  });
});

describe('a free text that cannot be stored, as the integration tests state it', () => {
  it('is refused with the code of the operation and its words, and writes nothing', () => {
    const model = oneFeature();
    const bodies: Array<[FeatureWritable, string]> = [
      [{ name: `CSV${NUL}export`, slug: 'csv-export' }, NAME_WORDS],
      [{ name: NUL, slug: 'csv-export' }, NAME_WORDS],
      [
        {
          description: `Export any list.${NUL}`,
          name: 'x',
          slug: 'csv-export',
        },
        DESCRIPTION_WORDS,
      ],
      // The name is read first.
      [{ description: NUL, name: `${NUL}x`, slug: 'csv-export' }, NAME_WORDS],
    ];

    unchanged(model, () => {
      for (const [body, words] of bodies) {
        for (const [call, code] of [
          [
            () => model.createFeature({ ...body, slug: 'csv-exports' }),
            'CreateFeature.InvalidFeature',
          ],
          [
            () => model.updateFeature('csv-export', body),
            'UpdateFeature.InvalidFeature',
          ],
        ] as const) {
          const problem = refused(call, 422, code);
          expect(problem.message).toBe(words);
          expect(problem.errors).toBeUndefined();
        }
      }
    });
  });

  it('is refused after the schema and before anything is looked up', () => {
    const model = oneFeature();

    // The schema speaks first.
    refused(
      () =>
        model.updateFeature('csv-export', {
          name: `${NUL}${'x'.repeat(100)}`,
          slug: 'csv-export',
        }),
      422,
      'UNPROCESSABLE',
    );
    // Before the Feature is looked up, the slug compared and the stage read.
    refused(
      () => model.updateFeature('ghost', { name: NUL, slug: 'ghost' }),
      422,
      'UpdateFeature.InvalidFeature',
    );
    refused(
      () =>
        model.updateFeature('csv-export', {
          name: NUL,
          slug: 'other',
          stage: 'GA',
        }),
      422,
      'UpdateFeature.InvalidFeature',
    );
    // Before the slug is found taken.
    refused(
      () => model.createFeature({ name: NUL, slug: 'csv-export' }),
      422,
      'CreateFeature.InvalidFeature',
    );
  });

  it('is the generic refusal of the schema in a tag, where the pattern is not met', () => {
    const problem = refused(
      () =>
        oneFeature().updateFeature('csv-export', {
          name: 'x',
          slug: 'csv-export',
          tags: [`export${NUL}`],
        }),
      422,
      'UNPROCESSABLE',
    );

    expect(problem.errors).toEqual([
      {
        location: 'body.tags[0]',
        message: 'expected string to match pattern ^[a-z0-9]+(-[a-z0-9]+)*$',
        value: `export${NUL}`,
      },
    ]);
  });
});

describe('updateFeature, as its integration tests state it', () => {
  it('records a TARGET entry for a move to another unit that starts on the same day', () => {
    const model = oneFeature();
    const base = { name: 'CSV export', slug: 'csv-export' };
    const targets = [
      undefined,
      { period: '2027-Q1', stage: 'GA' },
      { period: '2027-H2', stage: 'GA' },
      { period: '2027-H2', stage: 'BETA' },
      // July starts the second half, and is another period.
      { period: '2027-07', stage: 'BETA' },
      undefined,
    ] as const;

    targets.slice(1).forEach((to, index) => {
      const from = targets[index];
      const updated = model.updateFeature('csv-export', {
        ...base,
        target: to,
      });
      const [entry] = model.listFeatureHistory('csv-export').items;

      expect(updated.target).toEqual(to);
      expect(updated).toMatchObject({ deletable: true, stage: 'PLANNED' });
      expect(entry).toMatchObject({
        kind: 'TARGET',
        occurredAt: updated.updatedAt,
        target: { from: from ?? null, to: to ?? null },
      });
      expect(entry).not.toHaveProperty('stage');
      expect(entry).not.toHaveProperty('note');
    });
    expect(model.listFeatureHistory('csv-export').items).toHaveLength(6);
  });

  it('accepts the stored stage or none, and refuses any other', () => {
    const model = oneFeature();
    const base = { name: 'CSV export', slug: 'csv-export' };

    model.updateFeature('csv-export', { ...base, stage: 'PLANNED' });
    model.changeFeatureStage('csv-export', { stage: 'BETA' });
    expect(
      model.updateFeature('csv-export', { ...base, stage: 'BETA' }).stage,
    ).toBe('BETA');
    for (const stage of ['PLANNED', 'ALPHA', 'GA', 'ARCHIVED'] as const) {
      refused(
        () => model.updateFeature('csv-export', { ...base, stage }),
        422,
        'UpdateFeature.StageNotSettable',
      );
    }
  });

  it('creates nothing for a Feature that is not there', () => {
    const model = oneFeature();

    refused(
      () =>
        model.updateFeature('pdf-export', { name: 'PDF', slug: 'pdf-export' }),
      404,
      'UpdateFeature.NotFound',
    );
    expect(model.listFeatures().items.map(({ slug }) => slug)).toEqual([
      'csv-export',
    ]);
  });
});

describe('deleteFeature and getFeature, as their integration tests state them', () => {
  it('refuses a Feature that left PLANNED, even to come back, and one declared elsewhere', () => {
    const cases: Array<
      [string, FeatureWritable, Array<'ALPHA' | 'PLANNED' | 'ARCHIVED'>]
    > = [
      [
        'back-at-planned',
        { name: 'a', slug: 'back-at-planned' },
        ['ALPHA', 'PLANNED'],
      ],
      ['archived', { name: 'b', slug: 'archived' }, ['ARCHIVED']],
      [
        'declared-at-beta',
        { name: 'c', slug: 'declared-at-beta', stage: 'BETA' },
        [],
      ],
    ];

    for (const [slug, body, moves] of cases) {
      const model = catalog();
      model.createFeature(body);
      for (const stage of moves) {
        model.changeFeatureStage(slug, { stage });
      }
      expect(model.getFeature(slug).deletable).toBe(false);

      const problem = refused(
        () => unchanged(model, () => model.deleteFeature(slug)),
        409,
        'DeleteFeature.LeftPlanned',
      );
      expect(problem.message).toContain('ARCHIVED');
    }
  });

  it('keeps the details and the target of a Feature that never left PLANNED deletable, and frees its slug', () => {
    const model = catalog();
    model.createFeature({
      name: 'CSV export',
      slug: 'csv-export',
      tags: ['reporting'],
      target: { period: '2027-Q1', stage: 'GA' },
    });
    model.updateFeature('csv-export', {
      name: 'CSV exports',
      slug: 'csv-export',
      target: { period: '2027-Q2', stage: 'GA' },
    });
    const gone = model.getFeature('csv-export');
    expect(gone.deletable).toBe(true);
    expect(model.listFeatureHistory('csv-export').items).toHaveLength(3);

    model.deleteFeature('csv-export');
    refused(() => model.getFeature('csv-export'), 404, 'GetFeature.NotFound');
    refused(
      () => model.listFeatureHistory('csv-export'),
      404,
      'ListFeatureHistory.NotFound',
    );
    const again = model.createFeature({
      name: 'CSV export',
      slug: 'csv-export',
    });
    expect(again.id).not.toBe(gone.id);
    expect(model.listFeatureHistory('csv-export').items).toHaveLength(1);
  });

  it('knows a slug as it is written: no case, no suffix', () => {
    const model = oneFeature();

    for (const slug of ['pdf-export', 'CSV-EXPORT', 'csv-export-2']) {
      refused(() => model.getFeature(slug), 404, 'GetFeature.NotFound');
    }
    refused(
      () => model.deleteFeature('pdf-export'),
      404,
      'DeleteFeature.NotFound',
    );
  });

  it('reads an archived Feature as the change of stage answered it', () => {
    const model = oneFeature();

    const archived = model.changeFeatureStage('csv-export', {
      stage: 'ARCHIVED',
    }).feature;

    expect(model.getFeature('csv-export')).toEqual(archived);
    expect(archived).toMatchObject({ deletable: false, stage: 'ARCHIVED' });
  });
});

describe('changeFeatureStage, as its integration tests state it', () => {
  it('moves along any path, ARCHIVED and back included, one entry for each move', () => {
    const model = oneFeature();
    const path = [
      'ARCHIVED',
      'PLANNED',
      'GA',
      'ALPHA',
      'DEPRECATED',
      'BETA',
      'ARCHIVED',
      'GA',
    ] as const;

    for (const stage of path) {
      expect(
        model.changeFeatureStage('csv-export', { stage }).feature.stage,
      ).toBe(stage);
    }

    const entries = model.listFeatureHistory('csv-export').items.reverse();
    expect(entries.map(({ stage }) => stage?.to)).toEqual(['PLANNED', ...path]);
    expect(entries.map(({ stage }) => stage?.from)).toEqual([
      null,
      'PLANNED',
      ...path.slice(0, -1),
    ]);
  });

  it('leaves the target as it is when the stage aimed at is reached', () => {
    const model = catalog();
    model.createFeature({
      name: 'CSV export',
      slug: 'csv-export',
      target: { period: '2027-Q1', stage: 'GA' },
    });

    const { feature } = model.changeFeatureStage('csv-export', {
      releaseSlug: 'release-1-4-0',
      stage: 'GA',
    });

    expect(feature.target).toEqual({ period: '2027-Q1', stage: 'GA' });
    expect(model.listFeatureHistory('csv-export').items).toHaveLength(3);
  });

  it('refuses the stage it is at before it looks at the Release or the note, and a Feature that is not there before both', () => {
    const model = oneFeature();

    unchanged(model, () => {
      refused(
        () => model.changeFeatureStage('csv-export', { stage: 'PLANNED' }),
        409,
        'ChangeFeatureStage.AlreadyInStage',
      );
      refused(
        () =>
          model.changeFeatureStage('csv-export', {
            note: 'Again',
            releaseSlug: 'release-1-4-0',
            stage: 'PLANNED',
          }),
        409,
        'ChangeFeatureStage.AlreadyInStage',
      );
      for (const change of [
        { stage: 'ALPHA' },
        { releaseSlug: 'release-9-9-9', stage: 'GA' },
      ] as const) {
        refused(
          () => model.changeFeatureStage('pdf-export', change),
          404,
          'ChangeFeatureStage.NotFound',
        );
      }
    });
  });

  describe('refuses a note that is blank, or holds a NUL, with the words of the API and no errors', () => {
    it('as Go reads a space', () => {
      const model = oneFeature();

      for (const note of [
        ' ',
        '   ',
        '\t\n',
        '\u0085',
        '\u00a0',
        '\u2003',
        '\u3000',
        NUL,
        `Opened to${NUL}every customer.`,
      ]) {
        unchanged(model, () => {
          const problem = refused(
            () =>
              model.changeFeatureStage('csv-export', { note, stage: 'ALPHA' }),
            422,
            'ChangeFeatureStage.InvalidNote',
          );
          expect(problem.message).toBe(NOTE_WORDS);
          expect(problem.errors).toBeUndefined();
        });
      }
    });

    it('and takes what Go does not read as a space', () => {
      const model = oneFeature();

      model.changeFeatureStage('csv-export', {
        note: '\ufeff',
        stage: 'ALPHA',
      });

      expect(model.listFeatureHistory('csv-export').items[0]?.note).toBe(
        '\ufeff',
      );
    });

    it('before it looks for the Feature', () => {
      refused(
        () => catalog().changeFeatureStage('ghost', { note: NUL, stage: 'GA' }),
        422,
        'ChangeFeatureStage.InvalidNote',
      );
    });

    it('and counts the characters of the bound, not the bytes', () => {
      const model = oneFeature();

      unchanged(model, () =>
        refused(
          () =>
            model.changeFeatureStage('csv-export', {
              note: 'é'.repeat(501),
              stage: 'ALPHA',
            }),
          422,
          'ChangeFeatureStage.InvalidNote',
        ),
      );
      const longest = 'é'.repeat(500);
      model.changeFeatureStage('csv-export', { note: longest, stage: 'ALPHA' });
      expect(model.listFeatureHistory('csv-export').items[0]?.note).toBe(
        longest,
      );
    });
  });

  it('refuses a change the schema refuses with the generic code, and leaves the Feature alone', () => {
    const model = oneFeature();

    for (const body of [
      {},
      { stage: 'SHIPPED' },
      { stage: 'ga' },
      { releaseSlug: 'Version 2.4', stage: 'GA' },
    ]) {
      unchanged(model, () =>
        refused(
          () => model.changeFeatureStage('csv-export', asChange(body)),
          422,
          'UNPROCESSABLE',
        ),
      );
    }
  });
});

/**
 * The catalogue of the list's integration tests, declared oldest first:
 *
 *   csv-export  PLANNED   export, reporting
 *   pdf-export  BETA      export, reporting
 *   dashboards  GA        reporting
 *   sso         ARCHIVED  security
 *   audit-log   PLANNED
 *   webhooks    PLANNED, back from ALPHA
 */
function sixFeatures() {
  const model = catalog();
  const declare = (slug: string, tags?: string[]) =>
    model.createFeature({ name: slug, slug, tags });
  declare('csv-export', ['reporting', 'export']);
  declare('pdf-export', ['export', 'reporting']);
  declare('dashboards', ['reporting']);
  declare('sso', ['security']);
  declare('audit-log');
  declare('webhooks');
  model.changeFeatureStage('pdf-export', { stage: 'BETA' });
  model.changeFeatureStage('dashboards', { stage: 'GA' });
  model.changeFeatureStage('sso', { stage: 'ARCHIVED' });
  model.changeFeatureStage('webhooks', { stage: 'ALPHA' });
  model.changeFeatureStage('webhooks', { stage: 'PLANNED' });

  return model;
}

const slugsOf = (page: { items: Feature[] }) =>
  page.items.map(({ slug }) => slug);

describe('listFeatures, as its integration tests state it', () => {
  const model = sixFeatures();
  const list = (stage?: string[], tag?: string[], limit?: number) =>
    model.listFeatures({ limit, stage, tag });

  it('lists every stage, ARCHIVED included, newest first, and says which can be deleted', () => {
    const page = list();

    expect(slugsOf(page)).toEqual([
      'webhooks',
      'audit-log',
      'sso',
      'dashboards',
      'pdf-export',
      'csv-export',
    ]);
    expect(page.hasMore).toBe(false);
    expect(page).not.toHaveProperty('nextCursor');
    expect(
      Object.fromEntries(
        page.items.map(({ deletable, slug }) => [slug, deletable]),
      ),
    ).toEqual({
      'audit-log': true,
      'csv-export': true,
      dashboards: false,
      'pdf-export': false,
      sso: false,
      // Back at PLANNED, but it left it.
      webhooks: false,
    });
    for (const listed of page.items) {
      expect(listed).toEqual(model.getFeature(listed.slug));
    }
  });

  it('keeps the Features at any stage given', () => {
    const planned = ['webhooks', 'audit-log', 'dashboards', 'csv-export'];

    expect(slugsOf(list(['GA']))).toEqual(['dashboards']);
    expect(slugsOf(list(['GA', 'PLANNED']))).toEqual(planned);
    expect(slugsOf(list(['PLANNED', 'GA']))).toEqual(planned);
    expect(slugsOf(list(['ARCHIVED']))).toEqual(['sso']);
    expect(slugsOf(list(['BETA', 'BETA']))).toEqual(['pdf-export']);
    expect(slugsOf(list(['ALPHA']))).toEqual([]);
    expect(slugsOf(list(['ALPHA', 'DEPRECATED']))).toEqual([]);
  });

  it('keeps the Features that carry every tag given', () => {
    expect(slugsOf(list(undefined, ['reporting']))).toEqual([
      'dashboards',
      'pdf-export',
      'csv-export',
    ]);
    expect(slugsOf(list(undefined, ['reporting', 'export']))).toEqual([
      'pdf-export',
      'csv-export',
    ]);
    expect(slugsOf(list(undefined, ['export', 'reporting']))).toEqual([
      'pdf-export',
      'csv-export',
    ]);
    expect(slugsOf(list(undefined, ['reporting', 'security']))).toEqual([]);
    expect(slugsOf(list(undefined, ['missing']))).toEqual([]);
    expect(slugsOf(list(['PLANNED'], ['export']))).toEqual(['csv-export']);
    expect(slugsOf(list(['BETA', 'GA'], ['reporting']))).toEqual([
      'dashboards',
      'pdf-export',
    ]);
  });

  it('follows the cursor through every Feature once', () => {
    const walk = (
      stage: string[] | undefined,
      tag: string[] | undefined,
      limit: number,
    ) => {
      const pages: string[][] = [];
      let cursor: string | undefined;
      do {
        const page = model.listFeatures({ cursor, limit, stage, tag });
        pages.push(slugsOf(page));
        cursor = page.nextCursor;
        expect(page.hasMore).toBe(cursor !== undefined);
      } while (cursor);

      return pages;
    };

    expect(walk(undefined, undefined, 2)).toEqual([
      ['webhooks', 'audit-log'],
      ['sso', 'dashboards'],
      ['pdf-export', 'csv-export'],
    ]);
    expect(walk(undefined, undefined, 4)).toEqual([
      ['webhooks', 'audit-log', 'sso', 'dashboards'],
      ['pdf-export', 'csv-export'],
    ]);
    expect(walk(undefined, ['reporting'], 2)).toEqual([
      ['dashboards', 'pdf-export'],
      ['csv-export'],
    ]);
    expect(walk(['PLANNED'], undefined, 1)).toEqual([
      ['webhooks'],
      ['audit-log'],
      ['csv-export'],
    ]);
    expect(walk(['ARCHIVED'], undefined, 1)).toEqual([['sso']]);
  });

  it('answers an empty page as an empty array and no cursor', () => {
    expect(list(['ALPHA'])).toEqual({ hasMore: false, items: [] });
  });

  it('holds fifty Features to a page unless it is told, at most two hundred', () => {
    const many = catalog();
    for (let i = 0; i < 51; i += 1) {
      many.createFeature({
        name: `Feature ${i}`,
        slug: `feature-${String(i).padStart(2, '0')}`,
      });
    }

    const first = many.listFeatures();
    const second = many.listFeatures({ cursor: first.nextCursor });

    expect([first.items.length, first.hasMore]).toEqual([50, true]);
    expect([second.items.length, second.hasMore]).toEqual([1, false]);
    expect(many.listFeatures({ limit: 200 }).items).toHaveLength(51);
  });

  it('refuses a query out of bounds, where it is', () => {
    const queries: Array<Parameters<typeof model.listFeatures>[0]> = [
      { limit: 0 },
      { limit: 201 },
      { limit: 'many' },
      { stage: ['SHIPPED'] },
      { stage: ['planned'] },
      { stage: ['GA', 'LATER'] },
      { tag: [`a${NUL}b`] },
      { tag: ['export', `a${NUL}b`] },
      { tag: ['Reporting'] },
      { tag: ['csv--export'] },
      { tag: ['csv export'] },
      { tag: ['t'.repeat(51)] },
      { tag: Array.from({ length: 21 }, (_, i) => `tag-${i}`) },
    ];

    for (const query of queries) {
      refused(() => model.listFeatures(query), 422, 'UNPROCESSABLE');
    }
  });

  it('names the tag at fault, and counts them as sent', () => {
    const same = Array.from({ length: 21 }, () => 'export');

    expect(
      refused(
        () => model.listFeatures({ tag: ['export', `a${NUL}b`] }),
        422,
        'UNPROCESSABLE',
      ).errors,
    ).toEqual([
      {
        location: 'query.tag[1]',
        message: 'expected string to match pattern ^[a-z0-9]+(-[a-z0-9]+)*$',
        value: `a${NUL}b`,
      },
    ]);
    expect(
      refused(() => model.listFeatures({ tag: same }), 422, 'UNPROCESSABLE')
        .errors,
    ).toEqual([
      {
        location: 'query.tag',
        message: 'expected array length <= 20',
        value: same,
      },
    ]);
    expect(
      refused(
        () => model.listFeatures({ tag: ['t'.repeat(51)] }),
        422,
        'UNPROCESSABLE',
      ).errors,
    ).toEqual([
      {
        location: 'query.tag[0]',
        message: 'expected length <= 50',
        value: 't'.repeat(51),
      },
    ]);
  });

  it('takes twenty tags, and a tag of fifty characters', () => {
    const tagged = catalog();
    const longest = 't'.repeat(50);
    tagged.createFeature({ name: 'x', slug: 'csv-export', tags: [longest] });

    expect(slugsOf(tagged.listFeatures({ tag: [longest] }))).toEqual([
      'csv-export',
    ]);
    expect(
      tagged.listFeatures({
        tag: Array.from(
          { length: 20 },
          (_, i) => `tag-${String(i).padStart(2, '0')}`,
        ),
      }).items,
    ).toEqual([]);
  });
});

/**
 * csv-export with five entries, recorded in this order: the STAGE of its
 * creation, its TARGET, a move to ALPHA, a move of the target, a move to BETA.
 */
function fiveEntries() {
  const model = catalog();
  model.createFeature({
    name: 'CSV export',
    slug: 'csv-export',
    target: { period: '2027-Q1', stage: 'GA' },
  });
  model.changeFeatureStage('csv-export', { stage: 'ALPHA' });
  model.updateFeature('csv-export', {
    name: 'CSV export',
    slug: 'csv-export',
    target: { period: '2027-H2', stage: 'GA' },
  });
  model.changeFeatureStage('csv-export', { stage: 'BETA' });

  return model;
}

describe('listFeatureHistory, as its integration tests state it', () => {
  it('is newest first, in the order the entries were recorded', () => {
    const entries = fiveEntries().listFeatureHistory('csv-export').items;
    const quarter = { period: '2027-Q1', stage: 'GA' };
    const half = { period: '2027-H2', stage: 'GA' };

    expect(entries.map(({ kind }) => kind)).toEqual([
      'STAGE',
      'TARGET',
      'STAGE',
      'TARGET',
      'STAGE',
    ]);
    expect(entries[0]?.stage).toEqual({ from: 'ALPHA', to: 'BETA' });
    expect(entries[1]?.target).toEqual({ from: quarter, to: half });
    expect(entries[2]?.stage).toEqual({ from: 'PLANNED', to: 'ALPHA' });
    expect(entries[3]?.target).toEqual({ from: null, to: quarter });
    expect(entries[4]?.stage).toEqual({ from: null, to: 'PLANNED' });
    expect(new Set(entries.map(({ id }) => id)).size).toBe(5);
    expect(new Set(entries.map(({ by }) => by.id))).toEqual(
      new Set(['user-e2e']),
    );
    entries.slice(1).forEach(({ occurredAt }, i) => {
      expect(Date.parse(occurredAt)).toBeLessThanOrEqual(
        Date.parse(entries[i]!.occurredAt),
      );
    });
  });

  it('follows the cursor through every entry once, a cursor naming the last entry of the page by its id', () => {
    const model = fiveEntries();
    const all = model.listFeatureHistory('csv-export').items;

    for (const [limit, pages] of [
      [1, 5],
      [2, 3],
      [4, 2],
      [5, 1],
      [6, 1],
    ] as const) {
      const walked: FeatureHistoryEntry[] = [];
      let cursor: string | undefined;
      let read = 0;
      do {
        const page = model.listFeatureHistory('csv-export', { cursor, limit });
        walked.push(...page.items);
        read += 1;
        cursor = page.nextCursor;
        expect(page.hasMore).toBe(cursor !== undefined);
        if (cursor) {
          expect(page.items).toHaveLength(limit);
          expect(decode(cursor)).toEqual({ id: page.items[limit - 1]?.id });
        }
      } while (cursor);

      expect(read).toBe(pages);
      expect(walked).toEqual(all);
    }
  });

  it('holds fifty entries to a page unless it is told, the creation last', () => {
    const model = oneFeature();
    for (let i = 0; i < 50; i += 1) {
      model.changeFeatureStage('csv-export', {
        stage: i % 2 ? 'BETA' : 'ALPHA',
      });
    }

    const first = model.listFeatureHistory('csv-export');
    const second = model.listFeatureHistory('csv-export', {
      cursor: first.nextCursor,
    });

    expect([first.items.length, first.hasMore]).toEqual([50, true]);
    expect([second.items.length, second.hasMore]).toEqual([1, false]);
    expect(second.items[0]?.stage?.from).toBeNull();
  });

  it('refuses the cursor of another Feature, of the list, and of nobody, and no other', () => {
    const model = catalog();
    for (const slug of ['csv-export', 'pdf-export']) {
      model.createFeature({
        name: slug,
        slug,
        target: { period: '2027-Q1', stage: 'GA' },
      });
    }
    const pdf = model.listFeatureHistory('pdf-export', { limit: 1 }).nextCursor;
    const list = model.listFeatures({ limit: 1 }).nextCursor;

    for (const cursor of [
      'garbage!',
      'bm90LWpzb24',
      'e30',
      encode('{"id":"00000000-0000-0000-0000-000000000000"}'),
      encode('{"id":"csv-export"}'),
      encode('{"seq":1}'),
      encode(`{"id":"${UUID}"}`),
      pdf,
      list,
    ]) {
      refused(
        () => model.listFeatureHistory('csv-export', { cursor }),
        400,
        'ListFeatureHistory.InvalidCursor',
      );
    }
    // In its own Feature's history, the same cursor reads the next page.
    const next = model.listFeatureHistory('pdf-export', { cursor: pdf });
    expect(next.items).toHaveLength(1);
    expect(next.items[0]?.stage?.from).toBeNull();
  });

  it('refuses a limit out of bounds, and a Feature that is not there', () => {
    const model = oneFeature();

    for (const limit of [0, 201, 'all']) {
      refused(
        () => model.listFeatureHistory('csv-export', { limit }),
        422,
        'UNPROCESSABLE',
      );
    }
    refused(
      () => model.listFeatureHistory('pdf-export'),
      404,
      'ListFeatureHistory.NotFound',
    );
  });

  it('gives each Feature its own history', () => {
    const model = catalog();
    model.createFeature({ name: 'a', slug: 'csv-export' });
    model.createFeature({
      name: 'b',
      slug: 'pdf-export',
      target: { period: '2027', stage: 'BETA' },
    });
    model.changeFeatureStage('csv-export', { stage: 'ALPHA' });
    model.changeFeatureStage('csv-export', { stage: 'BETA' });
    model.changeFeatureStage('pdf-export', { stage: 'GA' });

    const csv = model.listFeatureHistory('csv-export').items;
    const pdf = model.listFeatureHistory('pdf-export').items;

    expect(csv).toHaveLength(3);
    expect(csv[0]?.stage?.to).toBe('BETA');
    expect(pdf).toHaveLength(3);
    expect(pdf.map(({ kind }) => kind)).toEqual(['STAGE', 'TARGET', 'STAGE']);
    expect(pdf[0]?.stage?.to).toBe('GA');
  });
});

describe('the scope gate of the integration tests, on the wire', () => {
  const API = 'http://api.test/api';
  const send = (
    method: string,
    path: string,
    body?: unknown,
    scopes?: string[],
  ) =>
    fetch(`${API}${path}`, {
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: {
        'Content-Type': 'application/json',
        ...(scopes
          ? { Authorization: `Bearer ${sessionTokenWithScopes(scopes)}` }
          : {}),
      },
      method,
    });
  const install = (model: FeatureCatalogAppModel) =>
    server.use(
      ...createMockHandlers(
        { featureCatalog: model.serializeForMsw() },
        'off',
        () => {},
        true,
      ),
      undeclaredApiRequest,
    );
  const problem = async (response: Response) =>
    (await response.json()) as {
      code?: string;
      detail?: string;
      errors?: unknown;
    };

  it('refuses the delete of a Feature that is not there before it looks for it', async () => {
    install(oneFeature());

    const response = await send('DELETE', '/features/pdf-export', undefined, [
      'read:features',
    ]);

    expect(response.status).toBe(403);
    expect(await problem(response)).toMatchObject({
      code: 'Auth.MissingScope',
      detail: 'missing required scope: write:features',
    });
  });

  it('gives the scopes of the feature flags no reach over a Feature', async () => {
    install(oneFeature());
    const flags = ['read:feature_flags', 'write:feature_flags'];

    const refusals = await Promise.all([
      send('GET', '/features', undefined, flags),
      send('GET', '/features/csv-export', undefined, flags),
      send('GET', '/features/csv-export/history', undefined, flags),
      send('POST', '/features', { name: 'x', slug: 'pdf-export' }, flags),
      send(
        'PUT',
        '/features/csv-export',
        { name: 'x', slug: 'csv-export' },
        flags,
      ),
      send(
        'POST',
        '/features/csv-export/change-stage',
        { stage: 'ALPHA' },
        flags,
      ),
      send('DELETE', '/features/csv-export', undefined, flags),
    ]);

    expect(refusals.map(({ status }) => status)).toEqual(Array(7).fill(403));
    expect((await problem(refusals[0]!)).detail).toBe(
      'missing required scope: read:features',
    );
    expect((await problem(refusals[6]!)).detail).toBe(
      'missing required scope: write:features',
    );
  });

  it('reads a text that cannot be stored after the scope: 403 for a reader, 422 for a writer', async () => {
    install(oneFeature());
    const body = { name: `CSV${NUL}export`, slug: 'pdf-export' };
    const note = { note: `Opened${NUL}`, stage: 'ALPHA' };

    const reader = ['read:features'];
    const writer = ['write:features'];
    const [created, moved, readerCreate, readerMove] = await Promise.all([
      send('POST', '/features', body, writer),
      send('POST', '/features/csv-export/change-stage', note, writer),
      send('POST', '/features', body, reader),
      send('POST', '/features/csv-export/change-stage', note, reader),
    ]);

    expect([readerCreate!.status, readerMove!.status]).toEqual([403, 403]);
    expect(created!.status).toBe(422);
    expect(await problem(created!)).toMatchObject({
      code: 'CreateFeature.InvalidFeature',
      detail: NAME_WORDS,
    });
    expect(await problem(moved!)).toMatchObject({
      code: 'ChangeFeatureStage.InvalidNote',
      detail: NOTE_WORDS,
    });
  });

  it('refuses a tag filter that is no tag as the schema does, whatever the bytes', async () => {
    install(oneFeature());

    for (const query of [
      'tag=a%00b',
      'tag=export&tag=a%00b',
      'tag=%ff',
      'tag=Reporting',
    ]) {
      const response = await send('GET', `/features?${query}`);

      expect(response.status).toBe(422);
      expect((await problem(response)).code).toBe('UNPROCESSABLE');
    }
    expect((await send('GET', `/features?tag=${'t'.repeat(50)}`)).status).toBe(
      200,
    );
  });

  it('refuses a cursor that is none of the list, whatever list it came from', async () => {
    install(fiveEntries());
    const history = await send('GET', '/features/csv-export/history?limit=1');
    const cursor = ((await history.json()) as { nextCursor: string })
      .nextCursor;

    const response = await send('GET', `/features?cursor=${cursor}`);

    expect(response.status).toBe(400);
    expect((await problem(response)).code).toBe('ListFeatures.InvalidCursor');
  });
});
