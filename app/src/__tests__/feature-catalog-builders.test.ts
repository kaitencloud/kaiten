import { describe, expect, it } from 'vite-plus/test';
import {
  buildFeature,
  buildFeatureHistoryEntry,
  buildFeatureRecord,
  featureSeedOf,
} from '../../e2e/app/_support/fixtures';
import { FeatureCatalogAppModel } from '../../e2e/app/_support/model/feature-catalog-app-model';

// The builders of the Features and of their history, which the scenarios, the dev world
// and the stories are told with.

describe('buildFeature', () => {
  it('builds a PLANNED Feature that can be deleted, from a name and a slug', () => {
    expect(buildFeature({ name: 'CSV export', slug: 'csv-export' })).toEqual({
      createdAt: '2026-03-01T09:00:00.000Z',
      createdBy: { id: 'user-e2e', name: 'E2E Tester' },
      deletable: true,
      id: 'feature-csv-export',
      name: 'CSV export',
      slug: 'csv-export',
      stage: 'PLANNED',
      stageSince: '2026-03-01T09:00:00.000Z',
      tags: [],
      updatedAt: '2026-03-01T09:00:00.000Z',
      updatedBy: { id: 'user-e2e', name: 'E2E Tester' },
    });
  });

  it('cannot be deleted at any other stage unless it says so, dates its stage from its creation, and leaves out what it has not', () => {
    const feature = buildFeature({
      createdAt: '2026-01-01T00:00:00.000Z',
      name: 'A',
      slug: 'aa',
      stage: 'GA',
    });

    expect(feature).toMatchObject({
      deletable: false,
      stageSince: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    expect(feature).not.toHaveProperty('description');
    expect(feature).not.toHaveProperty('target');
    expect(
      buildFeature({ deletable: false, name: 'A', slug: 'aa' }).deletable,
    ).toBe(false);
  });
});

describe('buildFeatureHistoryEntry', () => {
  it('is a STAGE entry with a stage, a TARGET entry with a target, by the test user', () => {
    const stage = buildFeatureHistoryEntry({
      id: 'e1',
      note: 'Opened.',
      stage: { from: null, to: 'ALPHA' },
    });
    const target = buildFeatureHistoryEntry({
      id: 'e2',
      target: { from: null, to: { period: '2027', stage: 'GA' } },
    });

    expect(stage).toMatchObject({
      by: { id: 'user-e2e', name: 'E2E Tester' },
      kind: 'STAGE',
      note: 'Opened.',
    });
    expect(target.kind).toBe('TARGET');
    expect(target).not.toHaveProperty('note');
    expect(target).not.toHaveProperty('stage');
  });

  it('is a CARRIED entry with a fact about a Release', () => {
    const entry = buildFeatureHistoryEntry({
      carried: {
        action: 'LINKED',
        release: { id: 'release-1', slug: 'release-1', version: 'v1' },
      },
      id: 'e5',
    });

    expect(entry.kind).toBe('CARRIED');
    expect(entry).not.toHaveProperty('stage');
  });

  it('is of the kind it is told when it has neither, and refuses to guess one', () => {
    expect(buildFeatureHistoryEntry({ id: 'e3', kind: 'CARRIED' }).kind).toBe(
      'CARRIED',
    );
    expect(() => buildFeatureHistoryEntry({ id: 'e4' })).toThrow(
      /needs its kind/,
    );
  });
});

describe('buildFeatureRecord', () => {
  const steps = [
    { at: '2026-01-01T09:00:00.000Z', stage: [null, 'PLANNED'] },
    {
      at: '2026-01-01T09:00:00.000Z',
      target: [null, { period: '2027', stage: 'GA' }],
    },
    { at: '2026-02-01T09:00:00.000Z', stage: ['PLANNED', 'ALPHA'] },
  ] as const;
  const told = () =>
    buildFeatureRecord({
      name: 'A',
      slug: 'aa',
      steps: steps.map((step) => ({ ...step })) as never,
    });

  it('is the Feature its journal leaves, created at its first step, at the stage and with the target its last steps leave', () => {
    const { feature, history } = told();

    expect(history.map(({ id, kind }) => [id, kind])).toEqual([
      ['aa-entry-1', 'STAGE'],
      ['aa-entry-2', 'TARGET'],
      ['aa-entry-3', 'STAGE'],
    ]);
    expect(feature).toMatchObject({
      createdAt: '2026-01-01T09:00:00.000Z',
      deletable: false,
      stage: 'ALPHA',
      stageSince: '2026-02-01T09:00:00.000Z',
      target: { period: '2027', stage: 'GA' },
      updatedAt: '2026-02-01T09:00:00.000Z',
    });
  });

  it('is deletable while no step left PLANNED, is edited when it says so, and has no target a step removed', () => {
    const { feature } = buildFeatureRecord({
      name: 'A',
      slug: 'aa',
      steps: [
        { at: '2026-01-01T09:00:00.000Z', stage: [null, 'PLANNED'] },
        {
          at: '2026-01-02T09:00:00.000Z',
          target: [null, { period: '2027', stage: 'GA' }],
        },
        {
          at: '2026-01-03T09:00:00.000Z',
          target: [{ period: '2027', stage: 'GA' }, null],
        },
      ],
      updatedAt: '2026-01-09T09:00:00.000Z',
    });

    expect(feature).toMatchObject({
      deletable: true,
      stage: 'PLANNED',
      updatedAt: '2026-01-09T09:00:00.000Z',
    });
    expect(feature).not.toHaveProperty('target');
  });

  it('tells the entries of the Releases its journal leaves, which never move updatedAt', () => {
    const release = { id: 'release-1', slug: 'release-1', version: 'v1' };
    const gone = { id: null, slug: 'release-0', version: 'v0' };
    const record = buildFeatureRecord({
      name: 'A',
      slug: 'aa',
      steps: [
        { at: '2026-01-01T09:00:00.000Z', stage: [null, 'PLANNED'] },
        {
          at: '2026-01-02T09:00:00.000Z',
          carried: { action: 'LINKED', release: gone },
        },
        {
          at: '2026-01-03T09:00:00.000Z',
          carried: { action: 'DELETED', release: gone },
        },
        {
          at: '2026-01-04T09:00:00.000Z',
          carried: { action: 'LINKED', release },
        },
      ],
    });

    expect(record.releaseLinks).toEqual([
      expect.objectContaining({
        endedAs: 'DELETED',
        endedAt: '2026-01-03T09:00:00.000Z',
        linkedAt: '2026-01-02T09:00:00.000Z',
        release: gone,
      }),
      expect.objectContaining({ endedAs: null, release }),
    ]);
    expect(record.feature.updatedAt).toBe('2026-01-01T09:00:00.000Z');
    const model = new FeatureCatalogAppModel({
      ...featureSeedOf([record]),
      releases: [{ ...release, id: 'release-1' }],
    });
    expect(
      model.listFeatureLinkedReleases('aa', { includeEnded: true }),
    ).toEqual([record.releaseLinks[1], record.releaseLinks[0]]);
  });

  it('refuses a journal that names a Release twice, or withdraws one it did not name', () => {
    const release = { id: 'release-1', slug: 'release-1', version: 'v1' };
    const told =
      (...actions: Array<'LINKED' | 'UNLINKED'>) =>
      () =>
        buildFeatureRecord({
          name: 'A',
          slug: 'aa',
          steps: [
            { at: '2026-01-01T09:00:00.000Z', stage: [null, 'PLANNED'] },
            ...actions.map((action, index) => ({
              at: `2026-01-0${index + 2}T09:00:00.000Z`,
              carried: { action, release },
            })),
          ],
        });

    expect(told('LINKED', 'LINKED')).toThrow(
      /aa-entry-3: release-1 is linked already/,
    );
    expect(told('UNLINKED')).toThrow(/aa-entry-2: release-1 is not linked/);
  });

  it('has to change a stage at least once, to create the Feature', () => {
    expect(() =>
      buildFeatureRecord({ name: 'A', slug: 'aa', steps: [] }),
    ).toThrow(/has no change of stage/);
  });

  it('is a seed the model takes without a word, and tells back', () => {
    const model = new FeatureCatalogAppModel(featureSeedOf([told()]));

    expect(model.getFeature('aa')).toEqual(told().feature);
    expect(model.listFeatureHistory('aa').items).toHaveLength(3);
  });
});
