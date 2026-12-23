import { describe, expect, it } from 'vite-plus/test';
import type { FeatureCatalogAppModel } from '../../e2e/app/_support/model/feature-catalog-app-model';
import { createFeatureLinksCatalogModel } from '../../e2e/app/feature-catalog/feature-catalog.scenarios';
import { createStagedReleaseModel } from '../../e2e/app/release-management/release-management.scenarios';
import { catalog, refused } from './feature-catalog-test-support';

// What the integration tests of the API state about the reads of a Feature by the Releases named
// as carrying it (api/tests/integrations/features/listfeaturesreleaselinks_test.go and
// carryingzoneswarning_test.go), played on the model: the filter of the list and the warnings of a
// change of stage. The Releases and the zones are those of the model that serves them: v1.4.0 runs
// on both production zones, and ran on staging before it moved on to v1.5.0-rc1; v1.3.0 ran on
// production; v1.6.0 never was deployed, and the sandbox runs nothing.

const SEATS = { id: 'entitlement-seats', name: 'Seats', slug: 'seats' };
const FLAG = { id: 'flag-dash', name: 'New dashboard', slug: 'new-dashboard' };
const V130 = 'release-1-3-0';
const V140 = 'release-1-4-0';
const RC = 'release-1-5-0-rc1';
const V160 = 'release-1-6-0';

const PRODUCTION = [
  { name: 'Production EU', slug: 'production-eu' },
  { name: 'Production US', slug: 'production-us' },
];
const STAGING = { name: 'Staging', slug: 'staging' };

const GA_WARNING = {
  code: 'GA_WITHOUT_CARRIER',
  message:
    'Nothing records where this Feature is carried: no Release is named for it, and no change of its stage names the Release it came with.',
};
const zonesWarning = (zones: Array<{ name: string; slug: string }>) => ({
  code: 'ARCHIVED_WITH_CARRYING_ZONES',
  message:
    zones.length === 1
      ? '1 deployment zone currently runs a Release linked to this Feature.'
      : `${zones.length} deployment zones currently run a Release linked to this Feature.`,
  zoneCount: zones.length,
  zones,
});

/** Features served beside the Releases and the zones, as a page that serves them all links them. */
function served(features = ['csv-export', 'pdf-export']) {
  const releases = createStagedReleaseModel();
  const model = catalog({
    entitlements: [{ ...SEATS, type: 'NUMBER' }],
    flags: [{ ...FLAG, type: 'boolean' }],
    grantedInstances: { seats: ['acme-production'] },
  });
  model.linkReleases(() => releases.listReleases());
  model.linkZones(() => releases.listDeploymentZones());
  for (const slug of features) {
    model.createFeature({ name: slug, slug });
  }

  return { model, releases };
}

const listed = (model: FeatureCatalogAppModel, release: string) =>
  model.listFeatures({ release }).items.map(({ slug }) => slug);

/** The warnings of an archive, of a Feature that may be archived already. */
function archive(
  model: FeatureCatalogAppModel,
  feature = 'csv-export',
  options?: { zonesReadable: boolean },
) {
  if (model.getFeature(feature).stage === 'ARCHIVED') {
    model.changeFeatureStage(feature, { stage: 'PLANNED' });
  }

  return model.changeFeatureStage(feature, { stage: 'ARCHIVED' }, options)
    .warnings;
}

