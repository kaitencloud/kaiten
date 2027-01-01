import { describe, expect, it } from 'vite-plus/test';
import type { FeatureFlagLinkChange } from '@/api-client';
import { AT, refused, refusal } from './feature-catalog-test-support';
import { FLAGS, leavesAlone, linkable } from './feature-catalog-link-support';

// What the integration tests of the API state about the links of a Feature to feature flags
// (api/tests/integrations/features/linkfeaturetoflag_test.go, unlinkfeaturefromflag_test.go,
// listfeaturelinkedflags_test.go), played on the model. Each block says which test it follows.

const role = (value: unknown) => value as FeatureFlagLinkChange;

describe('linkFeatureToFlag, as its integration tests state it', () => {
  it('records the link, its entry and their instant, and leaves the Feature as it is', () => {
    const model = linkable();
    const before = model.getFeature('csv-export');

    const link = model.linkFeatureToFlag('csv-export', 'new-dashboard', {
      role: 'GATING',
    });

    expect(link).toEqual({
      endedAs: null,
      endedAt: null,
      endedBy: null,
      flag: {
        id: 'flag-1',
        name: 'New dashboard',
        slug: 'new-dashboard',
        type: 'boolean',
      },
      id: expect.any(String),
      linkedAt: AT[2],
      linkedBy: { id: 'user-e2e', name: 'E2E Tester' },
      role: 'GATING',
    });
    const entry = model.listFeatureHistory('csv-export').items[0];
    expect(entry).toMatchObject({
      by: { id: 'user-e2e' },
      flagLink: {
        action: 'LINKED',
        flag: { id: 'flag-1', name: 'New dashboard', slug: 'new-dashboard' },
        fromRole: null,
        role: 'GATING',
      },
      kind: 'FLAG_LINK',
      occurredAt: link.linkedAt,
    });
    expect(entry).not.toHaveProperty('stage');
    expect(entry).not.toHaveProperty('target');
    expect(model.getFeature('csv-export')).toEqual(before);
    expect(model.listFeatureHistory('csv-export').items).toHaveLength(2);
  });

  it.each([undefined, {}])('has no role with the body %o', (body) => {
    const model = linkable();

    expect(model.linkFeatureToFlag('csv-export', 'new-dashboard', body).role)
      .toBeNull();
    expect(
      model.listFeatureHistory('csv-export').items[0]?.flagLink,
    ).toMatchObject({ fromRole: null, role: null });
  });

  it.each(['GATING', 'ROLLOUT', 'AB_TEST', 'KILL_SWITCH'] as const)(
    'accepts the role %s',
    (value) => {
      const model = linkable();

      expect(
        model.linkFeatureToFlag('csv-export', 'new-dashboard', { role: value })
          .role,
      ).toBe(value);
    },
  );

  it.each([['with a role', { role: 'ROLLOUT' as const }], ['without one', undefined]])(
    'answers the same link again as it is, and writes nothing, %s',
    (_name, body) => {
      const model = linkable();
      const link = model.linkFeatureToFlag('csv-export', 'new-dashboard', body);

      leavesAlone(model, () => {
        expect(
          model.linkFeatureToFlag('csv-export', 'new-dashboard', body),
        ).toEqual(link);
      });
    },
  );

  it('changes the role of a link and records the one before, on the same link', () => {
    const model = linkable();
    const link = model.linkFeatureToFlag('csv-export', 'new-dashboard', {
      role: 'GATING',
    });

    const changed = model.linkFeatureToFlag('csv-export', 'new-dashboard', {
      role: 'ROLLOUT',
    });

    expect(changed).toEqual({ ...link, role: 'ROLLOUT' });
    expect(model.listFeatureLinkedFlags('csv-export', { includeEnded: true }))
      .toEqual([changed]);
    const entries = model.listFeatureHistory('csv-export').items;
    expect(entries).toHaveLength(3);
    expect(entries[0]).toMatchObject({
      flagLink: { action: 'ROLE_CHANGED', fromRole: 'GATING', role: 'ROLLOUT' },
      occurredAt: AT[3],
    });
    expect(entries[1]?.flagLink).toMatchObject({
      action: 'LINKED',
      role: 'GATING',
    });
  });

  it('goes from a role to none and from none to a role', () => {
    const model = linkable();
    model.linkFeatureToFlag('csv-export', 'new-dashboard', {
      role: 'KILL_SWITCH',
    });

    expect(model.linkFeatureToFlag('csv-export', 'new-dashboard').role)
      .toBeNull();
    expect(
      model.listFeatureHistory('csv-export').items[0]?.flagLink,
    ).toMatchObject({
      action: 'ROLE_CHANGED',
      fromRole: 'KILL_SWITCH',
      role: null,
    });

    expect(
      model.linkFeatureToFlag('csv-export', 'new-dashboard', {
        role: 'AB_TEST',
      }).role,
    ).toBe('AB_TEST');
    expect(
      model.listFeatureHistory('csv-export').items[0]?.flagLink,
    ).toMatchObject({ action: 'ROLE_CHANGED', fromRole: null, role: 'AB_TEST' });
    expect(model.listFeatureHistory('csv-export').items).toHaveLength(4);
  });

  it('lets a Feature have several flags, and a flag serve one Feature', () => {
    const model = linkable();
    model.linkFeatureToFlag('csv-export', 'new-dashboard', { role: 'GATING' });
    model.linkFeatureToFlag('csv-export', 'export-formats', { role: 'ROLLOUT' });

    expect(
      model.listFeatureLinkedFlags('csv-export').map(({ flag }) => flag.slug),
    ).toEqual(['export-formats', 'new-dashboard']);
    expect(
      model
        .listFeatureHistory('csv-export')
        .items.filter(({ kind }) => kind === 'FLAG_LINK'),
    ).toHaveLength(2);
  });

  it('refuses a flag another Feature has, naming that Feature, and writes nothing', () => {
    const model = linkable();
    model.linkFeatureToFlag('csv-export', 'new-dashboard', { role: 'GATING' });

    for (const body of [{ role: 'ROLLOUT' as const }, undefined, { role: 'GATING' as const }]) {
      leavesAlone(model, () => {
        const problem = refused(
          () => model.linkFeatureToFlag('pdf-export', 'new-dashboard', body),
          409,
          'LinkFeatureToFlag.FlagLinkedElsewhere',
        );
        expect(problem.message).toBe(
          'Feature flag "new-dashboard" is already linked to Feature "csv-export"',
        );
      });
    }
    expect(model.listFeatureLinkedFlags('pdf-export', { includeEnded: true }))
      .toEqual([]);
  });

  it('answers an unknown Feature with its own code, whatever else is unknown', () => {
    const model = linkable();

    leavesAlone(model, () => {
      const problem = refused(
        () =>
          model.linkFeatureToFlag('ghost', 'new-dashboard', { role: 'GATING' }),
        404,
        'LinkFeatureToFlag.NotFound',
      );
      expect(problem.message).toBe('Feature "ghost" not found');
      refused(
        () => model.linkFeatureToFlag('ghost', 'missing-flag'),
        404,
        'LinkFeatureToFlag.NotFound',
      );
    });
  });

  it('answers an unknown flag with its own code, and writes nothing', () => {
    const model = linkable();

    leavesAlone(model, () => {
      const problem = refused(
        () => model.linkFeatureToFlag('csv-export', 'missing-flag'),
        404,
        'LinkFeatureToFlag.FlagNotFound',
      );
      expect(problem.message).toBe('Feature flag "missing-flag" not found');
    });
  });

  it.each([
    ['an unknown role', { role: 'OWNER' }],
    ['a role in lower case', { role: 'gating' }],
    ['an empty role', { role: '' }],
    ['a role that is not text', { role: 3 }],
  ])('refuses %s before it looks anything up, and writes nothing', (_name, body) => {
    const model = linkable();

    leavesAlone(model, () => {
      const problem = refused(
        () => model.linkFeatureToFlag('csv-export', 'new-dashboard', role(body)),
        422,
        'LinkFeatureToFlag.InvalidRole',
      );
      expect(problem.errors?.[0]?.location).toBe('body.role');
      refused(
        () => model.linkFeatureToFlag('ghost', 'missing-flag', role(body)),
        422,
        'LinkFeatureToFlag.InvalidRole',
      );
    });
  });

  it('refuses a member the body does not have with the generic code', () => {
    const model = linkable();

    refused(
      () => model.linkFeatureToFlag('csv-export', 'new-dashboard', role({ weight: 1 })),
      422,
      'UNPROCESSABLE',
    );
  });

  it('shows a renamed flag as it is now, and the entry keeps the names it was made with', () => {
    let flags = FLAGS.map((flag) => ({ ...flag }));
    const model = linkable();
    model.linkFlags(() => flags);
    model.linkFeatureToFlag('csv-export', 'new-dashboard', { role: 'GATING' });

    flags = flags.map((flag) =>
      flag.id === 'flag-1' ? { ...flag, name: 'Dashboard v2', slug: 'dashboard-v2' } : flag,
    );

    expect(model.listFeatureLinkedFlags('csv-export')[0]?.flag).toEqual({
      id: 'flag-1',
      name: 'Dashboard v2',
      slug: 'dashboard-v2',
      type: 'boolean',
    });
    expect(
      model.listFeatureHistory('csv-export').items[0]?.flagLink?.flag,
    ).toEqual({ id: 'flag-1', name: 'New dashboard', slug: 'new-dashboard' });
    expect(model.linkFeatureToFlag('csv-export', 'dashboard-v2').role).toBeNull();
    expect(
      model.listFeatureHistory('csv-export').items[0]?.flagLink,
    ).toMatchObject({
      action: 'ROLE_CHANGED',
      flag: { name: 'Dashboard v2', slug: 'dashboard-v2' },
    });
  });

  it('lets an archived Feature change its links, and never makes a Feature undeletable', () => {
    const model = linkable();
    model.changeFeatureStage('csv-export', { stage: 'ARCHIVED' });

    model.linkFeatureToFlag('csv-export', 'new-dashboard');
    model.linkFeatureToFlag('pdf-export', 'export-formats', { role: 'GATING' });

    expect(model.getFeature('pdf-export')).toMatchObject({
      deletable: true,
      updatedAt: AT[1],
    });
    expect(model.listFeatureLinkedFlags('csv-export')).toHaveLength(1);
  });

  it('is consumed by an armed refusal like any operation', () => {
    const model = linkable();
    model.setNextProblem('linkFeatureToFlag', {
      code: 'LinkFeatureToFlag.FlagNotFound',
      detail: 'Feature flag "new-dashboard" not found',
      status: 404,
    });

    refused(
      () => model.linkFeatureToFlag('csv-export', 'new-dashboard'),
      404,
      'LinkFeatureToFlag.FlagNotFound',
    );
    expect(model.linkFeatureToFlag('csv-export', 'new-dashboard').role).toBeNull();
  });
});

