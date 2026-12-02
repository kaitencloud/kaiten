import { describe, expect, it } from 'vite-plus/test';
import type { FeatureHistoryEntry, FeatureTarget } from '@/api-client';
import {
  ADA,
  aimedAt,
  buildFeatureHistoryEntry,
  DELETED_RELEASE,
} from '../../../../../e2e/app/_support/fixtures';
import { toTimelineRow } from '../feature-timeline-rows';

const AT = '2026-03-09T13:00:00.000Z';

const stageEntry = (
  stage: NonNullable<FeatureHistoryEntry['stage']>,
  extra: { note?: string } = {},
) =>
  buildFeatureHistoryEntry({
    by: ADA,
    id: 'entry-1',
    occurredAt: AT,
    stage,
    ...extra,
  });

const targetEntry = (from: FeatureTarget | null, to: FeatureTarget | null) =>
  buildFeatureHistoryEntry({
    by: ADA,
    id: 'entry-1',
    occurredAt: AT,
    target: { from, to },
  });

describe('toTimelineRow, for a change of stage', () => {
  it('reads the entry that left no stage as the creation, at the stage it reached', () => {
    expect(toTimelineRow(stageEntry({ from: null, to: 'PLANNED' }))).toEqual({
      by: ADA,
      id: 'entry-1',
      kind: 'created',
      occurredAt: AT,
      stage: 'PLANNED',
    });
    expect(toTimelineRow(stageEntry({ from: null, to: 'GA' }))).toMatchObject({
      kind: 'created',
      stage: 'GA',
    });
  });

  it('reads any other as a move between two stages, the two that it names', () => {
    expect(toTimelineRow(stageEntry({ from: 'BETA', to: 'GA' }))).toEqual({
      by: ADA,
      from: 'BETA',
      id: 'entry-1',
      kind: 'moved',
      occurredAt: AT,
      to: 'GA',
    });
  });

  it('reads a move back to an earlier stage, and out of ARCHIVED, as a move like another', () => {
    expect(toTimelineRow(stageEntry({ from: 'ALPHA', to: 'PLANNED' }))).toMatchObject({
      from: 'ALPHA',
      kind: 'moved',
      to: 'PLANNED',
    });
    expect(toTimelineRow(stageEntry({ from: 'ARCHIVED', to: 'GA' }))).toMatchObject({
      from: 'ARCHIVED',
      kind: 'moved',
      to: 'GA',
    });
  });

  it('keeps the note a change was given, on a creation and on a move, and drops a blank one', () => {
    expect(
      toTimelineRow(stageEntry({ from: null, to: 'PLANNED' }, { note: 'Opened.' })),
    ).toMatchObject({ note: 'Opened.' });
    expect(
      toTimelineRow(stageEntry({ from: 'BETA', to: 'GA' }, { note: 'Shipped.' })),
    ).toMatchObject({ note: 'Shipped.' });
    expect(toTimelineRow(stageEntry({ from: 'BETA', to: 'GA' }, { note: '   ' }))).not.toHaveProperty(
      'note',
    );
    expect(toTimelineRow(stageEntry({ from: 'BETA', to: 'GA' }))).not.toHaveProperty('note');
  });

  it('links the Release a change came with while the Release exists', () => {
    const row = toTimelineRow(
      stageEntry({
        from: 'BETA',
        release: { id: 'release-1', slug: 'release-1-3-0', version: 'v1.3.0' },
        to: 'GA',
      }),
    );

    expect(row).toMatchObject({
      release: { linked: true, slug: 'release-1-3-0', version: 'v1.3.0' },
    });
  });

  it('keeps the version of a Release that was deleted, with no link: its id is null', () => {
    const row = toTimelineRow(
      stageEntry({ from: 'BETA', release: DELETED_RELEASE, to: 'GA' }),
    );

    expect(row).toMatchObject({
      release: {
        linked: false,
        slug: DELETED_RELEASE.slug,
        version: DELETED_RELEASE.version,
      },
    });
  });

  it('has no Release for a change that named none', () => {
    expect(toTimelineRow(stageEntry({ from: 'BETA', to: 'GA' }))).not.toHaveProperty('release');
  });

  it('carries who made it and when, as the entry says', () => {
    const row = toTimelineRow(stageEntry({ from: 'BETA', to: 'GA' }));

    expect(row.by).toEqual(ADA);
    expect(row.occurredAt).toBe(AT);
    expect(row.id).toBe('entry-1');
  });
});

