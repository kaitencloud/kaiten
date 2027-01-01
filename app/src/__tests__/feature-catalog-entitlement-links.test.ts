import { describe, expect, it } from 'vite-plus/test';
import { AT, refused } from './feature-catalog-test-support';
import { ENTITLEMENTS, leavesAlone, linkable } from './feature-catalog-link-support';

// What the integration tests of the API state about the links of a Feature to entitlements
// (api/tests/integrations/features/linkfeaturetoentitlement_test.go,
// unlinkfeaturefromentitlement_test.go, listfeaturelinkedentitlements_test.go), played on the
// model. Each block says which test it follows.

describe('linkFeatureToEntitlement, as its integration tests state it', () => {
  it('records the link, its entry and their instant, with no role, and leaves the Feature as it is', () => {
    const model = linkable();
    const before = model.getFeature('csv-export');

    const link = model.linkFeatureToEntitlement('csv-export', 'seats');

    expect(link).toEqual({
      endedAs: null,
      endedAt: null,
      endedBy: null,
      entitlement: {
        id: 'entitlement-1',
        name: 'Seats',
        slug: 'seats',
        type: 'NUMBER',
      },
      id: expect.any(String),
      linkedAt: AT[2],
      linkedBy: { id: 'user-e2e', name: 'E2E Tester' },
    });
    expect(link).not.toHaveProperty('role');
    const entry = model.listFeatureHistory('csv-export').items[0];
    expect(entry).toMatchObject({
      entitlementLink: {
        action: 'LINKED',
        entitlement: { id: 'entitlement-1', name: 'Seats', slug: 'seats' },
      },
      kind: 'ENTITLEMENT_LINK',
      occurredAt: link.linkedAt,
    });
    expect(entry).not.toHaveProperty('flagLink');
    expect(model.getFeature('csv-export')).toEqual(before);
  });

  it('links every type but a combined one', () => {
    const model = linkable();

    for (const { slug, type } of ENTITLEMENTS.filter(
      (entitlement) => entitlement.usageSource !== 'COMBINED_USAGE',
    )) {
      expect(model.linkFeatureToEntitlement('csv-export', slug).entitlement.type)
        .toBe(type);
    }
  });

  it('answers the same link again as it is, and writes nothing', () => {
    const model = linkable();
    const link = model.linkFeatureToEntitlement('csv-export', 'seats');

    leavesAlone(model, () => {
      expect(model.linkFeatureToEntitlement('csv-export', 'seats')).toEqual(link);
    });
  });

  it('lets an entitlement be linked to several Features, and a Feature to several entitlements', () => {
    const model = linkable();
    model.linkFeatureToEntitlement('csv-export', 'seats');
    model.linkFeatureToEntitlement('pdf-export', 'seats');
    model.linkFeatureToEntitlement('csv-export', 'storage');

    expect(
      model
        .listFeatureLinkedEntitlements('csv-export')
        .map(({ entitlement }) => entitlement.slug),
    ).toEqual(['storage', 'seats']);
    expect(model.listFeatureLinkedEntitlements('pdf-export')).toHaveLength(1);
  });

  it('answers a Feature it does not know with its own code, whatever else is unknown', () => {
    const model = linkable();

    refused(
      () => model.linkFeatureToEntitlement('ghost', 'seats'),
      404,
      'LinkFeatureToEntitlement.NotFound',
    );
    refused(
      () => model.linkFeatureToEntitlement('ghost', 'missing'),
      404,
      'LinkFeatureToEntitlement.NotFound',
    );
  });

  it('answers an unknown entitlement with its own code, and writes nothing', () => {
    const model = linkable();

    leavesAlone(model, () => {
      const problem = refused(
        () => model.linkFeatureToEntitlement('csv-export', 'missing'),
        404,
        'LinkFeatureToEntitlement.EntitlementNotFound',
      );
      expect(problem.message).toBe('Entitlement "missing" not found');
    });
  });

  it('refuses a combined entitlement, which is never granted, and writes nothing', () => {
    const model = linkable();

    leavesAlone(model, () => {
      const problem = refused(
        () => model.linkFeatureToEntitlement('csv-export', 'total-usage'),
        422,
        'LinkFeatureToEntitlement.EntitlementIsCombined',
      );
      expect(problem.message).toBe(
        'a combined entitlement is not granted, so a Feature cannot be linked to it: link its sources',
      );
    });
  });

  it('links an AI credit entitlement as the entitlement routes offer it: not while AI usage is off', () => {
    const model = linkable({ aiDisabled: true });

    leavesAlone(model, () => {
      const problem = refused(
        () => model.linkFeatureToEntitlement('csv-export', 'ai-credits'),
        403,
        'AIUsage.Disabled',
      );
      expect(problem.message).toBe('AI usage is disabled for this organization');
    });
    model.setAiDisabled(false);
    expect(
      model.linkFeatureToEntitlement('csv-export', 'ai-credits').entitlement.type,
    ).toBe('NUMBER_AI_CREDIT');

    // Switched off again, the pair can be neither set nor ended.
    model.setAiDisabled(true);
    leavesAlone(model, () => {
      refused(() => model.linkFeatureToEntitlement('csv-export', 'ai-credits'), 403, 'AIUsage.Disabled');
      refused(() => model.unlinkFeatureFromEntitlement('csv-export', 'ai-credits'), 403, 'AIUsage.Disabled');
    });
  });

  it('reads whether AI usage is on from the page when it says so', () => {
    const model = linkable();
    let enabled = false;
    model.linkAiPolicy(() => enabled);

    refused(() => model.linkFeatureToEntitlement('csv-export', 'ai-credits'), 403, 'AIUsage.Disabled');
    enabled = true;
    expect(model.linkFeatureToEntitlement('csv-export', 'ai-credits').id).toBeTruthy();
  });

  it('shows a renamed entitlement as it is now, and the entry keeps the name it was made with', () => {
    let entitlements = ENTITLEMENTS.map((entitlement) => ({ ...entitlement }));
    const model = linkable();
    model.linkEntitlements(() => entitlements);
    model.linkFeatureToEntitlement('csv-export', 'seats');

    entitlements = entitlements.map((entitlement) =>
      entitlement.id === 'entitlement-1' ? { ...entitlement, name: 'Team seats' } : entitlement,
    );

    expect(model.listFeatureLinkedEntitlements('csv-export')[0]?.entitlement)
      .toMatchObject({ name: 'Team seats', slug: 'seats' });
    expect(
      model.listFeatureHistory('csv-export').items[0]?.entitlementLink?.entitlement.name,
    ).toBe('Seats');
  });

  it('lets an archived Feature change its links, and never makes a Feature undeletable', () => {
    const model = linkable();
    model.changeFeatureStage('csv-export', { stage: 'ARCHIVED' });

    model.linkFeatureToEntitlement('csv-export', 'seats');
    model.linkFeatureToEntitlement('pdf-export', 'seats');

    expect(model.getFeature('pdf-export')).toMatchObject({ deletable: true, updatedAt: AT[1] });
  });
});

