import { describe, expect, it } from 'vite-plus/test';
import {
  buildFeatureEntitlementLink,
  buildFeatureFlagLink,
  buildFeatureHistoryEntry,
  buildFeatureRecord,
  featureSeedOf,
  GRACE,
} from '../../e2e/app/_support/fixtures';
import { FeatureCatalogAppModel } from '../../e2e/app/_support/model/feature-catalog-app-model';
import { createFeatureLinksCatalogModel } from '../../e2e/app/feature-catalog/feature-catalog.scenarios';
import {
  FREE_FLAGS,
  LINKED_FEATURES,
} from '../../e2e/app/feature-catalog/feature-catalog.links-world';
import { createFeatureCatalogModel } from '../../e2e/app/feature-catalog/feature-catalog.scenarios';
import { refused } from './feature-catalog-test-support';
import { catalog } from './feature-catalog-test-support';
import { ENTITLEMENTS, FLAGS, linkable } from './feature-catalog-link-support';

// The links as a seed tells them, as the builders write them, and as the mocks save and restore
// them; and the Features that the scenario of the links holds.

const CREATED = '2026-01-01T09:00:00.000Z';
const at = (day: number) => `2026-01-${String(day).padStart(2, '0')}T09:00:00.000Z`;
const flag = (slug: string, id: string | null = `flag-${slug}`) => ({
  id,
  name: slug,
  slug,
});

describe('buildFeatureHistoryEntry for the links', () => {
  it('is a FLAG_LINK entry with a flagLink and an ENTITLEMENT_LINK entry with an entitlementLink', () => {
    const flagLink = buildFeatureHistoryEntry({
      flagLink: { action: 'LINKED', flag: flag('a'), fromRole: null, role: 'GATING' },
      id: 'e1',
    });
    const entitlementLink = buildFeatureHistoryEntry({
      entitlementLink: { action: 'LINKED', entitlement: flag('seats') },
      id: 'e2',
    });

    expect(flagLink.kind).toBe('FLAG_LINK');
    expect(entitlementLink.kind).toBe('ENTITLEMENT_LINK');
    expect(flagLink).not.toHaveProperty('entitlementLink');
  });
});

describe('buildFeatureFlagLink and buildFeatureEntitlementLink', () => {
  it('build a live link from a slug alone: no end, the type known, the role none', () => {
    expect(buildFeatureFlagLink({ flag: { slug: 'new-dashboard' } })).toEqual({
      endedAs: null,
      endedAt: null,
      endedBy: null,
      flag: { id: 'feature-flag-new-dashboard', name: 'new-dashboard', slug: 'new-dashboard', type: 'boolean' },
      id: 'link-to-new-dashboard',
      linkedAt: CREATED.replace('01-01T09', '03-01T09'),
      linkedBy: { id: 'user-e2e', name: 'E2E Tester' },
      role: null,
    });
    expect(buildFeatureEntitlementLink({ entitlement: { slug: 'seats', type: 'NUMBER' } }))
      .toMatchObject({
        endedAs: null,
        entitlement: { id: 'entitlement-seats', slug: 'seats', type: 'NUMBER' },
      });
  });

  it('build an ended link with the author of its end, and no type, whatever the type said', () => {
    const ended = buildFeatureFlagLink({
      ended: { as: 'UNLINKED', at: at(5), by: GRACE },
      flag: { slug: 'a', type: 'string' },
      role: 'ROLLOUT',
    });

    expect(ended).toMatchObject({
      endedAs: 'UNLINKED',
      endedAt: at(5),
      endedBy: GRACE,
      flag: { type: null },
      role: 'ROLLOUT',
    });
    expect(
      buildFeatureEntitlementLink({
        ended: { as: 'DELETED', at: at(5) },
        entitlement: { id: null, slug: 'seats' },
      }),
    ).toMatchObject({ endedAs: 'DELETED', entitlement: { id: null, type: null } });
  });
});

