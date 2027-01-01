import { describe, expect, it } from 'vite-plus/test';
import type { FeatureWritable } from '@/api-client';
import {
  ADA,
  TEST_USER,
  buildFeature,
  buildFeatureRecord,
  featureSeedOf,
} from '../../e2e/app/_support/fixtures';
import {
  AT,
  START,
  asBody,
  asChange,
  catalog,
  refusal,
  refused,
} from './feature-catalog-test-support';

// What the mocks standing in for the Features do when one is written: the
// rules of the handlers of api/internal/modules/features, in the order they
// check them, read off the model. The wire is read in feature-catalog-mocks.

const GA_MESSAGE =
  'Nothing records where this Feature is carried: no Release is named for it, and no change of its stage names the Release it came with.';

describe('creating a Feature', () => {
  it('declares it PLANNED unless the body names a stage, dates it with the write and opens its history', () => {
    const model = catalog();

    const planned = model.createFeature({ name: 'CSV export', slug: 'csv-export' });
    const shipped = model.createFeature({
      name: 'Audit log',
      slug: 'audit-log',
      stage: 'GA',
    });

    expect(planned).toEqual({
      createdAt: AT[0],
      createdBy: TEST_USER,
      deletable: true,
      id: 'feature-1',
      name: 'CSV export',
      slug: 'csv-export',
      stage: 'PLANNED',
      stageSince: AT[0],
      tags: [],
      updatedAt: AT[0],
      updatedBy: TEST_USER,
    });
    expect(shipped).toMatchObject({
      createdAt: AT[1],
      deletable: false,
      id: 'feature-2',
      stage: 'GA',
      stageSince: AT[1],
    });
  });

  it('writes a STAGE entry from none and, when a target is given, a TARGET entry from none, at the same instant', () => {
    const model = catalog();

    model.createFeature({
      name: 'Single sign-on',
      slug: 'single-sign-on',
      stage: 'ALPHA',
      target: { period: '2027-Q1', stage: 'GA' },
    });
    model.createFeature({ name: 'Dark mode', slug: 'dark-mode' });

    const { history } = model.snapshot();
    // Newest first: the target, which was written after the stage, comes first.
    expect(history['single-sign-on']).toEqual([
      {
        by: { id: 'user-e2e', name: 'E2E Tester' },
        id: 'feature-history-2',
        kind: 'TARGET',
        occurredAt: AT[0],
        target: { from: null, to: { period: '2027-Q1', stage: 'GA' } },
      },
      {
        by: { id: 'user-e2e', name: 'E2E Tester' },
        id: 'feature-history-1',
        kind: 'STAGE',
        occurredAt: AT[0],
        stage: { from: null, to: 'ALPHA' },
      },
    ]);
    expect(history['dark-mode']).toHaveLength(1);
  });

  it('removes duplicate tags and sorts them, and keeps an empty description as it is', () => {
    const model = catalog();

    const feature = model.createFeature({
      description: '',
      name: 'Exports',
      slug: 'exports',
      tags: ['reporting', '2027', 'export', 'reporting', 'a-b'],
    });

    expect(feature.tags).toEqual(['2027', 'a-b', 'export', 'reporting']);
    expect(feature.description).toBe('');
  });

  it('refuses a slug the organization already has, and writes nothing', () => {
    const model = catalog();
    model.createFeature({ name: 'CSV export', slug: 'csv-export' });
    const before = model.snapshot();

    const problem = refused(
      () => model.createFeature({ name: 'Another', slug: 'csv-export' }),
      409,
      'CreateFeature.SlugConflict',
    );

    expect(problem.message).toBe('a Feature with slug "csv-export" already exists');
    expect(model.snapshot()).toEqual(before);
    expect(model.now()).toBe(AT[0]);
  });

  it('takes what the contract takes: any stage and period for a target, a slug of "new", digits-only tags, a name of spaces', () => {
    const model = catalog();

    const feature = model.createFeature({
      name: '   ',
      slug: 'new',
      tags: ['2027', 'a-b'],
      target: { period: '0000', stage: 'PLANNED' },
    });

    expect(feature).toMatchObject({
      name: '   ',
      slug: 'new',
      tags: ['2027', 'a-b'],
      target: { period: '0000', stage: 'PLANNED' },
    });
    expect(
      model.createFeature({ name: 'x', slug: 'a--b' }).slug,
    ).toBe('a--b');
  });

  it('takes a null for a member it does not require as the member left out', () => {
    const model = catalog();

    const feature = model.createFeature(
      asBody({
        description: null,
        name: 'CSV export',
        slug: 'csv-export',
        stage: null,
        tags: null,
        target: null,
      }),
    );

    expect(feature).toMatchObject({ stage: 'PLANNED', tags: [] });
    expect(feature).not.toHaveProperty('description');
    expect(feature).not.toHaveProperty('target');
  });

  describe('refuses a body the schema refuses, as the API words it', () => {
    const model = catalog();
    const refusedBody = (body: unknown) => {
      const problem = refused(
        () => model.createFeature(asBody(body)),
        422,
        'UNPROCESSABLE',
      );
      expect(problem.message).toBe('validation failed');

      return problem.errors;
    };

    it('names each member at fault where it is', () => {
      expect(
        refusedBody({
          name: '',
          slug: 'A',
          stage: 'LIVE',
          tags: ['Bad', 'x'.repeat(51)],
          target: { period: '2027-13', stage: 'GA' },
        }),
      ).toEqual([
        { location: 'body.name', message: 'expected length >= 1', value: '' },
        { location: 'body.slug', message: 'expected length >= 2', value: 'A' },
        {
          location: 'body.slug',
          message:
            'expected string to match pattern ^[a-z0-9][a-z0-9-]*[a-z0-9]$',
          value: 'A',
        },
        {
          location: 'body.stage',
          message:
            'expected value to be one of "PLANNED, ALPHA, BETA, GA, DEPRECATED, ARCHIVED"',
          value: 'LIVE',
        },
        {
          location: 'body.tags[0]',
          message:
            'expected string to match pattern ^[a-z0-9]+(-[a-z0-9]+)*$',
          value: 'Bad',
        },
        {
          location: 'body.tags[1]',
          message: 'expected length <= 50',
          value: 'x'.repeat(51),
        },
        {
          location: 'body.target.period',
          message:
            'expected string to match pattern ^[0-9]{4}(-Q[1-4]|-H[12]|-(0[1-9]|1[0-2]))?$',
          value: '2027-13',
        },
      ]);
    });

    it('names a member that is missing at its parent, which it echoes', () => {
      expect(refusedBody({ target: {} })).toEqual([
        {
          location: 'body',
          message: 'expected required property name to be present',
          value: { target: {} },
        },
        {
          location: 'body',
          message: 'expected required property slug to be present',
          value: { target: {} },
        },
        {
          location: 'body.target',
          message: 'expected required property period to be present',
          value: {},
        },
        {
          location: 'body.target',
          message: 'expected required property stage to be present',
          value: {},
        },
      ]);
    });

    it('counts the tags as sent: more than twenty are refused although duplicates', () => {
      const tags = Array.from({ length: 21 }, () => 'same');

      expect(refusedBody({ name: 'x', slug: 'xx', tags })).toEqual([
        {
          location: 'body.tags',
          message: 'expected array length <= 20',
          value: tags,
        },
      ]);
    });

    it('refuses a member the schema does not have, and takes the ones the server writes', () => {
      const body = { name: 'x', slug: 'xx', who: 'me' };

      expect(refusedBody(body)).toEqual([
        { location: 'body.who', message: 'unexpected property', value: body },
      ]);
      expect(
        model.createFeature(
          asBody({ deletable: false, id: 'x', name: 'x', slug: 'yy' }),
        ).id,
      ).toBe('feature-1');
    });

    it('takes the authors a round trip sends back, and names the session as both', () => {
      const created = model.createFeature(
        asBody({ createdBy: ADA, name: 'x', slug: 'by-ada', updatedBy: ADA }),
      );

      expect(created).toMatchObject({ createdBy: TEST_USER, updatedBy: TEST_USER });
      expect(refusedBody({ createdBy: 'ada', name: 'x', slug: 'zz' })).toEqual([
        { location: 'body.createdBy', message: 'expected object', value: 'ada' },
      ]);
    });

    it('refuses a member the target does not have, where it is', () => {
      const target = { extra: 1, period: '2027', stage: 'GA' };

      expect(refusedBody({ name: 'x', slug: 'xx', target })).toEqual([
        {
          location: 'body.target.extra',
          message: 'unexpected property',
          value: target,
        },
      ]);
    });

    it('holds the members the server writes to their types when the body carries them', () => {
      expect(
        refusedBody({
          createdAt: 'x',
          deletable: 'no',
          id: 5,
          name: 'x',
          slug: 'xx',
          stageSince: '2026-01-01',
          updatedAt: null,
        }),
      ).toEqual([
        {
          location: 'body.createdAt',
          message: 'expected string to be RFC 3339 date-time',
          value: 'x',
        },
        { location: 'body.deletable', message: 'expected boolean', value: 'no' },
        { location: 'body.id', message: 'expected string', value: 5 },
        {
          location: 'body.stageSince',
          message: 'expected string to be RFC 3339 date-time',
          value: '2026-01-01',
        },
        { location: 'body.updatedAt', message: 'expected string', value: null },
      ]);
      // A Feature read and sent back is taken, with any offset an instant is written in.
      expect(
        model.createFeature(
          asBody({
            createdAt: '2026-01-01T10:00:00+02:00',
            deletable: true,
            id: 'f',
            name: 'x',
            slug: 'zz',
            stageSince: '2026-01-01T08:00:00.000Z',
            updatedAt: '2026-01-01T08:00:00Z',
          }),
        ).slug,
      ).toBe('zz');
    });

    it('says a value that is not a string is not one, before it says it is not one of the stages', () => {
      expect(refusedBody({ name: 'x', slug: 'xx', stage: 5 })).toEqual([
        { location: 'body.stage', message: 'expected string', value: 5 },
      ]);
      expect(
        refusedBody({
          name: 'x',
          slug: 'xx',
          target: { period: '2027', stage: null },
        }),
      ).toEqual([
        { location: 'body.target.stage', message: 'expected string', value: null },
      ]);
      expect(refusedBody({ name: 'x', slug: 'xx', stage: 'LIVE' })).toEqual([
        {
          location: 'body.stage',
          message:
            'expected value to be one of "PLANNED, ALPHA, BETA, GA, DEPRECATED, ARCHIVED"',
          value: 'LIVE',
        },
      ]);
    });

    it('is checked before the slug is looked up', () => {
      model.createFeature({ name: 'x', slug: 'taken' });

      expect(refusedBody({ name: '', slug: 'taken' })).toHaveLength(1);
    });
  });
});

