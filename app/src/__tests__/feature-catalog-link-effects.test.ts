import { describe, expect, it } from 'vite-plus/test';
import type { FeatureCatalogAppModel } from '../../e2e/app/_support/model/feature-catalog-app-model';
import { AT, refused } from './feature-catalog-test-support';
import { leavesAlone, linkable } from './feature-catalog-link-support';

// What the links change beyond themselves: the lists of Features narrowed by a flag, an entitlement
// or a Release (api/tests/integrations/features/listfeatureslinks_test.go), the warning on archiving
// (archivedwarning_test.go), and what the deletion of a flag, of an entitlement or of a Feature does to
// them (deleteflaglinks_test.go, deleteentitlementlinks_test.go, linkconstraints_test.go).

const slugs = (page: { items: Array<{ slug: string }> }) =>
  page.items.map(({ slug }) => slug);

/** Three Features, the newest first in the lists: audit-log, pdf-export, csv-export. */
function linked() {
  const model = linkable({}, ['csv-export', 'pdf-export', 'audit-log']);
  model.linkFeatureToFlag('csv-export', 'new-dashboard', { role: 'GATING' });
  model.linkFeatureToFlag('pdf-export', 'export-formats');
  model.linkFeatureToEntitlement('csv-export', 'seats');
  model.linkFeatureToEntitlement('pdf-export', 'seats');
  model.linkFeatureToEntitlement('pdf-export', 'storage');
  model.linkFeatureToEntitlement('audit-log', 'seats');

  return model;
}

describe('listFeatures narrowed by a flag, an entitlement or a Release, as its integration tests state it', () => {
  it('keeps the Features live linked to each, newest first', () => {
    const model = linked();

    expect(slugs(model.listFeatures({ flag: 'new-dashboard' }))).toEqual(['csv-export']);
    expect(slugs(model.listFeatures({ entitlement: 'seats' }))).toEqual([
      'audit-log',
      'pdf-export',
      'csv-export',
    ]);
    expect(slugs(model.listFeatures({ entitlement: 'storage' }))).toEqual(['pdf-export']);
  });

  it('asks both of a Feature when both are given', () => {
    const model = linked();

    expect(slugs(model.listFeatures({ entitlement: 'storage', flag: 'export-formats' })))
      .toEqual(['pdf-export']);
    expect(slugs(model.listFeatures({ entitlement: 'storage', flag: 'new-dashboard' })))
      .toEqual([]);
  });

  it('combines with the stage and tag filters', () => {
    const model = linked();
    model.changeFeatureStage('audit-log', { stage: 'ARCHIVED' });
    model.updateFeature('csv-export', {
      name: 'csv-export',
      slug: 'csv-export',
      tags: ['reporting'],
    });

    expect(slugs(model.listFeatures({ entitlement: 'seats', stage: ['ARCHIVED'] })))
      .toEqual(['audit-log']);
    expect(slugs(model.listFeatures({ entitlement: 'seats', tag: ['reporting'] })))
      .toEqual(['csv-export']);
  });

  it('answers a slug nothing has with an empty page, not a 404', () => {
    const model = linked();

    for (const query of [
      { flag: 'no-such-flag' },
      { entitlement: 'no-such-entitlement' },
      { entitlement: 'seats', flag: 'no-such-flag' },
    ]) {
      const page = model.listFeatures(query);
      expect(page).toEqual({ hasMore: false, items: [] });
      expect(page).not.toHaveProperty('nextCursor');
    }
  });

  it('reads an empty value as no filter', () => {
    const model = linked();

    expect(model.listFeatures({ entitlement: '', flag: '' }).items).toHaveLength(3);
    expect(model.listFeatures({ entitlement: null, flag: null }).items).toHaveLength(3);
  });

  it('does not match an ended link, and a flag serves the Feature it is linked to now', () => {
    const model = linked();

    model.unlinkFeatureFromFlag('csv-export', 'new-dashboard');
    model.unlinkFeatureFromEntitlement('csv-export', 'seats');

    expect(slugs(model.listFeatures({ flag: 'new-dashboard' }))).toEqual([]);
    expect(slugs(model.listFeatures({ entitlement: 'seats' }))).toEqual(['audit-log', 'pdf-export']);
    model.linkFeatureToFlag('audit-log', 'new-dashboard');
    expect(slugs(model.listFeatures({ flag: 'new-dashboard' }))).toEqual(['audit-log']);
  });

  it('finds a renamed flag by its new slug', () => {
    let flags = [{ id: 'flag-1', name: 'New dashboard', slug: 'new-dashboard', type: 'boolean' as const }];
    const model = linkable();
    model.linkFlags(() => flags);
    model.linkFeatureToFlag('csv-export', 'new-dashboard');

    flags = flags.map((flag) => ({ ...flag, slug: 'dashboard-v2' }));

    expect(slugs(model.listFeatures({ flag: 'dashboard-v2' }))).toEqual(['csv-export']);
    expect(slugs(model.listFeatures({ flag: 'new-dashboard' }))).toEqual([]);
  });

  it('follows the list, page after page, under a filter', () => {
    const model = linked();
    const walk = (limit: number) => {
      const pages: string[][] = [];
      let cursor: string | undefined;
      do {
        const page = model.listFeatures({ cursor, entitlement: 'seats', limit });
        pages.push(slugs(page));
        cursor = page.nextCursor;
      } while (cursor);

      return pages;
    };

    expect(walk(1)).toEqual([['audit-log'], ['pdf-export'], ['csv-export']]);
    expect(walk(2)).toEqual([['audit-log', 'pdf-export'], ['csv-export']]);
    const first = model.listFeatures({ entitlement: 'seats', limit: 1 });
    expect(slugs(model.listFeatures({ cursor: first.nextCursor }))).toEqual(['pdf-export', 'csv-export']);
  });

  it('answers each Feature as a read does', () => {
    const model = linked();

    for (const feature of model.listFeatures({ entitlement: 'seats' }).items) {
      expect(feature).toEqual(model.getFeature(feature.slug));
    }
  });

  it.each(['a', 'New-Dashboard', '-flag', 'seats-', 'with space', 'x'.repeat(101)])(
    'refuses the slug %j, which is out of bounds',
    (slug) => {
      const model = linked();

      for (const name of ['flag', 'entitlement', 'release'] as const) {
        const problem = refused(() => model.listFeatures({ [name]: slug }), 422, 'UNPROCESSABLE');
        expect(problem.errors?.[0]?.location).toBe(`query.${name}`);
      }
    },
  );
});