describe('buildFeatureRecord with links', () => {
  const told = () =>
    buildFeatureRecord({
      name: 'A',
      slug: 'aa',
      steps: [
        { at: at(1), stage: [null, 'PLANNED'] },
        { at: at(2), flagLink: { action: 'LINKED', flag: { ...flag('a'), type: 'string' }, role: 'GATING' } },
        { at: at(3), flagLink: { action: 'ROLE_CHANGED', flag: flag('a'), fromRole: 'GATING', role: 'ROLLOUT' } },
        { at: at(4), flagLink: { action: 'LINKED', flag: flag('b') } },
        { at: at(5), flagLink: { action: 'UNLINKED', flag: flag('b') } },
        { at: at(6), entitlementLink: { action: 'LINKED', entitlement: { ...flag('seats'), type: 'NUMBER' } } },
        { at: at(7), entitlementLink: { action: 'DELETED', entitlement: flag('seats', null) } },
      ],
    });

  it('tells the links its entries leave, live and ended, in the order they were made', () => {
    const { entitlementLinks, flagLinks } = told();

    expect(flagLinks.map(({ endedAs, flag: named, role }) => [named.slug, role, endedAs, named.type]))
      .toEqual([
        ['a', 'ROLLOUT', null, 'string'],
        ['b', null, 'UNLINKED', null],
      ]);
    expect(flagLinks[0]).toMatchObject({ id: 'aa-flag-link-1', linkedAt: at(2) });
    expect(entitlementLinks).toHaveLength(1);
    expect(entitlementLinks[0]).toMatchObject({
      endedAs: 'DELETED',
      endedAt: at(7),
      entitlement: { id: null, type: null },
    });
  });

  it('leaves the Feature as the last thing that changed it left it: a link never moves updatedAt', () => {
    expect(told().feature).toMatchObject({ deletable: true, stage: 'PLANNED', updatedAt: at(1) });
  });

  it('gives a model a seed it takes without a word, and tells back', () => {
    const model = new FeatureCatalogAppModel(featureSeedOf([told()]));

    expect(model.listFeatureLinkedFlags('aa', { includeEnded: true })).toEqual(told().flagLinks);
    expect(model.listFeatureLinkedEntitlements('aa')).toEqual([]);
    expect(model.listFeatureHistory('aa').items).toHaveLength(7);
  });

  it('leaves the seed of a Feature with no link as it was', () => {
    const seed = featureSeedOf([
      buildFeatureRecord({ name: 'A', slug: 'aa', steps: [{ at: at(1), stage: [null, 'PLANNED'] }] }),
    ]);

    expect(Object.keys(seed).sort()).toEqual(['features', 'history']);
  });

  it('refuses a journal that links what it has linked, or unlinks what it has not', () => {
    const steps = (...links: Array<Record<string, unknown>>) => [
      { at: at(1), stage: [null, 'PLANNED'] as const },
      ...links.map((link, index) => ({ at: at(2 + index), ...link })),
    ];

    expect(() =>
      buildFeatureRecord({
        name: 'A',
        slug: 'aa',
        steps: steps(
          { flagLink: { action: 'LINKED', flag: flag('a') } },
          { flagLink: { action: 'LINKED', flag: flag('a') } },
        ) as never,
      }),
    ).toThrow(/a is linked already/);
    expect(() =>
      buildFeatureRecord({
        name: 'A',
        slug: 'aa',
        steps: steps({ entitlementLink: { action: 'UNLINKED', entitlement: flag('seats') } }) as never,
      }),
    ).toThrow(/seats is not linked/);
  });
});