describe('the list of Features narrowed by a Release', () => {
  it('keeps the Features with a live entry naming it, newest first', () => {
    const { model } = served(['webhooks', 'csv-export', 'pdf-export']);
    model.linkFeatureToRelease('csv-export', V140);
    model.linkFeatureToRelease('pdf-export', V140);
    model.linkFeatureToRelease('pdf-export', V160);

    expect(listed(model, V140)).toEqual(['pdf-export', 'csv-export']);
    expect(listed(model, V160)).toEqual(['pdf-export']);
    expect(listed(model, V130)).toEqual([]);
    expect(model.listFeatures({ release: V160 }).items).toEqual([
      model.getFeature('pdf-export'),
    ]);
  });

  it('does not count an entry that has ended, which is kept', () => {
    const { model } = served();
    model.linkFeatureToRelease('csv-export', V140);
    model.linkFeatureToRelease('pdf-export', V140);
    model.unlinkFeatureFromRelease('pdf-export', V140);

    expect(listed(model, V140)).toEqual(['csv-export']);
    expect(
      model.listFeatureLinkedReleases('pdf-export', { includeEnded: true }),
    ).toHaveLength(1);
  });

  it('does not count a Release that only a change of stage names', () => {
    const { model } = served();
    model.changeFeatureStage('csv-export', {
      releaseSlug: V140,
      stage: 'BETA',
    });

    expect(listed(model, V140)).toEqual([]);
  });

  it('is an empty page, not a refusal, for a slug no Release has', () => {
    const { model } = served();
    model.linkFeatureToRelease('csv-export', V140);

    expect(model.listFeatures({ release: 'no-such-release' })).toEqual({
      hasMore: false,
      items: [],
    });
  });

  it('holds with the other filters', () => {
    const { model } = served(['audit-log', 'csv-export', 'pdf-export']);
    model.linkFeatureToRelease('csv-export', V140);
    model.linkFeatureToRelease('pdf-export', V140);
    model.linkFeatureToFlag('csv-export', 'new-dashboard');
    model.linkFeatureToEntitlement('pdf-export', 'seats');
    model.linkFeatureToEntitlement('audit-log', 'seats');
    model.changeFeatureStage('pdf-export', { stage: 'GA' });
    const slugsOf = (query: Parameters<typeof model.listFeatures>[0]) =>
      model.listFeatures(query).items.map(({ slug }) => slug);

    expect(slugsOf({ release: V140, stage: ['GA'] })).toEqual(['pdf-export']);
    expect(slugsOf({ flag: 'new-dashboard', release: V140 })).toEqual([
      'csv-export',
    ]);
    expect(slugsOf({ entitlement: 'seats', release: V140 })).toEqual([
      'pdf-export',
    ]);
    expect(slugsOf({ release: V140, tag: ['export'] })).toEqual([]);
  });

  it('takes no value as no filter, and refuses a slug out of bounds', () => {
    const { model } = served();

    expect(model.listFeatures({ release: '' }).items).toHaveLength(2);
    expect(model.listFeatures({ release: 'r'.repeat(100) }).items).toEqual([]);
    for (const release of ['a', 'V2-4-0', '-v2', 'v2-', 'r'.repeat(101)]) {
      refused(() => model.listFeatures({ release }), 422, 'UNPROCESSABLE');
    }
  });

  it('follows the id: a Release declared again under the same slug and version is another one', () => {
    const { model, releases } = served();
    const made = model.linkFeatureToRelease('csv-export', V160);
    model.releaseDeleted({
      ...releases.deleteRelease(V160),
      slug: V160,
    });
    const again = releases.createRelease({ slug: V160, version: 'v1.6.0' });

    expect(again.slug).toBe(V160);
    expect(listed(model, V160)).toEqual([]);
    expect(model.listFeatureLinkedReleases('csv-export')).toEqual([]);
    refused(
      () => model.unlinkFeatureFromRelease('csv-export', V160),
      404,
      'UnlinkFeatureFromRelease.NotLinked',
    );

    const renamed = model.linkFeatureToRelease('csv-export', V160);

    expect(renamed.id).not.toBe(made.id);
    expect(renamed.release.id).toBe(again.id);
    expect(
      model
        .listFeatureLinkedReleases('csv-export', { includeEnded: true })
        .map(({ endedAs, id, release }) => [id, release.id, endedAs]),
    ).toEqual([
      [renamed.id, again.id, null],
      [made.id, null, 'DELETED'],
    ]);
    expect(listed(model, V160)).toEqual(['csv-export']);
  });
});

describe('a move to GA, and the Releases named for the Feature', () => {
  const toGa = (model: FeatureCatalogAppModel) =>
    model.changeFeatureStage('csv-export', { stage: 'GA' }).warnings;

  it('warns when none is named and no change of stage names one', () => {
    expect(toGa(served().model)).toEqual([GA_WARNING]);
  });

  it('is silent while a live entry names a Release', () => {
    const { model } = served();
    model.linkFeatureToRelease('csv-export', V160);

    expect(toGa(model)).toEqual([]);
  });

  it('warns when the only entry has ended', () => {
    const { model } = served();
    model.linkFeatureToRelease('csv-export', V140);
    model.unlinkFeatureFromRelease('csv-export', V140);
    // Another Feature still names it: its entry is not this one's.
    model.linkFeatureToRelease('pdf-export', V140);

    expect(toGa(model)).toEqual([GA_WARNING]);
  });
});