describe('archiving a Feature, as its integration tests state it', () => {
  const archive = (model: FeatureCatalogAppModel, slug = 'csv-export') =>
    model.changeFeatureStage(slug, { stage: 'ARCHIVED' }).warnings;

  it('warns of the Instances granted an entitlement it is linked to, each counted once', () => {
    const model = linked();
    model.setGrantedInstances('seats', ['acme', 'globex']);
    model.setGrantedInstances('storage', ['globex', 'initech']);
    model.setGrantedInstances('ai-credits', ['elsewhere']);

    expect(archive(model, 'pdf-export')).toEqual([
      {
        code: 'ARCHIVED_WITH_GRANTED_INSTANCES',
        instanceCount: 3,
        message: '3 Instances are still granted an entitlement this Feature is linked to.',
      },
    ]);
  });

  it('says the count in the singular for one', () => {
    const model = linked();
    model.setGrantedInstances('seats', ['acme']);

    expect(archive(model)[0]).toMatchObject({
      instanceCount: 1,
      message: '1 Instance is still granted an entitlement this Feature is linked to.',
    });
  });

  it('does not warn when no Instance is granted, when the Feature has no linked entitlement or when the link ended', () => {
    const model = linked();

    expect(archive(model)).toEqual([]);

    const other = linked();
    other.setGrantedInstances('seats', ['acme']);
    other.unlinkFeatureFromEntitlement('csv-export', 'seats');
    expect(archive(other)).toEqual([]);

    const none = linkable();
    none.setGrantedInstances('seats', ['acme']);
    none.linkFeatureToFlag('csv-export', 'new-dashboard');
    expect(archive(none)).toEqual([]);
  });

  it('asks only of a move to ARCHIVED, and answers it each time, recording it nowhere', () => {
    const model = linked();
    model.setGrantedInstances('seats', ['acme']);

    expect(model.changeFeatureStage('csv-export', { stage: 'DEPRECATED' }).warnings).toEqual([]);
    expect(archive(model)).toHaveLength(1);
    expect(model.changeFeatureStage('csv-export', { stage: 'GA' }).warnings.map(({ code }) => code))
      .not.toContain('ARCHIVED_WITH_GRANTED_INSTANCES');
    expect(archive(model)).toHaveLength(1);
    expect(
      JSON.stringify(model.listFeatureHistory('csv-export')),
    ).not.toContain('ARCHIVED_WITH_GRANTED_INSTANCES');
  });

  it('asks nothing of a refused move and writes nothing', () => {
    const model = linked();
    model.setGrantedInstances('seats', ['acme']);
    archive(model);

    leavesAlone(model, () => {
      refused(
        () => model.changeFeatureStage('csv-export', { stage: 'ARCHIVED' }),
        409,
        'ChangeFeatureStage.AlreadyInStage',
      );
    });
  });

  it('counts at the move: what is granted later changes the next answer', () => {
    const model = linked();

    expect(archive(model)).toEqual([]);
    model.changeFeatureStage('csv-export', { stage: 'GA' });
    model.setGrantedInstances('seats', ['acme', 'globex']);
    expect(archive(model)[0]).toMatchObject({ instanceCount: 2 });
  });
});