describe('the links of a seed', () => {
  const record = () =>
    buildFeatureRecord({
      name: 'A',
      slug: 'aa',
      steps: [
        { at: at(1), stage: [null, 'PLANNED'] },
        { at: at(2), flagLink: { action: 'LINKED', flag: flag('a'), role: 'GATING' } },
      ],
    });

  it('is taken as told, and each Feature gets its own', () => {
    const model = catalog(featureSeedOf([record()]));

    expect(model.listFeatureLinkedFlags('aa')[0]?.role).toBe('GATING');
    expect(() => model.linkFeatureToFlag('aa', 'a')).toThrow(/not found/);
  });

  it('refuses a link whose entry is missing, and an entry whose link is missing', () => {
    const { feature, flagLinks, history } = record();

    expect(() =>
      catalog({ features: [feature], flagLinks: { aa: flagLinks }, history: { aa: history.slice(0, 1) } }),
    ).toThrow(/do not tell the same links/);
    expect(() => catalog({ features: [feature], history: { aa: history } })).toThrow(
      /do not tell the same links/,
    );
  });

  it('refuses links of a Feature that is not there, and a link that says it is live and is not', () => {
    const { feature, flagLinks, history } = record();
    const [link] = flagLinks;
    if (!link) {
      throw new Error('no link');
    }

    expect(() =>
      catalog({ features: [feature], flagLinks: { ghost: flagLinks }, history: { aa: history } }),
    ).toThrow(/links of "ghost" are those of no Feature/);
    expect(() =>
      catalog({
        features: [feature],
        flagLinks: { aa: [{ ...link, endedBy: { id: 'u', name: 'U' } }] },
        history: { aa: history },
      }),
    ).toThrow(/that is ended or names no feature flag/);
    expect(() =>
      catalog({
        features: [feature],
        flagLinks: { aa: [{ ...link, endedAs: 'UNLINKED', endedAt: at(3), endedBy: { id: 'u', name: 'U' } }] },
        history: { aa: history },
      }),
    ).toThrow(/ended link/);
  });

  it('refuses a flag live linked to two Features, and an entitlement live linked twice to one', () => {
    const one = record();
    const two = buildFeatureRecord({
      name: 'B',
      slug: 'bb',
      steps: [
        { at: at(1), stage: [null, 'PLANNED'] },
        { at: at(2), flagLink: { action: 'LINKED', flag: flag('a'), role: 'ROLLOUT' } },
      ],
    });

    expect(() => catalog(featureSeedOf([one, two]))).toThrow(
      /"flag-a" is linked live to more than one Feature/,
    );
    expect(() =>
      buildFeatureRecord({
        name: 'C',
        slug: 'cc',
        steps: [
          { at: at(1), stage: [null, 'PLANNED'] },
          { at: at(2), entitlementLink: { action: 'LINKED', entitlement: flag('seats') } },
          { at: at(3), entitlementLink: { action: 'LINKED', entitlement: flag('seats') } },
        ],
      }),
    ).toThrow(/linked already/);
  });

  it('refuses two links of one id, and two flags of one slug', () => {
    const { feature, flagLinks, history } = record();
    const twice = buildFeatureRecord({
      name: 'B',
      slug: 'bb',
      steps: [
        { at: at(1), stage: [null, 'PLANNED'] },
        { at: at(2), flagLink: { action: 'LINKED', flag: flag('other'), role: 'ROLLOUT' } },
      ],
    });
    const [first] = flagLinks;
    const [second] = twice.flagLinks;
    if (!first || !second) {
      throw new Error('no link');
    }

    expect(() =>
      catalog({
        features: [feature, twice.feature],
        flagLinks: { aa: flagLinks, bb: [{ ...second, id: first.id }] },
        history: { aa: history, bb: twice.history },
      }),
    ).toThrow(/two feature flag links have the id/);
    expect(() => catalog({ flags: [FLAGS[0] ?? flag('x') as never, FLAGS[0] ?? flag('x') as never] })).toThrow(
      /two feature flags have the id/,
    );
  });
});

describe('the state the mocks save and restore, with the links', () => {
  const model = () => {
    const made = linkable({ grantedInstances: { seats: ['acme'] } });
    made.linkFeatureToFlag('csv-export', 'new-dashboard', { role: 'GATING' });
    made.linkFeatureToEntitlement('csv-export', 'seats');
    made.linkFeatureToEntitlement('pdf-export', 'storage');
    made.unlinkFeatureFromEntitlement('pdf-export', 'storage');

    return made;
  };

  it('is what the model holds, and brings back a model that holds it', () => {
    const written = model();
    const state = JSON.parse(JSON.stringify(written.serializeForMsw()));

    const restored = FeatureCatalogAppModel.fromSerialized(state);

    expect(restored.serializeForMsw()).toEqual(state);
    expect(restored.snapshot()).toEqual(written.snapshot());
    expect(restored.changeFeatureStage('csv-export', { stage: 'ARCHIVED' }).warnings)
      .toMatchObject([{ instanceCount: 1 }]);
  });

  it('goes on where the model left off: a new link has an id no link has had', () => {
    const written = model();
    const restored = FeatureCatalogAppModel.fromSerialized(
      JSON.parse(JSON.stringify(written.serializeForMsw())),
    );
    const before = new Set(
      Object.values(restored.snapshot().entitlementLinks).flatMap((links) => links.map(({ id }) => id)),
    );

    const next = restored.linkFeatureToEntitlement('pdf-export', 'storage');

    expect(before.has(next.id)).toBe(false);
  });

  it('loads a world stored before the links, as one with none', () => {
    const state = JSON.parse(JSON.stringify(createFeatureCatalogModel().serializeForMsw()));
    for (const member of ['aiDisabled', 'entitlementLinks', 'entitlements', 'flagLinks', 'flags', 'grantedInstances']) {
      delete state[member];
    }

    const restored = FeatureCatalogAppModel.fromSerialized(state);

    expect(restored.listFeatureLinkedFlags('csv-export')).toEqual([]);
    refused(() => restored.linkFeatureToFlag('csv-export', 'new-dashboard'), 404, 'LinkFeatureToFlag.FlagNotFound');
  });

  it('keeps an armed refusal of a link operation, countdown included', () => {
    const armed = linkable();
    armed.setNextProblem('listFeatureLinkedFlags', {
      code: 'ListFeatureLinkedFlags.NotFound',
      detail: 'Feature "csv-export" not found',
      status: 404,
    });
    const restored = FeatureCatalogAppModel.fromSerialized(
      JSON.parse(JSON.stringify(armed.serializeForMsw())),
    );

    refused(() => restored.listFeatureLinkedFlags('csv-export'), 404, 'ListFeatureLinkedFlags.NotFound');
    expect(restored.listFeatureLinkedFlags('csv-export')).toEqual([]);
  });
});

