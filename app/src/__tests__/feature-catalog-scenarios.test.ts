import { describe, expect, it } from 'vite-plus/test';
import {
  createEmptyFeatureCatalogModel,
  createFeatureCatalogModel,
  createLongHistoryFeatureCatalogModel,
  createManyFeaturesCatalogModel,
} from '../../e2e/app/feature-catalog/feature-catalog.scenarios';
import { FEATURES } from '../../e2e/app/feature-catalog/feature-catalog.world';

// The Features of the scenarios of the pack, each there for a case a screen has
// to draw: this says which, so that a spec can rely on it.

const world = () => createFeatureCatalogModel().snapshot();
const feature = (key: keyof typeof FEATURES) => {
  const found = world().features.find(
    ({ slug }) => slug === FEATURES[key].slug,
  );
  if (!found) {
    throw new Error(`The default scenario has no ${FEATURES[key].slug}`);
  }

  return found;
};
const history = (key: keyof typeof FEATURES) =>
  world().history[FEATURES[key].slug] ?? [];

describe('the default scenario of the Features', () => {
  it('holds eleven Features, newest first, at every stage', () => {
    const { features } = world();

    expect(features.map(({ slug }) => slug)).toEqual([
      'scheduled-reports',
      'saved-views',
      'dashboard-widgets',
      'ai-summaries',
      'csv-export',
      'dark-mode',
      'single-sign-on',
      'slack-digest',
      'audit-log',
      'role-based-access-control',
      'legacy-xml-export',
    ]);
    expect(new Set(features.map(({ stage }) => stage))).toEqual(
      new Set(['PLANNED', 'ALPHA', 'BETA', 'GA', 'DEPRECATED', 'ARCHIVED']),
    );
  });

  it('has two Features that can be deleted, which never left PLANNED, and one of them has a target', () => {
    const deletable = world().features.filter((item) => item.deletable);

    expect(deletable.map(({ slug }) => slug)).toEqual([
      'scheduled-reports',
      'saved-views',
    ]);
    expect(feature('neverLeftPlannedWithTarget')).toMatchObject({
      stage: 'PLANNED',
      target: { period: '2026-05', stage: 'ALPHA' },
    });
    expect(feature('noDescriptionNoTag')).not.toHaveProperty('description');
    expect(feature('noDescriptionNoTag').tags).toEqual([]);
    expect(feature('noDescriptionNoTag')).not.toHaveProperty('target');
  });

  it('has one created at GA with one entry, one back at PLANNED after ALPHA, which are not deletable', () => {
    expect(history('createdAtGa')).toHaveLength(1);
    expect(feature('createdAtGa')).toMatchObject({ deletable: false, stage: 'GA' });
    expect(feature('backToPlanned')).toMatchObject({
      deletable: false,
      stage: 'PLANNED',
    });
    expect(
      history('backToPlanned').map((entry) => entry.stage?.to).reverse(),
    ).toEqual(['PLANNED', 'ALPHA', 'PLANNED']);
  });

  it('has a target postponed twice for the same stage, then brought forward, and one that changed stage', () => {
    const moves = history('targetPostponedTwice')
      .filter((entry) => entry.kind === 'TARGET')
      .map((entry) => entry.target)
      .reverse();

    expect(moves.map((move) => [move?.from?.period ?? null, move?.to?.period])).toEqual([
      [null, '2026-Q1'],
      ['2026-Q1', '2026-Q2'],
      ['2026-Q2', '2026-Q3'],
      ['2026-Q3', '2026-Q2'],
    ]);
    expect(new Set(moves.map((move) => move?.to?.stage))).toEqual(new Set(['GA']));
    expect(feature('targetPostponedTwice').target).toEqual({
      period: '2026-Q2',
      stage: 'GA',
    });
    expect(history('targetChangedStage')[0]?.target).toEqual({
      from: { period: '2026-Q2', stage: 'BETA' },
      to: { period: '2027', stage: 'GA' },
    });
  });

  it('has one that reached GA with a Release, one that came with a Release at ALPHA, and one whose Release was deleted', () => {
    const releaseOf = (key: keyof typeof FEATURES) =>
      history(key)
        .filter((entry) => entry.stage?.release)
        .map((entry) => [entry.stage?.to, entry.stage?.release]);

    expect(releaseOf('gaWithRelease')).toEqual([
      ['GA', { id: 'release-1-3-0', slug: 'release-1-3-0', version: 'v1.3.0' }],
    ]);
    expect(releaseOf('targetChangedStage')).toEqual([
      [
        'ALPHA',
        { id: 'release-1-5-0-rc1', slug: 'release-1-5-0-rc1', version: 'v1.5.0-rc1' },
      ],
    ]);
    expect(releaseOf('archivedWithDeletedRelease')).toEqual([
      ['GA', { id: null, slug: 'release-1-2-0', version: 'v1.2.0' }],
    ]);
    expect(feature('archivedWithDeletedRelease').stage).toBe('ARCHIVED');
  });

  it('has one with a name of 97 characters and twenty tags, and one with an entry of a Release named as carrying it', () => {
    const long = feature('longNameAndTwentyTags');

    expect(long.name).toHaveLength(97);
    expect(long.tags).toHaveLength(20);
    expect(history('carriedEntry')[0]).toMatchObject({ kind: 'CARRIED' });
    expect(history('carriedEntry')[0]?.carried).toEqual({
      action: 'LINKED',
      release: { id: 'release-1-4-0', slug: 'release-1-4-0', version: 'v1.4.0' },
    });
    expect(history('carriedEntry')[0]).not.toHaveProperty('stage');
    expect(history('carriedEntry')[0]).not.toHaveProperty('target');
  });

  it('knows the Releases of the release management scenarios, and serves a write as one of its two people', () => {
    const model = createFeatureCatalogModel();

    expect(model.snapshot().releases.map(({ version }) => version)).toEqual([
      'v1.3.0',
      'v1.4.0',
      'v1.5.0-rc1',
      'v1.6.0',
    ]);
    expect(
      model.changeFeatureStage('saved-views', { stage: 'ALPHA' }),
    ).toMatchObject({ feature: { stageSince: '2026-03-26T09:01:00.000Z' } });
    expect(model.snapshot().history['saved-views']?.[0]?.by).toEqual({
      id: 'user-e2e',
      name: 'E2E Tester',
    });
  });
});

describe('the other scenarios of the Features', () => {
  it('has none in the empty one, which knows the Releases all the same', () => {
    const model = createEmptyFeatureCatalogModel();

    expect(model.listFeatures()).toEqual({ hasMore: false, items: [] });
    expect(model.snapshot().releases).toHaveLength(4);
  });

  it('has a Feature of 125 entries in the one of the long history', () => {
    const model = createLongHistoryFeatureCatalogModel();

    expect(model.listFeatures().items.map(({ slug }) => slug)).toEqual([
      'report-builder',
    ]);
    expect(model.snapshot().history['report-builder']).toHaveLength(125);
    expect(model.getFeature('report-builder')).toMatchObject({
      deletable: false,
      stage: 'GA',
    });
  });

  it('has 230 Features, with ties on the date of creation, in the one of the many', () => {
    const { features } = createManyFeaturesCatalogModel().snapshot();

    expect(features).toHaveLength(230);
    expect(new Set(features.map(({ slug }) => slug)).size).toBe(230);
    expect(
      new Set(features.map(({ createdAt }) => createdAt)).size,
    ).toBeLessThan(230);
    expect(new Set(features.map(({ stage }) => stage)).size).toBe(6);
  });
});