describe('a deleted flag, an entitlement or a Feature, as the integration tests of the API state it', () => {
  it('ends the live link of a deleted flag, records it with the role the link had, and frees every id', () => {
    const model = linkable();
    model.linkFeatureToFlag('csv-export', 'new-dashboard', { role: 'ROLLOUT' });
    model.linkFeatureToFlag('pdf-export', 'export-formats');
    model.unlinkFeatureFromFlag('pdf-export', 'export-formats');
    const clock = model.now();

    model.flagDeleted({ id: 'flag-1', name: 'New dashboard', slug: 'new-dashboard' });
    model.flagDeleted({ id: 'flag-2', name: 'Export formats', slug: 'export-formats' });

    const [ended] = model.listFeatureLinkedFlags('csv-export', { includeEnded: true });
    expect(ended).toMatchObject({
      endedAs: 'DELETED',
      endedAt: new Date(Date.parse(clock) + 60_000).toISOString(),
      flag: { id: null, name: 'New dashboard', slug: 'new-dashboard', type: null },
      role: 'ROLLOUT',
    });
    expect(model.listFeatureHistory('csv-export').items[0]?.flagLink).toEqual({
      action: 'DELETED',
      flag: { id: null, name: 'New dashboard', slug: 'new-dashboard' },
      fromRole: null,
      role: 'ROLLOUT',
    });
    // The link an unlink ended earlier loses its id too, and so does its entry; nothing is written for it.
    expect(model.listFeatureLinkedFlags('pdf-export', { includeEnded: true })[0]).toMatchObject({
      endedAs: 'UNLINKED',
      flag: { id: null, slug: 'export-formats' },
    });
    expect(
      model.listFeatureHistory('pdf-export').items.map(({ flagLink }) => flagLink?.flag.id),
    ).toEqual([null, null, undefined]);
    expect(model.listFeatureHistory('pdf-export').items).toHaveLength(3);
    expect(() => model.linkFeatureToFlag('csv-export', 'new-dashboard')).toThrow(/not found/);
  });

  it('writes nothing for a flag no Feature is live linked to', () => {
    const model = linkable();
    model.linkFeatureToFlag('csv-export', 'export-formats');
    model.unlinkFeatureFromFlag('csv-export', 'export-formats');
    const before = model.listFeatureHistory('csv-export').items.length;
    const clock = model.now();

    model.flagDeleted({ id: 'flag-3', name: 'Free flag', slug: 'free-flag' });
    model.flagDeleted({ id: 'flag-2', name: 'Export formats', slug: 'export-formats' });

    expect(model.now()).toBe(clock);
    expect(model.listFeatureHistory('csv-export').items).toHaveLength(before);
  });

  it('ends the links of an entitlement to every Feature, in the order of their ids, at one instant', () => {
    const model = linkable({}, ['csv-export', 'pdf-export', 'audit-log']);
    // Linked in another order than the ids.
    model.linkFeatureToEntitlement('pdf-export', 'seats');
    model.linkFeatureToEntitlement('audit-log', 'seats');
    model.linkFeatureToEntitlement('csv-export', 'seats');
    model.linkFeatureToEntitlement('csv-export', 'storage');

    model.entitlementDeleted({ id: 'entitlement-1', name: 'Seats', slug: 'seats' });

    const ended = ['csv-export', 'pdf-export', 'audit-log'].map((slug) => {
      const [first] = model.listFeatureHistory(slug).items;

      return [slug, first?.entitlementLink?.action, first?.entitlementLink?.entitlement.id, first?.occurredAt];
    });
    const instants = new Set(ended.map(([, , , at]) => at));
    expect(instants.size).toBe(1);
    expect(ended.map(([slug, action, id]) => [slug, action, id])).toEqual([
      ['csv-export', 'DELETED', null],
      ['pdf-export', 'DELETED', null],
      ['audit-log', 'DELETED', null],
    ]);
    expect(model.listFeatureLinkedEntitlements('csv-export').map(({ entitlement }) => entitlement.slug))
      .toEqual(['storage']);
    expect(model.listFeatureLinkedEntitlements('csv-export', { includeEnded: true })[1]).toMatchObject({
      endedAs: 'DELETED',
      entitlement: { id: null, name: 'Seats', type: null },
    });
  });

  it('takes the links of a deleted Feature with it, and frees its flags', () => {
    const model = linkable();
    model.linkFeatureToFlag('csv-export', 'new-dashboard');
    model.linkFeatureToEntitlement('csv-export', 'seats');
    refused(() => model.linkFeatureToFlag('pdf-export', 'new-dashboard'), 409, 'LinkFeatureToFlag.FlagLinkedElsewhere');

    model.deleteFeature('csv-export');

    expect(model.linkFeatureToFlag('pdf-export', 'new-dashboard').role).toBeNull();
    expect(model.snapshot().flagLinks).not.toHaveProperty('csv-export');
    expect(slugs(model.listFeatures({ entitlement: 'seats' }))).toEqual([]);
    model.createFeature({ name: 'CSV export', slug: 'csv-export' });
    expect(model.listFeatureLinkedFlags('csv-export', { includeEnded: true })).toEqual([]);
  });

  it('dates each fact a minute after the last', () => {
    const model = linkable();
    model.linkFeatureToFlag('csv-export', 'new-dashboard');
    model.linkFeatureToEntitlement('csv-export', 'seats');

    expect(model.listFeatureHistory('csv-export').items.map(({ occurredAt }) => occurredAt))
      .toEqual([AT[3], AT[2], AT[0]]);
  });
});