describe('updating a Feature', () => {
  const told = () =>
    buildFeatureRecord({
      description: 'Export any list as a file.',
      name: 'CSV export',
      slug: 'csv-export',
      steps: [
        { at: '2026-01-12T09:00:00.000Z', stage: [null, 'PLANNED'] },
        {
          at: '2026-01-12T09:00:00.000Z',
          target: [null, { period: '2026-Q2', stage: 'BETA' }],
        },
      ],
      tags: ['export', 'reporting'],
    });
  const seeded = () => catalog(featureSeedOf([told()]));
  const same: FeatureWritable = {
    description: 'Export any list as a file.',
    name: 'CSV export',
    slug: 'csv-export',
    tags: ['export', 'reporting'],
    target: { period: '2026-Q2', stage: 'BETA' },
  };

  it('replaces what it carries: a member the body omits is cleared', () => {
    const model = seeded();

    const feature = model.updateFeature('csv-export', {
      name: 'CSV exports',
      slug: 'csv-export',
    });

    expect(feature).toMatchObject({ name: 'CSV exports', tags: [], updatedAt: AT[0] });
    expect(feature).not.toHaveProperty('description');
    expect(feature).not.toHaveProperty('target');
  });

  it('writes nothing, and moves nothing, when the body changes nothing', () => {
    const model = seeded();
    const before = model.snapshot();

    const feature = model.updateFeature('csv-export', {
      ...same,
      // The tags in another order, with a duplicate, and the stored stage.
      stage: 'PLANNED',
      tags: ['reporting', 'export', 'export'],
    });

    expect(feature).toEqual(before.features[0]);
    expect(model.snapshot()).toEqual(before);
    expect(model.now()).toBe(START);
  });

  it('reads an empty description and an absent one as two things', () => {
    const model = seeded();
    model.updateFeature('csv-export', { ...same, description: '' });
    const before = model.snapshot();

    model.updateFeature('csv-export', { ...same, description: '' });
    expect(model.snapshot()).toEqual(before);

    const cleared = model.updateFeature('csv-export', {
      name: same.name,
      slug: same.slug,
      tags: [...(same.tags ?? [])],
      target: same.target && { ...same.target },
    });
    expect(cleared).not.toHaveProperty('description');
    expect(cleared.updatedAt).not.toBe(before.features[0]?.updatedAt);
  });

  it('names the session as who last changed it, and keeps who created it', () => {
    const model = catalog(
      featureSeedOf([
        buildFeatureRecord({
          by: ADA,
          name: 'CSV export',
          slug: 'csv-export',
          steps: [{ at: '2026-01-12T09:00:00.000Z', stage: [null, 'PLANNED'] }],
        }),
      ]),
    );

    const feature = model.updateFeature('csv-export', { ...same, target: undefined });

    expect(feature).toMatchObject({ createdBy: ADA, updatedBy: TEST_USER });
    expect(model.getFeature('csv-export')).toMatchObject({
      createdBy: ADA,
      updatedBy: TEST_USER,
    });
  });

  it('records no entry for a change of name, description or tags, and dates the Feature with the write', () => {
    const model = seeded();
    const before = model.getFeature('csv-export');

    const feature = model.updateFeature('csv-export', {
      ...same,
      description: 'Changed',
      name: 'CSV file export',
      tags: ['b', 'a'],
    });

    expect(feature).toMatchObject({
      description: 'Changed',
      name: 'CSV file export',
      tags: ['a', 'b'],
      updatedAt: AT[0],
    });
    // The write dates the Feature, and nothing else about when it came to be what it is.
    expect(feature).toMatchObject({
      createdAt: before.createdAt,
      id: before.id,
      stage: before.stage,
      stageSince: before.stageSince,
    });
    expect(model.snapshot().history['csv-export']).toHaveLength(2);
  });

  it('records one TARGET entry for a target set, moved or removed, and none for the rest', () => {
    const model = catalog(
      featureSeedOf([
        buildFeatureRecord({
          name: 'Dark mode',
          slug: 'dark-mode',
          steps: [{ at: '2026-01-12T09:00:00.000Z', stage: [null, 'PLANNED'] }],
        }),
      ]),
    );
    const base = { name: 'Dark mode', slug: 'dark-mode' };
    const target = (period: string) => ({ period, stage: 'GA' as const });

    const written = [
      model.updateFeature('dark-mode', { ...base, target: target('2026-Q3') }),
      model.updateFeature('dark-mode', { ...base, target: target('2026-Q4') }),
      model.updateFeature('dark-mode', base),
    ];

    expect(
      model
        .snapshot()
        .history['dark-mode']?.filter((entry) => entry.kind === 'TARGET')
        .map((entry) => entry.target)
        .reverse(),
    ).toEqual([
      { from: null, to: target('2026-Q3') },
      { from: target('2026-Q3'), to: target('2026-Q4') },
      { from: target('2026-Q4'), to: null },
    ]);
    const [entry] = model.snapshot().history['dark-mode'] ?? [];
    expect(entry).toMatchObject({ kind: 'TARGET', occurredAt: AT[2] });
    // A change of target alone dates the Feature with its entry, and leaves its stage's date.
    expect(written.map(({ updatedAt }) => updatedAt)).toEqual([
      AT[0],
      AT[1],
      AT[2],
    ]);
    expect(
      model
        .snapshot()
        .history['dark-mode']?.filter((kept) => kept.kind === 'TARGET')
        .map(({ occurredAt }) => occurredAt)
        .reverse(),
    ).toEqual([AT[0], AT[1], AT[2]]);
    expect(written.map(({ stageSince }) => stageSince)).toEqual(
      Array(3).fill('2026-01-12T09:00:00.000Z'),
    );
  });

  it('refuses another slug, and another stage than the one it has', () => {
    const model = seeded();

    const immutable = refused(
      () => model.updateFeature('csv-export', { ...same, slug: 'csv-exports' }),
      422,
      'UpdateFeature.ImmutableSlug',
    );
    expect(immutable.message).toBe("a Feature's slug is immutable");
    const problem = refused(
      () => model.updateFeature('csv-export', { ...same, stage: 'GA' }),
      422,
      'UpdateFeature.StageNotSettable',
    );
    expect(problem.message).toBe(
      'Feature "csv-export" is PLANNED: its stage changes only through changeFeatureStage',
    );
  });

  it('checks the schema, then the Feature, then the slug, then the stage', () => {
    const model = seeded();

    // The schema is read before anything is looked up.
    refused(
      () => model.updateFeature('ghost', asBody({ name: '', slug: 'ghost' })),
      422,
      'UNPROCESSABLE',
    );
    // A Feature that is not there is 404, whatever the body says of slug and stage.
    refused(
      () =>
        model.updateFeature('ghost', { ...same, slug: 'other', stage: 'GA' }),
      404,
      'UpdateFeature.NotFound',
    );
    // The slug is checked before the stage.
    refused(
      () =>
        model.updateFeature('csv-export', {
          ...same,
          slug: 'other',
          stage: 'GA',
        }),
      422,
      'UpdateFeature.ImmutableSlug',
    );
  });

  it('answers 404 for a Feature it does not have, in the words of the API', () => {
    const problem = refused(
      () => seeded().updateFeature('ghost', same),
      404,
      'UpdateFeature.NotFound',
    );

    expect(problem.message).toBe('Feature "ghost" not found');
  });
});