describe('toTimelineRow, for a change of target', () => {
  it('reads a first target as set, with the target and nothing before it', () => {
    expect(toTimelineRow(targetEntry(null, aimedAt('GA', '2026-Q1')))).toEqual({
      by: ADA,
      change: 'set',
      from: null,
      id: 'entry-1',
      kind: 'target',
      occurredAt: AT,
      to: aimedAt('GA', '2026-Q1'),
    });
  });

  it('reads a target taken off as removed, with what it was', () => {
    expect(toTimelineRow(targetEntry(aimedAt('BETA', '2026-Q1'), null))).toEqual({
      by: ADA,
      change: 'removed',
      from: aimedAt('BETA', '2026-Q1'),
      id: 'entry-1',
      kind: 'target',
      occurredAt: AT,
      to: null,
    });
  });

  it('reads the same stage aimed at a later period as postponed, whatever the length of either period', () => {
    const postponed = (from: string, to: string) =>
      toTimelineRow(targetEntry(aimedAt('GA', from), aimedAt('GA', to)));

    expect(postponed('2026-Q1', '2026-Q2')).toMatchObject({ change: 'postponed' });
    expect(postponed('2026-Q4', '2027-Q1')).toMatchObject({ change: 'postponed' });
    expect(postponed('2026-03', '2026-Q2')).toMatchObject({ change: 'postponed' });
    expect(postponed('2026-H1', '2026-Q3')).toMatchObject({ change: 'postponed' });
    expect(postponed('2026-Q3', '2026')).toMatchObject({ change: 'postponed' });
  });

  it('reads the same stage aimed at an earlier period as brought forward', () => {
    const broughtForward = (from: string, to: string) =>
      toTimelineRow(targetEntry(aimedAt('GA', from), aimedAt('GA', to)));

    expect(broughtForward('2026-Q3', '2026-Q2')).toMatchObject({
      change: 'broughtForward',
    });
    expect(broughtForward('2027', '2026-Q4')).toMatchObject({
      change: 'broughtForward',
    });
    expect(broughtForward('2026-Q2', '2026-03')).toMatchObject({
      change: 'broughtForward',
    });
  });

  it('reads a period that ends where the other ends as changed, which says neither way', () => {
    // 2026, H2, Q4 and December all end on January 1, 2027.
    const changed = (from: string, to: string) =>
      toTimelineRow(targetEntry(aimedAt('GA', from), aimedAt('GA', to)));

    expect(changed('2026', '2026-Q4')).toMatchObject({ change: 'changed' });
    expect(changed('2026-H2', '2026-12')).toMatchObject({ change: 'changed' });
    expect(changed('2026-Q4', '2026-Q4')).toMatchObject({ change: 'changed' });
  });

  it('reads another stage as changed, whichever way the period went', () => {
    expect(
      toTimelineRow(targetEntry(aimedAt('BETA', '2026-Q2'), aimedAt('GA', '2027'))),
    ).toMatchObject({ change: 'changed' });
    expect(
      toTimelineRow(targetEntry(aimedAt('BETA', '2027'), aimedAt('GA', '2026-Q1'))),
    ).toMatchObject({ change: 'changed' });
    expect(
      toTimelineRow(targetEntry(aimedAt('GA', '2026-Q1'), aimedAt('BETA', '2026-Q1'))),
    ).toMatchObject({ change: 'changed' });
  });

  it('reads a period it cannot read as changed, and keeps both targets as they came', () => {
    const row = toTimelineRow(
      targetEntry(aimedAt('GA', 'soon'), aimedAt('GA', '2026-Q2')),
    );

    expect(row).toMatchObject({
      change: 'changed',
      from: aimedAt('GA', 'soon'),
      to: aimedAt('GA', '2026-Q2'),
    });
  });

  it('carries both targets of a move, in the order before and after', () => {
    expect(
      toTimelineRow(targetEntry(aimedAt('GA', '2026-Q2'), aimedAt('GA', '2026-Q3'))),
    ).toMatchObject({
      change: 'postponed',
      from: aimedAt('GA', '2026-Q2'),
      to: aimedAt('GA', '2026-Q3'),
    });
  });

  it('has nothing to say of a move from no target to no target', () => {
    expect(toTimelineRow(targetEntry(null, null))).toEqual({
      by: ADA,
      id: 'entry-1',
      kind: 'other',
      occurredAt: AT,
    });
  });
});