describe('unlinkFeatureFromFlag, as its integration tests state it', () => {
  it('ends the link, keeps the copy of the flag and records it with the role the link had', () => {
    let flags = FLAGS.map((flag) => ({ ...flag }));
    const model = linkable();
    model.linkFlags(() => flags);
    const made = model.linkFeatureToFlag('csv-export', 'new-dashboard', {
      role: 'ROLLOUT',
    });
    flags = flags.map((flag) =>
      flag.id === 'flag-1' ? { ...flag, name: 'Dashboard v2' } : flag,
    );

    model.unlinkFeatureFromFlag('csv-export', 'new-dashboard');

    expect(model.listFeatureLinkedFlags('csv-export')).toEqual([]);
    expect(model.listFeatureLinkedFlags('csv-export', { includeEnded: true }))
      .toEqual([
        {
          ...made,
          endedAs: 'UNLINKED',
          endedAt: AT[3],
          endedBy: { id: 'user-e2e', name: 'E2E Tester' },
          flag: {
            id: 'flag-1',
            name: 'Dashboard v2',
            slug: 'new-dashboard',
            type: null,
          },
        },
      ]);
    expect(model.listFeatureHistory('csv-export').items[0]).toMatchObject({
      flagLink: {
        action: 'UNLINKED',
        flag: { id: 'flag-1', name: 'Dashboard v2' },
        fromRole: null,
        role: 'ROLLOUT',
      },
      kind: 'FLAG_LINK',
      occurredAt: AT[3],
    });
  });

  it('unlinks a link that has no role, without one', () => {
    const model = linkable();
    model.linkFeatureToFlag('csv-export', 'new-dashboard');

    model.unlinkFeatureFromFlag('csv-export', 'new-dashboard');

    expect(
      model.listFeatureHistory('csv-export').items[0]?.flagLink,
    ).toMatchObject({ action: 'UNLINKED', role: null });
  });

  it('makes a new link when the pair is linked again, and keeps the ended one', () => {
    const model = linkable();
    const first = model.linkFeatureToFlag('csv-export', 'new-dashboard', {
      role: 'GATING',
    });
    model.unlinkFeatureFromFlag('csv-export', 'new-dashboard');

    const second = model.linkFeatureToFlag('csv-export', 'new-dashboard');

    expect(second.id).not.toBe(first.id);
    expect(
      model
        .listFeatureLinkedFlags('csv-export', { includeEnded: true })
        .map(({ endedAs, id }) => [id, endedAs]),
    ).toEqual([
      [second.id, null],
      [first.id, 'UNLINKED'],
    ]);
  });

  it('frees the flag for another Feature', () => {
    const model = linkable();
    model.linkFeatureToFlag('csv-export', 'new-dashboard');
    model.unlinkFeatureFromFlag('csv-export', 'new-dashboard');

    expect(model.linkFeatureToFlag('pdf-export', 'new-dashboard').role)
      .toBeNull();
  });

  it('is refused for a pair that is not linked, and writes nothing', () => {
    const model = linkable();
    model.linkFeatureToFlag('csv-export', 'new-dashboard');
    model.unlinkFeatureFromFlag('csv-export', 'new-dashboard');

    leavesAlone(model, () => {
      const problem = refused(
        () => model.unlinkFeatureFromFlag('csv-export', 'new-dashboard'),
        404,
        'UnlinkFeatureFromFlag.NotLinked',
      );
      expect(problem.message).toBe(
        'Feature "csv-export" is not linked to feature flag "new-dashboard"',
      );
      refused(
        () => model.unlinkFeatureFromFlag('pdf-export', 'export-formats'),
        404,
        'UnlinkFeatureFromFlag.NotLinked',
      );
    });
  });

  it('answers a Feature or a flag it does not know with their own codes', () => {
    const model = linkable();

    refused(
      () => model.unlinkFeatureFromFlag('ghost', 'new-dashboard'),
      404,
      'UnlinkFeatureFromFlag.NotFound',
    );
    refused(
      () => model.unlinkFeatureFromFlag('ghost', 'missing-flag'),
      404,
      'UnlinkFeatureFromFlag.NotFound',
    );
    refused(
      () => model.unlinkFeatureFromFlag('csv-export', 'missing-flag'),
      404,
      'UnlinkFeatureFromFlag.FlagNotFound',
    );
  });
});