describe('the scenario of the Features with links', () => {
  const world = () => createFeatureLinksCatalogModel();

  it('holds the eleven Features of the default scenario, unchanged, and three that are linked', () => {
    const base = createFeatureCatalogModel().snapshot();
    const linked = world().snapshot();

    expect(linked.features).toHaveLength(14);
    for (const feature of base.features) {
      expect(linked.features.find(({ slug }) => slug === feature.slug)).toEqual(feature);
      expect(linked.history[feature.slug]).toEqual(base.history[feature.slug]);
    }
    expect(Object.keys(linked.flagLinks).sort()).toEqual(['bulk-import', 'new-checkout']);
    expect(Object.keys(linked.entitlementLinks).sort()).toEqual(['bulk-import', 'team-workspaces']);
  });

  it('links a Feature to flags in the four roles and in none', () => {
    expect(
      world()
        .listFeatureLinkedFlags(LINKED_FEATURES.severalFlags.slug)
        .map(({ flag: named, role }) => [named.slug, role]),
    ).toEqual([
      ['checkout-banner', null],
      ['checkout-kill-switch', 'KILL_SWITCH'],
      ['checkout-experiment', 'AB_TEST'],
      ['checkout-rollout', 'ROLLOUT'],
      ['new-checkout-flow', 'GATING'],
    ]);
  });

  it('has a link of each kind that ended, beside a live one', () => {
    const model = world();
    const flags = model.listFeatureLinkedFlags('bulk-import', { includeEnded: true });
    const entitlements = model.listFeatureLinkedEntitlements('bulk-import', { includeEnded: true });

    expect(flags.map(({ endedAs, flag: named }) => [named.slug, endedAs, named.id === null])).toEqual([
      ['import-beta', null, false],
      ['import-wizard', 'UNLINKED', false],
      ['legacy-importer', 'DELETED', true],
    ]);
    expect(entitlements.map(({ endedAs, entitlement }) => [entitlement.slug, endedAs, entitlement.id === null]))
      .toEqual([
        ['import-rows', 'UNLINKED', false],
        ['import-quota', 'DELETED', true],
      ]);
  });

  it('serves a flag to one Feature, so that another cannot link it, and has flags that are free', () => {
    const model = world();

    const problem = refused(
      () => model.linkFeatureToFlag('csv-export', 'new-checkout-flow'),
      409,
      'LinkFeatureToFlag.FlagLinkedElsewhere',
    );
    expect(problem.message).toContain('"new-checkout"');
    for (const slug of FREE_FLAGS) {
      expect(model.linkFeatureToFlag('csv-export', slug).flag.slug).toBe(slug);
      model.unlinkFeatureFromFlag('csv-export', slug);
    }
  });

  it('warns on archiving the Feature whose entitlements Instances are granted', () => {
    const model = world();

    expect(model.changeFeatureStage('team-workspaces', { stage: 'ARCHIVED' }).warnings).toEqual([
      {
        code: 'ARCHIVED_WITH_GRANTED_INSTANCES',
        instanceCount: 3,
        message: '3 Instances are still granted an entitlement this Feature is linked to.',
      },
    ]);
    expect(model.changeFeatureStage('saved-views', { stage: 'GA' }).warnings.map(({ code }) => code))
      .toEqual(['GA_WITHOUT_CARRIER']);
  });

  it('knows entitlements a Feature cannot be linked to: a combined one', () => {
    refused(
      () => world().linkFeatureToEntitlement('csv-export', 'total-usage'),
      422,
      'LinkFeatureToEntitlement.EntitlementIsCombined',
    );
    expect(ENTITLEMENTS.length).toBeGreaterThan(0);
  });
});