describe('toTimelineRow, for what the screen does not know', () => {
  it.each(['FLAG_LINK', 'ENTITLEMENT_LINK', 'CARRIED'] as const)(
    'reads %s, a kind the API lists and records later, as a row with its date and its author alone',
    (kind) => {
      expect(
        toTimelineRow(
          buildFeatureHistoryEntry({ by: ADA, id: 'entry-1', kind, occurredAt: AT }),
        ),
      ).toEqual({ by: ADA, id: 'entry-1', kind: 'other', occurredAt: AT });
    },
  );

  it('reads a kind this build has never heard of the same way', () => {
    const entry = {
      ...buildFeatureHistoryEntry({ by: ADA, id: 'entry-1', kind: 'CARRIED', occurredAt: AT }),
      kind: 'WITHDRAWN',
    } as unknown as FeatureHistoryEntry;

    expect(toTimelineRow(entry)).toEqual({
      by: ADA,
      id: 'entry-1',
      kind: 'other',
      occurredAt: AT,
    });
  });

  it('writes no note on it, though the entry has one: nothing says what it is about', () => {
    expect(
      toTimelineRow(
        buildFeatureHistoryEntry({
          by: ADA,
          id: 'entry-1',
          kind: 'CARRIED',
          note: 'Carried by the 1.4.0 train.',
          occurredAt: AT,
        }),
      ),
    ).not.toHaveProperty('note');
  });

  it('reads a change of stage that holds no stage, and a change of target that holds no target, as neutral', () => {
    const stageless = {
      ...buildFeatureHistoryEntry({ by: ADA, id: 'entry-1', kind: 'CARRIED', occurredAt: AT }),
      kind: 'STAGE',
    } as FeatureHistoryEntry;
    const targetless = { ...stageless, kind: 'TARGET' } as FeatureHistoryEntry;

    expect(toTimelineRow(stageless).kind).toBe('other');
    expect(toTimelineRow(targetless).kind).toBe('other');
  });

  it('reads a move to a stage this build does not know as neutral, instead of drawing a stage it cannot', () => {
    const unknownTo = stageEntry({ from: 'BETA', to: 'RETIRED' as never });
    const unknownFrom = stageEntry({ from: 'RETIRED' as never, to: 'GA' });

    expect(toTimelineRow(unknownTo).kind).toBe('other');
    expect(toTimelineRow(unknownFrom).kind).toBe('other');
  });

  it('keeps who and when for an author the API names by nothing', () => {
    const row = toTimelineRow(
      buildFeatureHistoryEntry({
        by: { id: 'user-x' },
        id: 'entry-1',
        kind: 'CARRIED',
        occurredAt: AT,
      }),
    );

    expect(row.by).toEqual({ id: 'user-x' });
  });
});