describe('deleting a Feature', () => {
  const left = () =>
    buildFeatureRecord({
      name: 'Dark mode',
      slug: 'dark-mode',
      steps: [
        { at: '2026-01-05T09:00:00.000Z', stage: [null, 'PLANNED'] },
        { at: '2026-01-27T11:00:00.000Z', stage: ['PLANNED', 'ALPHA'] },
        { at: '2026-02-24T15:00:00.000Z', stage: ['ALPHA', 'PLANNED'] },
      ],
    });
  const never = () =>
    buildFeatureRecord({
      name: 'Saved views',
      slug: 'saved-views',
      steps: [{ at: '2026-03-10T09:00:00.000Z', stage: [null, 'PLANNED'] }],
    });

  it('deletes one that never left PLANNED, with its history, and frees its slug', () => {
    const model = catalog(featureSeedOf([never()]));
    expect(model.getFeature('saved-views').deletable).toBe(true);

    model.deleteFeature('saved-views');

    refused(() => model.getFeature('saved-views'), 404, 'GetFeature.NotFound');
    refused(
      () => model.listFeatureHistory('saved-views'),
      404,
      'ListFeatureHistory.NotFound',
    );
    expect(model.snapshot().history).toEqual({});
    model.createFeature({ name: 'Saved views', slug: 'saved-views' });
    expect(model.snapshot().history['saved-views']).toHaveLength(1);
  });

  it('refuses one that ever left PLANNED, even if it came back, and one created elsewhere than at PLANNED', () => {
    const model = catalog(featureSeedOf([left()]));
    model.createFeature({ name: 'Audit log', slug: 'audit-log', stage: 'GA' });

    expect(model.getFeature('dark-mode')).toMatchObject({
      deletable: false,
      stage: 'PLANNED',
    });
    const problem = refused(
      () => model.deleteFeature('dark-mode'),
      409,
      'DeleteFeature.LeftPlanned',
    );
    expect(problem.message).toBe(
      'Feature "dark-mode" has left PLANNED: it is history and cannot be deleted; archive it instead by changing its stage to ARCHIVED',
    );
    refused(() => model.deleteFeature('audit-log'), 409, 'DeleteFeature.LeftPlanned');
  });

  it('is decided by the history as it stands: a change of stage makes it final', () => {
    const model = catalog(featureSeedOf([never()]));

    model.changeFeatureStage('saved-views', { stage: 'ALPHA' });
    model.changeFeatureStage('saved-views', { stage: 'PLANNED' });

    expect(model.getFeature('saved-views').deletable).toBe(false);
    refused(() => model.deleteFeature('saved-views'), 409, 'DeleteFeature.LeftPlanned');
  });

  it('archives instead: a move to ARCHIVED is not refused', () => {
    const model = catalog(featureSeedOf([left()]));

    const { feature } = model.changeFeatureStage('dark-mode', { stage: 'ARCHIVED' });

    expect(feature.stage).toBe('ARCHIVED');
  });

  it('answers 404 for a Feature it does not have', () => {
    const problem = refused(
      () => catalog().deleteFeature('ghost'),
      404,
      'DeleteFeature.NotFound',
    );

    expect(problem.message).toBe('Feature "ghost" not found');
  });
});