describe('a move to ARCHIVED, and the zones that run a Release named for the Feature', () => {
  it('counts and names the zones whose current Release is named, by a live entry', () => {
    const { model } = served();
    model.linkFeatureToRelease('csv-export', V140);

    // Staging ran v1.4.0 too, and has since moved on.
    expect(archive(model)).toEqual([zonesWarning(PRODUCTION)]);
  });

  it('says one zone in the singular', () => {
    const { model } = served();
    model.linkFeatureToRelease('csv-export', RC);

    expect(archive(model)).toEqual([zonesWarning([STAGING])]);
  });

  it('reads the current Release of a zone alone, not what it ran', () => {
    const { model, releases } = served();
    model.linkFeatureToRelease('csv-export', V130);

    // Both production zones ran v1.3.0.
    expect(archive(model)).toEqual([]);

    // Rolled back to the Release that is named: it runs it again.
    releases.updateDeploymentZone('staging', {
      description: 'Pre-production validation environment',
      name: 'Staging',
      releaseId: V130,
      type: 'staging',
    });
    expect(archive(model)).toEqual([zonesWarning([STAGING])]);
  });

  it('does not count a zone that was never deployed, nor a Release nothing runs', () => {
    const { model } = served();
    model.linkFeatureToRelease('csv-export', V160);

    expect(archive(model)).toEqual([]);
  });

  it('does not count an entry that has ended, nor a Release a change of stage alone names', () => {
    const { model } = served();
    model.linkFeatureToRelease('csv-export', V140);
    model.unlinkFeatureFromRelease('csv-export', V140);
    model.changeFeatureStage('csv-export', {
      releaseSlug: V140,
      stage: 'BETA',
    });

    expect(archive(model)).toEqual([]);
  });

  it('names the zones by name, then by id', () => {
    const { model, releases } = served();
    model.linkFeatureToRelease('csv-export', RC);
    // Declared in neither order.
    for (const [name, slug] of [
      ['Zulu', 'a-zulu'],
      ['Alpha', 'n-alpha'],
      ['Alpha', 'm-alpha'],
    ] as const) {
      releases.createDeploymentZone({
        description: 'A zone',
        name,
        releaseId: RC,
        slug,
        type: 'production',
      });
    }
    const alphas = releases
      .listDeploymentZones()
      .filter(({ name }) => name === 'Alpha')
      .sort((left, right) => (left.id < right.id ? -1 : 1))
      .map(({ slug }) => ({ name: 'Alpha', slug: slug ?? '' }));

    expect(archive(model)[0]?.zones).toEqual([
      ...alphas,
      STAGING,
      { name: 'Zulu', slug: 'a-zulu' },
    ]);
  });

  it('says how many to everyone, and which ones only to a caller that may read zones', () => {
    const { model } = served();
    model.linkFeatureToRelease('csv-export', V140);

    const [hidden] = archive(model, 'csv-export', { zonesReadable: false });
    expect(hidden).not.toHaveProperty('zones');
    expect(hidden).toEqual({
      code: 'ARCHIVED_WITH_CARRYING_ZONES',
      message:
        '2 deployment zones currently run a Release linked to this Feature.',
      zoneCount: 2,
    });
    expect(archive(model, 'csv-export', { zonesReadable: true })).toEqual([
      zonesWarning(PRODUCTION),
    ]);
  });

  it('comes after the warning about the Instances', () => {
    const { model } = served();
    model.linkFeatureToEntitlement('csv-export', 'seats');
    model.linkFeatureToRelease('csv-export', V140);

    expect(archive(model).map(({ code }) => code)).toEqual([
      'ARCHIVED_WITH_GRANTED_INSTANCES',
      'ARCHIVED_WITH_CARRYING_ZONES',
    ]);
  });

  it('is asked of a move to ARCHIVED alone, and is recorded nowhere', () => {
    const { model } = served();
    model.linkFeatureToRelease('csv-export', V140);

    for (const stage of ['ALPHA', 'BETA', 'GA', 'DEPRECATED'] as const) {
      expect(
        model.changeFeatureStage('csv-export', { stage }).warnings,
      ).toEqual([]);
    }
    archive(model);
    expect(model.listFeatureHistory('csv-export').items[0]).not.toHaveProperty(
      'warnings',
    );
  });

  it('counts no zone on a page that serves none', () => {
    const model = catalog();
    model.createFeature({ name: 'CSV export', slug: 'csv-export' });
    model.linkFeatureToRelease('csv-export', V140);

    expect(archive(model)).toEqual([]);
  });
});

describe('the world of the Features with links, and its zones', () => {
  it('has a zone that runs a Release named for a Feature, and one that ran it and moved on', () => {
    const releases = createStagedReleaseModel();
    const model = createFeatureLinksCatalogModel();
    model.linkReleases(() => releases.listReleases());
    model.linkZones(() => releases.listDeploymentZones());

    expect(archive(model, 'bulk-import')).toEqual([zonesWarning(PRODUCTION)]);

    const ran = releases
      .getReleaseManagementOverviewData()
      .releases.items.find(({ id }) => id === V140)
      ?.deploymentZones.map(({ releaseId, slug }) => [slug, releaseId]);
    expect(ran).toContainEqual(['staging', RC]);
  });

  it('dates each entry after its Release was declared, and the run of staging after both', () => {
    const releases = createStagedReleaseModel();
    const declared = new Map(
      releases
        .listReleases()
        .map(({ createdAt, id }) => [id, Date.parse(createdAt)]),
    );
    const links = createFeatureLinksCatalogModel()
      .snapshot()
      .releaseLinks['bulk-import']?.filter(({ release }) => release.id);

    for (const { linkedAt, release } of links ?? []) {
      expect(Date.parse(linkedAt)).toBeGreaterThan(
        declared.get(release.id ?? '') ?? Number.NaN,
      );
    }
    const run = releases
      .serializeForMsw()
      .deployments.find(
        ({ deploymentZoneId, releaseId }) =>
          deploymentZoneId === 'deployment-zone-staging' && releaseId === V140,
      );
    const named = links?.find(({ release }) => release.id === V140);
    expect(Date.parse(run?.createdAt ?? '')).toBeGreaterThan(
      Date.parse(named?.linkedAt ?? ''),
    );
    expect(Date.parse(run?.createdAt ?? '')).toBeGreaterThan(
      declared.get(V140) ?? Number.NaN,
    );
  });
});