describe('unlinkFeatureFromEntitlement, as its integration tests state it', () => {
  it('ends the link, keeps the copy of the entitlement with no type, and records it', () => {
    const model = linkable();
    const made = model.linkFeatureToEntitlement('csv-export', 'seats');

    model.unlinkFeatureFromEntitlement('csv-export', 'seats');

    expect(model.listFeatureLinkedEntitlements('csv-export')).toEqual([]);
    expect(
      model.listFeatureLinkedEntitlements('csv-export', { includeEnded: true }),
    ).toEqual([
      {
        ...made,
        endedAs: 'UNLINKED',
        endedAt: AT[3],
        endedBy: { id: 'user-e2e', name: 'E2E Tester' },
        entitlement: { id: 'entitlement-1', name: 'Seats', slug: 'seats', type: null },
      },
    ]);
    expect(model.listFeatureHistory('csv-export').items[0]).toMatchObject({
      entitlementLink: { action: 'UNLINKED', entitlement: { id: 'entitlement-1' } },
      occurredAt: AT[3],
    });
  });

  it('leaves the link another Feature has to the entitlement', () => {
    const model = linkable();
    model.linkFeatureToEntitlement('csv-export', 'seats');
    const kept = model.linkFeatureToEntitlement('pdf-export', 'seats');

    model.unlinkFeatureFromEntitlement('csv-export', 'seats');

    expect(model.listFeatureLinkedEntitlements('pdf-export')).toEqual([kept]);
  });

  it('makes a new link when the pair is linked again, and keeps the ended one', () => {
    const model = linkable();
    const first = model.linkFeatureToEntitlement('csv-export', 'seats');
    model.unlinkFeatureFromEntitlement('csv-export', 'seats');

    const second = model.linkFeatureToEntitlement('csv-export', 'seats');

    expect(second.id).not.toBe(first.id);
    expect(
      model
        .listFeatureLinkedEntitlements('csv-export', { includeEnded: true })
        .map(({ id }) => id),
    ).toEqual([second.id, first.id]);
  });

  it('is refused for a pair that is not linked, and writes nothing', () => {
    const model = linkable();

    leavesAlone(model, () => {
      const problem = refused(
        () => model.unlinkFeatureFromEntitlement('csv-export', 'seats'),
        404,
        'UnlinkFeatureFromEntitlement.NotLinked',
      );
      expect(problem.message).toBe('Feature "csv-export" is not linked to entitlement "seats"');
    });
  });

  it('answers a Feature or an entitlement it does not know with their own codes', () => {
    const model = linkable();

    refused(() => model.unlinkFeatureFromEntitlement('ghost', 'seats'), 404, 'UnlinkFeatureFromEntitlement.NotFound');
    refused(() => model.unlinkFeatureFromEntitlement('ghost', 'missing'), 404, 'UnlinkFeatureFromEntitlement.NotFound');
    refused(() => model.unlinkFeatureFromEntitlement('csv-export', 'missing'), 404, 'UnlinkFeatureFromEntitlement.EntitlementNotFound');
  });
});

describe('listFeatureLinkedEntitlements, as its integration tests state it', () => {
  it('lists an array, empty for a Feature with no link', () => {
    expect(linkable().listFeatureLinkedEntitlements('csv-export')).toEqual([]);
  });

  it('lists the live links first, newest first, and the ended ones only when asked', () => {
    const model = linkable();
    const first = model.linkFeatureToEntitlement('csv-export', 'seats');
    const second = model.linkFeatureToEntitlement('csv-export', 'storage');
    const third = model.linkFeatureToEntitlement('csv-export', 'ai-credits');
    model.unlinkFeatureFromEntitlement('csv-export', 'storage');
    const ids = (links: Array<{ id: string }>) => links.map(({ id }) => id);

    expect(ids(model.listFeatureLinkedEntitlements('csv-export'))).toEqual([third.id, first.id]);
    expect(
      ids(model.listFeatureLinkedEntitlements('csv-export', { includeEnded: true })),
    ).toEqual([third.id, first.id, second.id]);
  });

  it('refuses a Feature it does not know, and a value of includeEnded that is no boolean', () => {
    const model = linkable();

    refused(() => model.listFeatureLinkedEntitlements('ghost'), 404, 'ListFeatureLinkedEntitlements.NotFound');
    refused(() => model.listFeatureLinkedEntitlements('csv-export', { includeEnded: 'maybe' }), 422, 'UNPROCESSABLE');
  });
});
