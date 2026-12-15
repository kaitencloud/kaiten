import { describe, expect, it } from 'vite-plus/test';
import { buildFeature } from '../../../../../e2e/app/_support/fixtures';
import {
  compareTargetPeriods,
  featureExit,
  featureStageSortKey,
  featureTagList,
  featureTags,
  featureTargetSortKey,
} from '../feature-list';

const planned = buildFeature({ name: 'Planned', slug: 'planned-one' });
const alpha = buildFeature({
  name: 'Alpha',
  slug: 'alpha-one',
  stage: 'ALPHA',
});
const beta = buildFeature({ name: 'Beta', slug: 'beta-one', stage: 'BETA' });
const generallyAvailable = buildFeature({
  name: 'GA',
  slug: 'ga-one',
  stage: 'GA',
});
const deprecated = buildFeature({
  name: 'Deprecated',
  slug: 'deprecated-one',
  stage: 'DEPRECATED',
});
const archived = buildFeature({
  name: 'Archived',
  slug: 'archived-one',
  stage: 'ARCHIVED',
});

describe('featureExit', () => {
  it.each([
    ['one that never left Planned, which is deleted', planned, 'delete'],
    ['one that left Planned, which is archived', alpha, 'archive'],
    ['one created at GA, which is archived', generallyAvailable, 'archive'],
    ['one that is deprecated, which is archived', deprecated, 'archive'],
    ['one that is archived, which has nothing left', archived, 'archived'],
  ])('is %s', (_name, feature, exit) => {
    expect(featureExit({ ...feature, deletable: exit === 'delete' })).toBe(exit);
  });

  it('follows what the API says of a Feature that came back to Planned, which can only be archived', () => {
    expect(featureExit({ ...planned, deletable: false })).toBe('archive');
  });

  it('says a Feature that is archived is never deleted, whatever the API says of it', () => {
    expect(featureExit({ ...archived, deletable: false })).toBe('archived');
  });
});

describe('featureTagList', () => {
  it('is the tags of the Features, each once, in alphabetical order, and none for Features without tags', () => {
    const { tags: _tags, ...withoutTags } = buildFeature({ name: 'A', slug: 'aa' });

    expect(
      featureTagList([
        buildFeature({ name: 'A', slug: 'aa', tags: ['security', 'export'] }),
        withoutTags,
        buildFeature({ name: 'B', slug: 'bb', tags: ['export', 'beta'] }),
      ]),
    ).toEqual(['beta', 'export', 'security']);
    expect(featureTagList([])).toEqual([]);
  });
});

describe('featureTags', () => {
  it('is the tags of a Feature, and none for a Feature the API sent without them', () => {
    expect(featureTags(buildFeature({ name: 'A', slug: 'aa', tags: ['x'] }))).toEqual(['x']);
    const { tags: _tags, ...withoutTags } = buildFeature({ name: 'A', slug: 'aa' });
    expect(featureTags(withoutTags)).toEqual([]);
  });
});

describe('featureStageSortKey', () => {
  it('puts the stages in the order of the lifecycle, not of the alphabet', () => {
    const shuffled = [archived, beta, planned, deprecated, generallyAvailable, alpha];

    const sorted = [...shuffled].sort(
      (a, b) => (featureStageSortKey(a) ?? 0) - (featureStageSortKey(b) ?? 0),
    );

    expect(sorted.map((feature) => feature.stage)).toEqual([
      'PLANNED',
      'ALPHA',
      'BETA',
      'GA',
      'DEPRECATED',
      'ARCHIVED',
    ]);
    // The alphabet would have put ALPHA and ARCHIVED before BETA, and GA before PLANNED.
    expect(sorted.map((feature) => feature.stage)).not.toEqual(
      [...sorted.map((feature) => feature.stage)].sort(),
    );
  });

  it('has no key for a Feature the API sent without a stage, which the table sorts last', () => {
    const { stage: _stage, ...withoutStage } = buildFeature({ name: 'A', slug: 'aa' });

    expect(featureStageSortKey(withoutStage)).toBeUndefined();
    expect(featureStageSortKey(planned)).toBe(0);
    expect(featureStageSortKey(archived)).toBe(5);
  });
});

describe('featureTargetSortKey', () => {
  it('is the period of the target, and nothing for a Feature with none, which the table sorts last', () => {
    expect(
      featureTargetSortKey(
        buildFeature({ name: 'A', slug: 'aa', target: { period: '2027-Q1', stage: 'GA' } }),
      ),
    ).toBe('2027-Q1');
    expect(featureTargetSortKey(planned)).toBeUndefined();
  });
});

describe('compareTargetPeriods', () => {
  it('orders periods by where they end, whatever their length', () => {
    const periods = ['2027', '2026-H2', '2026-Q2', '2026-05', '2026-Q3', '2026-H1'];

    expect([...periods].sort(compareTargetPeriods)).toEqual([
      '2026-05',
      '2026-H1',
      '2026-Q2',
      '2026-Q3',
      '2026-H2',
      '2027',
    ]);
  });

  it('puts, of two periods that end together, the one that starts first before the other', () => {
    expect(compareTargetPeriods('2026', '2026-Q4')).toBeLessThan(0);
    expect(compareTargetPeriods('2026-Q4', '2026-12')).toBeLessThan(0);
    expect(compareTargetPeriods('2026-12', '2026')).toBeGreaterThan(0);
    expect(compareTargetPeriods('2026-Q4', '2026-Q4')).toBe(0);
  });

  it('keeps a value that is not a period where the API put it, instead of moving it', () => {
    expect(compareTargetPeriods('soon', '2026-Q1')).toBe(0);
    expect(compareTargetPeriods('2026-Q1', '2026-Q5')).toBe(0);
  });
});