describe('listFeatureLinkedFlags, as its integration tests state it', () => {
  it('lists an array, empty for a Feature with no link', () => {
    expect(linkable().listFeatureLinkedFlags('csv-export')).toEqual([]);
  });

  it('lists the live links first, newest first, and the ended ones only when asked', () => {
    const model = linkable();
    const first = model.linkFeatureToFlag('csv-export', 'new-dashboard');
    const second = model.linkFeatureToFlag('csv-export', 'export-formats');
    const third = model.linkFeatureToFlag('csv-export', 'free-flag');
    model.unlinkFeatureFromFlag('csv-export', 'export-formats');
    const ids = (links: Array<{ id: string }>) => links.map(({ id }) => id);

    expect(ids(model.listFeatureLinkedFlags('csv-export'))).toEqual([third.id, first.id]);
    for (const includeEnded of [false, 'false', '0', '', null, undefined]) {
      expect(ids(model.listFeatureLinkedFlags('csv-export', { includeEnded })))
        .toEqual([third.id, first.id]);
    }
    for (const includeEnded of [true, 'true', '1', 'T']) {
      expect(ids(model.listFeatureLinkedFlags('csv-export', { includeEnded })))
        .toEqual([third.id, first.id, second.id]);
    }
  });

  it('puts an ended link after the live ones whatever it was made after', () => {
    const model = linkable();
    const old = model.linkFeatureToFlag('csv-export', 'new-dashboard');
    model.unlinkFeatureFromFlag('csv-export', 'new-dashboard');
    const recent = model.linkFeatureToFlag('csv-export', 'export-formats');

    expect(
      model
        .listFeatureLinkedFlags('csv-export', { includeEnded: true })
        .map(({ id }) => id),
    ).toEqual([recent.id, old.id]);
  });

  it('refuses a Feature it does not know, and a value of includeEnded that is no boolean', () => {
    const model = linkable();

    refused(
      () => model.listFeatureLinkedFlags('ghost'),
      404,
      'ListFeatureLinkedFlags.NotFound',
    );
    const problem = refused(
      () => model.listFeatureLinkedFlags('csv-export', { includeEnded: 'yes' }),
      422,
      'UNPROCESSABLE',
    );
    expect(problem.errors).toEqual([
      { location: 'query.includeEnded', message: 'invalid boolean', value: 'yes' },
    ]);
    expect(refusal(() => model.listFeatureLinkedFlags('ghost', { includeEnded: 'yes' })).code)
      .toBe('UNPROCESSABLE');
  });

  it('reads the present slug, name and type of a live link, and the copy of an ended one with no type', () => {
    let flags = FLAGS.map((flag) => ({ ...flag }));
    const model = linkable();
    model.linkFlags(() => flags);
    model.linkFeatureToFlag('csv-export', 'new-dashboard');
    model.linkFeatureToFlag('csv-export', 'export-formats');
    model.unlinkFeatureFromFlag('csv-export', 'export-formats');
    flags = flags.map((flag) =>
      flag.id === 'flag-2' ? { ...flag, name: 'Renamed', type: 'number' as const } : flag,
    );

    const [live, ended] = model.listFeatureLinkedFlags('csv-export', {
      includeEnded: true,
    });

    expect(live?.flag).toMatchObject({ slug: 'new-dashboard', type: 'boolean' });
    expect(ended?.flag).toEqual({
      id: 'flag-2',
      name: 'Export formats',
      slug: 'export-formats',
      type: null,
    });
  });
});