describe('changing the stage of a Feature', () => {
  const seeded = () =>
    catalog(
      featureSeedOf([
        buildFeatureRecord({
          name: 'CSV export',
          slug: 'csv-export',
          steps: [
            { at: '2026-01-12T09:00:00.000Z', stage: [null, 'PLANNED'] },
            {
              at: '2026-01-12T09:00:00.000Z',
              target: [null, { period: '2026-Q2', stage: 'BETA' }],
            },
          ],
        }),
      ]),
    );

  it('records one STAGE entry with the note and a copy of the Release, dates the stage with it and leaves the target', () => {
    const model = seeded();

    const { feature, warnings } = model.changeFeatureStage('csv-export', {
      note: '  Opened to every customer. ',
      releaseSlug: 'release-1-4-0',
      stage: 'GA',
    });

    expect(warnings).toEqual([]);
    expect(feature).toMatchObject({
      deletable: false,
      stage: 'GA',
      stageSince: AT[0],
      target: { period: '2026-Q2', stage: 'BETA' },
      updatedAt: AT[0],
    });
    const [entry, ...rest] = model.snapshot().history['csv-export'] ?? [];
    expect(rest).toHaveLength(2);
    expect(entry).toEqual({
      by: { id: 'user-e2e', name: 'E2E Tester' },
      id: 'feature-history-1',
      kind: 'STAGE',
      note: '  Opened to every customer. ',
      occurredAt: AT[0],
      stage: {
        from: 'PLANNED',
        release: { id: 'release-1', slug: 'release-1-4-0', version: 'v1.4.0' },
        to: 'GA',
      },
    });
  });

  it('names the session as who last changed the Feature, and keeps who created it', () => {
    const model = catalog(
      featureSeedOf([
        buildFeatureRecord({
          by: ADA,
          name: 'CSV export',
          slug: 'csv-export',
          steps: [{ at: '2026-01-12T09:00:00.000Z', stage: [null, 'PLANNED'] }],
        }),
      ]),
    );

    const { feature } = model.changeFeatureStage('csv-export', { stage: 'ALPHA' });

    expect(feature).toMatchObject({ createdBy: ADA, updatedBy: TEST_USER });
  });

  it('records a change that names no note and no Release with neither, whether they are left out or null', () => {
    const model = seeded();

    model.changeFeatureStage('csv-export', { stage: 'ALPHA' });
    model.changeFeatureStage(
      'csv-export',
      asChange({ note: null, releaseSlug: null, stage: 'BETA' }),
    );

    const [beta, alpha] = model.snapshot().history['csv-export'] ?? [];
    expect(alpha).toEqual({
      by: { id: 'user-e2e', name: 'E2E Tester' },
      id: 'feature-history-1',
      kind: 'STAGE',
      occurredAt: AT[0],
      stage: { from: 'PLANNED', to: 'ALPHA' },
    });
    expect(beta).toEqual({
      by: { id: 'user-e2e', name: 'E2E Tester' },
      id: 'feature-history-2',
      kind: 'STAGE',
      occurredAt: AT[1],
      stage: { from: 'ALPHA', to: 'BETA' },
    });
  });

  it('moves to any other stage: back, over several, and out of ARCHIVED', () => {
    const model = seeded();

    for (const stage of ['GA', 'PLANNED', 'ARCHIVED', 'ALPHA'] as const) {
      expect(model.changeFeatureStage('csv-export', { stage }).feature.stage).toBe(stage);
    }
  });

  it('refuses the stage it is at', () => {
    const problem = refused(
      () => seeded().changeFeatureStage('csv-export', { stage: 'PLANNED' }),
      409,
      'ChangeFeatureStage.AlreadyInStage',
    );

    expect(problem.message).toBe('Feature "csv-export" is already PLANNED');
  });

  it('refuses a Release the organization does not have', () => {
    const model = seeded();
    const before = model.snapshot();

    const problem = refused(
      () =>
        model.changeFeatureStage('csv-export', {
          releaseSlug: 'release-9-9-9',
          stage: 'GA',
        }),
      404,
      'ChangeFeatureStage.ReleaseNotFound',
    );

    expect(problem.message).toBe('Release "release-9-9-9" not found');
    expect(model.snapshot()).toEqual(before);
  });

  describe('refuses a note that is not 1 to 500 characters and not blank', () => {
    it('with the code of the operation, and the note at fault, when the schema refuses it', () => {
      const model = seeded();

      for (const [note, message] of [
        ['', 'expected length >= 1'],
        ['x'.repeat(501), 'expected length <= 500'],
      ] as const) {
        const problem = refused(
          () => model.changeFeatureStage('csv-export', { note, stage: 'GA' }),
          422,
          'ChangeFeatureStage.InvalidNote',
        );
        expect(problem.errors).toEqual([{ location: 'body.note', message, value: note }]);
      }
    });

    it('with the code of the operation alone when it is only spaces, which the schema lets through', () => {
      const problem = refused(
        () => seeded().changeFeatureStage('csv-export', { note: ' \n ', stage: 'GA' }),
        422,
        'ChangeFeatureStage.InvalidNote',
      );

      expect(problem.message).toBe(
        'a note is 1 to 500 characters of valid UTF-8, not blank, without a NUL character',
      );
      expect(problem.errors).toBeUndefined();
    });

    it('and takes 500 characters', () => {
      const note = 'x'.repeat(500);

      expect(
        seeded().changeFeatureStage('csv-export', { note, stage: 'GA' }).feature.stage,
      ).toBe('GA');
    });
  });

  it('refuses what the schema refuses with the generic code, and the note alone with its own', () => {
    const model = seeded();

    expect(
      refused(
        () => model.changeFeatureStage('csv-export', asChange({ stage: 'LIVE' })),
        422,
        'UNPROCESSABLE',
      ).errors,
    ).toEqual([
      {
        location: 'body.stage',
        message:
          'expected value to be one of "PLANNED, ALPHA, BETA, GA, DEPRECATED, ARCHIVED"',
        value: 'LIVE',
      },
    ]);
    refused(
      () => model.changeFeatureStage('csv-export', asChange({ releaseSlug: 'A', stage: 'GA' })),
      422,
      'UNPROCESSABLE',
    );
    refused(
      () => model.changeFeatureStage('csv-export', asChange({ stage: 'GA', who: 1 })),
      422,
      'UNPROCESSABLE',
    );
  });

  it('checks the schema, then the note, then the Feature, then the stage, then the Release', () => {
    const model = seeded();

    // A bad note on a Feature that is not there is the note's.
    refused(
      () => model.changeFeatureStage('ghost', { note: ' ', stage: 'GA' }),
      422,
      'ChangeFeatureStage.InvalidNote',
    );
    refused(
      () => model.changeFeatureStage('ghost', { stage: 'GA' }),
      404,
      'ChangeFeatureStage.NotFound',
    );
    // A blank note on the stage it is at is the note's, not the stage's.
    refused(
      () => model.changeFeatureStage('csv-export', { note: ' ', stage: 'PLANNED' }),
      422,
      'ChangeFeatureStage.InvalidNote',
    );
    // The stage it is at is refused before a Release that is not there.
    refused(
      () =>
        model.changeFeatureStage('csv-export', {
          releaseSlug: 'release-9-9-9',
          stage: 'PLANNED',
        }),
      409,
      'ChangeFeatureStage.AlreadyInStage',
    );
  });

  describe('warns, once, of a move to GA that says nowhere what carries the Feature', () => {
    it('with the sentence of the API, as an array that is never absent', () => {
      const model = seeded();

      const { warnings } = model.changeFeatureStage('csv-export', { stage: 'GA' });
      expect(warnings).toEqual([{ code: 'GA_WITHOUT_CARRIER', message: GA_MESSAGE }]);

      // Nothing records it: the same move again, from elsewhere, warns again.
      model.changeFeatureStage('csv-export', { stage: 'BETA' });
      expect(model.changeFeatureStage('csv-export', { stage: 'GA' }).warnings).toHaveLength(1);
      expect(
        model.changeFeatureStage('csv-export', { stage: 'DEPRECATED' }).warnings,
      ).toEqual([]);
    });

    it('unless this change names a Release', () => {
      expect(
        seeded().changeFeatureStage('csv-export', {
          releaseSlug: 'release-1-5-0',
          stage: 'GA',
        }).warnings,
      ).toEqual([]);
    });

    it('unless an earlier change of stage named one, even one deleted since', () => {
      const model = seeded();
      model.changeFeatureStage('csv-export', {
        releaseSlug: 'release-1-4-0',
        stage: 'ALPHA',
      });
      model.deleteRelease('release-1-4-0');

      expect(model.changeFeatureStage('csv-export', { stage: 'GA' }).warnings).toEqual([]);
    });

    it('and only for GA', () => {
      expect(
        seeded().changeFeatureStage('csv-export', { stage: 'BETA' }).warnings,
      ).toEqual([]);
    });
  });

  it('answers 404 for a Feature it does not have', () => {
    const problem = refused(
      () => catalog().changeFeatureStage('ghost', { stage: 'GA' }),
      404,
      'ChangeFeatureStage.NotFound',
    );

    expect(problem.message).toBe('Feature "ghost" not found');
  });
});

