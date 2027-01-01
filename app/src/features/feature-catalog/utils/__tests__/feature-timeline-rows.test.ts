import { describe, expect, it } from 'vite-plus/test';
import type {
  FeatureHistoryEntry,
  FeatureRelease,
  FeatureTarget,
} from '@/api-client';
import {
  ADA,
  aimedAt,
  buildFeatureFlag,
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

const flagEntry = (
  action: NonNullable<FeatureHistoryEntry['flagLink']>['action'],
  flag: { id?: null; name?: string; slug?: string } = {},
  role: { from?: string | null; to?: string | null } = {},
) =>
  buildFeatureHistoryEntry({
    by: ADA,
    flagLink: {
      action,
      flag: { id: 'flag-1', name: 'New dashboard', slug: 'new-dashboard', ...flag },
      fromRole: (role.from ?? null) as 'GATING' | null,
      role: (role.to ?? null) as 'ROLLOUT' | null,
    },
    id: 'entry-1',
    occurredAt: AT,
  });

const entitlementEntry = (
  action: string,
  entitlement: { id?: null; name?: string; slug?: string } = {},
) =>
  buildFeatureHistoryEntry({
    by: ADA,
    entitlementLink: {
      action: action as 'LINKED',
      entitlement: { id: 'ent-1', name: 'Seats', slug: 'seats', ...entitlement },
    },
    id: 'entry-1',
    occurredAt: AT,
  });

describe('toTimelineRow, for a change of a link', () => {
  it.each([
    ['LINKED', 'linked'],
    ['UNLINKED', 'unlinked'],
    ['DELETED', 'deleted'],
    ['ROLE_CHANGED', 'roleChanged'],
  ] as const)('reads %s on a feature flag as %s, with the name the entry kept', (action, change) => {
    expect(toTimelineRow(flagEntry(action))).toEqual({
      action: change,
      by: ADA,
      id: 'entry-1',
      kind: 'flagLink',
      name: 'New dashboard',
      occurredAt: AT,
      pageSlug: 'new-dashboard',
    });
  });

  it.each([
    ['LINKED', 'linked'],
    ['UNLINKED', 'unlinked'],
    ['DELETED', 'deleted'],
  ] as const)('reads %s on an entitlement as %s, with the name the entry kept', (action, change) => {
    expect(toTimelineRow(entitlementEntry(action))).toEqual({
      action: change,
      by: ADA,
      id: 'entry-1',
      kind: 'entitlementLink',
      name: 'Seats',
      occurredAt: AT,
      pageSlug: 'seats',
    });
  });

  describe('with the page of what was linked', () => {
    // The flag as the organization has it now, under another slug than the one of the fact.
    const renamed = [
      buildFeatureFlag({ id: 'flag-1', name: 'Dashboard', slug: 'dashboard' }),
    ];

    it('takes the slug a flag has now, found by its id, and keeps the name of the fact', () => {
      expect(toTimelineRow(flagEntry('LINKED'), renamed)).toMatchObject({
        name: 'New dashboard',
        pageSlug: 'dashboard',
      });
    });

    it.each([
      ['are not read', undefined],
      ['do not hold it', []],
    ])('takes the slug of the entry when the flags %s', (_how, flags) => {
      expect(toTimelineRow(flagEntry('LINKED'), flags)).toMatchObject({
        pageSlug: 'new-dashboard',
      });
    });

    it('has no page for a flag that was deleted, whatever a flag of its slug is now', () => {
      const flags = [
        buildFeatureFlag({ name: 'Again', slug: 'new-dashboard' }),
      ];

      expect(
        toTimelineRow(flagEntry('LINKED', { id: null }), flags),
      ).toMatchObject({ pageSlug: null });
    });

    it('keeps the page of a flag on a change of role it cannot word', () => {
      expect(
        toTimelineRow(flagEntry('ROLE_CHANGED', {}, { to: 'CANARY' }), renamed),
      ).toMatchObject({ action: 'changed', pageSlug: 'dashboard' });
    });

    it('takes the slug of the entry for an entitlement, and has no page once it was deleted', () => {
      expect(toTimelineRow(entitlementEntry('UNLINKED'))).toMatchObject({
        pageSlug: 'seats',
      });
      expect(
        toTimelineRow(entitlementEntry('LINKED', { id: null })),
      ).toMatchObject({ pageSlug: null });
    });
  });

  describe('with the role of a feature flag', () => {
    it('reads a flag linked without a role as it was, with no role on the row', () => {
      const row = toTimelineRow(flagEntry('LINKED'));

      expect(row).toMatchObject({ action: 'linked', name: 'New dashboard' });
      expect(row).not.toHaveProperty('role');
      expect(row).not.toHaveProperty('fromRole');
    });

    it('reads a flag linked with a role as linked, with that role', () => {
      expect(toTimelineRow(flagEntry('LINKED', {}, { to: 'GATING' }))).toMatchObject({
        action: 'linked',
        role: 'GATING',
      });
    });

    it.each(['GATING', 'ROLLOUT', 'AB_TEST', 'KILL_SWITCH'])(
      'reads the role %s the way the card words it',
      (role) => {
        expect(toTimelineRow(flagEntry('LINKED', {}, { to: role }))).toMatchObject({ role });
      },
    );

    it('reads a change from a role to another with both', () => {
      const row = toTimelineRow(
        flagEntry('ROLE_CHANGED', {}, { from: 'GATING', to: 'KILL_SWITCH' }),
      );

      expect(row).toMatchObject({
        action: 'roleChanged',
        fromRole: 'GATING',
        role: 'KILL_SWITCH',
      });
    });

    it('reads a change from none as a role and no role before', () => {
      const row = toTimelineRow(flagEntry('ROLE_CHANGED', {}, { to: 'ROLLOUT' }));

      expect(row).toMatchObject({ action: 'roleChanged', role: 'ROLLOUT' });
      expect(row).not.toHaveProperty('fromRole');
    });

    it('reads a change to none as the role before and no role after', () => {
      const row = toTimelineRow(flagEntry('ROLE_CHANGED', {}, { from: 'AB_TEST' }));

      expect(row).toMatchObject({ action: 'roleChanged', fromRole: 'AB_TEST' });
      expect(row).not.toHaveProperty('role');
    });

    it.each(['UNLINKED', 'DELETED'] as const)(
      'reads %s with the role the link had, and without one when it had none',
      (action) => {
        expect(toTimelineRow(flagEntry(action, {}, { to: 'GATING' }))).toMatchObject({
          action: action === 'UNLINKED' ? 'unlinked' : 'deleted',
          role: 'GATING',
        });
        expect(toTimelineRow(flagEntry(action))).not.toHaveProperty('role');
      },
    );

    it('keeps a role the API names that this build does not know off the row of a link made, ended or kept', () => {
      for (const action of ['LINKED', 'UNLINKED', 'DELETED'] as const) {
        const row = toTimelineRow(flagEntry(action, {}, { to: 'CANARY' }));

        expect(row).toMatchObject({ name: 'New dashboard' });
        expect(row).not.toHaveProperty('role');
      }
    });

    it('reads a change from or to a role this build does not know as a change of the link', () => {
      for (const roles of [{ from: 'CANARY', to: 'GATING' }, { from: 'GATING', to: 'CANARY' }]) {
        const row = toTimelineRow(flagEntry('ROLE_CHANGED', {}, roles));

        expect(row).toMatchObject({ action: 'changed', name: 'New dashboard' });
        expect(row).not.toHaveProperty('role');
        expect(row).not.toHaveProperty('fromRole');
      }
    });

    it('does not read a role off an action that is not a change of role as a role before', () => {
      expect(toTimelineRow(flagEntry('LINKED', {}, { from: 'GATING' }))).not.toHaveProperty(
        'fromRole',
      );
    });

    it('does not read a role from a name that is on the prototype of an object', () => {
      expect(toTimelineRow(flagEntry('LINKED', {}, { to: 'toString' }))).not.toHaveProperty(
        'role',
      );
    });

    it('carries no role on an entitlement', () => {
      expect(toTimelineRow(entitlementEntry('LINKED'))).not.toHaveProperty('role');
    });
  });

  it('reads a flag deleted while linked by the name it had, though its id is gone', () => {
    const entry = flagEntry('DELETED');
    entry.flagLink = { ...entry.flagLink!, flag: { ...entry.flagLink!.flag, id: null } };

    expect(toTimelineRow(entry)).toMatchObject({ action: 'deleted', name: 'New dashboard' });
  });

  it('reads an action this build does not know as a change, and a role change of an entitlement too', () => {
    expect(toTimelineRow(flagEntry('PAUSED' as never))).toMatchObject({ action: 'changed' });
    expect(toTimelineRow(entitlementEntry('ROLE_CHANGED'))).toMatchObject({ action: 'changed' });
    expect(toTimelineRow(entitlementEntry('toString'))).toMatchObject({ action: 'changed' });
  });

  it('falls back to the slug when the entry holds no name', () => {
    expect(toTimelineRow(flagEntry('LINKED', { name: '  ' }))).toMatchObject({
      name: 'new-dashboard',
    });
    expect(toTimelineRow(entitlementEntry('LINKED', { name: '' }))).toMatchObject({
      name: 'seats',
    });
  });

  it('reads an entry of a link kind that holds no link as a row with its date and its author alone', () => {
    for (const kind of ['FLAG_LINK', 'ENTITLEMENT_LINK'] as const) {
      expect(
        toTimelineRow(buildFeatureHistoryEntry({ by: ADA, id: 'entry-1', kind, occurredAt: AT })),
      ).toEqual({ by: ADA, id: 'entry-1', kind: 'other', occurredAt: AT });
    }
  });
});

describe('toTimelineRow, for a link to a Release', () => {
  const RELEASE = {
    id: 'release-1-4-0',
    slug: 'release-1-4-0',
    version: 'v1.4.0',
  };
  const carriedRow = (action: string, release: FeatureRelease = RELEASE) =>
    toTimelineRow(
      buildFeatureHistoryEntry({
        by: ADA,
        carried: { action: action as 'LINKED', release },
        id: 'entry-1',
        occurredAt: AT,
      }),
    );

  it.each([
    ['LINKED', 'linked'],
    ['UNLINKED', 'unlinked'],
    ['DELETED', 'deleted'],
    // An action this build does not know reads as a change of the link.
    ['PAUSED', 'changed'],
  ])('reads %s as %s, with the Release it is about', (action, read) => {
    expect(carriedRow(action)).toEqual({
      action: read,
      by: ADA,
      id: 'entry-1',
      kind: 'releaseLink',
      occurredAt: AT,
      release: { linked: true, slug: 'release-1-4-0', version: 'v1.4.0' },
    });
  });

  it('leaves no page to link to once the Release was deleted, whose entry keeps its version', () => {
    expect(carriedRow('DELETED', DELETED_RELEASE)).toMatchObject({
      release: { linked: false, slug: 'release-1-2-0', version: 'v1.2.0' },
    });
  });
});

describe('toTimelineRow, for what the screen does not know', () => {
  it('reads a CARRIED entry that names no Release as a row with its date and its author alone', () => {
    expect(
      toTimelineRow(
        buildFeatureHistoryEntry({ by: ADA, id: 'entry-1', kind: 'CARRIED', occurredAt: AT }),
      ),
    ).toEqual({ by: ADA, id: 'entry-1', kind: 'other', occurredAt: AT });
  });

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