describe('what a Feature is when it is read back', () => {
  it('answers 404 for one it does not have, in the words of the API', () => {
    const problem = refused(
      () => catalog().getFeature('ghost'),
      404,
      'GetFeature.NotFound',
    );

    expect(problem.message).toBe('Feature "ghost" not found');
  });

  it('is what the body of a create gave it, as the API serves a Feature that was never edited', () => {
    const model = catalog();
    const created = model.createFeature({
      description: 'Pin charts.',
      name: 'Widgets',
      slug: 'widgets',
      tags: ['b', 'a'],
    });

    expect(model.getFeature('widgets')).toEqual(created);
    expect(model.listFeatures().items).toEqual([created]);
    expect(buildFeature({ name: 'x', slug: 'xx' })).toMatchObject({ deletable: true });
  });

  it('is told apart from a call that was refused: nothing moved, nothing was written', () => {
    const model = catalog();
    model.createFeature({ name: 'x', slug: 'xx' });
    const before = model.snapshot();

    refusal(() => model.createFeature({ name: 'y', slug: 'xx' }));
    refusal(() => model.updateFeature('xx', { name: 'y', slug: 'zz' }));
    refusal(() => model.changeFeatureStage('xx', { stage: 'PLANNED' }));
    refusal(() => model.deleteFeature('ghost'));

    expect(model.snapshot()).toEqual(before);
  });
});
