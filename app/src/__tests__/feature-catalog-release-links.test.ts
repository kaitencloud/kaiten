import { describe, expect, it } from 'vite-plus/test';
import { FeatureCatalogAppModel } from '../../e2e/app/_support/model/feature-catalog-app-model';
import { AT, catalog, refused } from './feature-catalog-test-support';
import { leavesAlone } from './feature-catalog-link-support';

// What the integration tests of the API state about the Releases named as carrying a Feature
// (api/tests/integrations/features/linkfeaturetorelease_test.go, unlinkfeaturefromrelease_test.go,
// listfeaturelinkedreleases_test.go), and what the deletion of a Release does to them, played on
// the model.

const RELEASES = [
  { id: 'release-a', slug: 'rel-a', version: '1.0.0' },
  { id: 'release-b', slug: 'rel-b', version: '2.0.0' },
  { id: 'release-c', slug: 'rel-c', version: '3.0.0' },
  { id: 'release-d', slug: 'rel-d', version: '4.0.0' },
];
const A = { id: 'release-a', slug: 'rel-a', version: '1.0.0' };
const ME = { id: 'user-e2e', name: 'E2E Tester' };

/** Two Features, created a minute apart, and four Releases, none named. */
function named(features = ['csv-export', 'pdf-export']) {
  const model = catalog({ releases: RELEASES });
  for (const slug of features) {
    model.createFeature({ name: slug, slug });
  }

  return model;
}

const slugs = (model: FeatureCatalogAppModel, feature: string, ended = false) =>
  model
    .listFeatureLinkedReleases(feature, { includeEnded: ended })
    .map(({ release }) => release.slug);
const latest = (model: FeatureCatalogAppModel, feature: string) =>
  model.listFeatureHistory(feature).items[0];

describe('linkFeatureToRelease, as its integration tests state it', () => {
  it('records the entry, its history entry and their instant, and leaves the Feature as it is', () => {
    const model = named();
    const before = model.getFeature('csv-export');

    const link = model.linkFeatureToRelease('csv-export', 'rel-a');

    expect(link).toEqual({
      endedAs: null,
      endedAt: null,
      endedBy: null,
      id: expect.any(String),
      linkedAt: AT[2],
      linkedBy: ME,
      release: A,
    });
    expect(latest(model, 'csv-export')).toEqual({
      by: ME,
      carried: { action: 'LINKED', release: A },
      id: expect.any(String),
      kind: 'CARRIED',
      occurredAt: link.linkedAt,
    });
    expect(model.listFeatureLinkedReleases('csv-export')).toEqual([link]);
    expect(model.getFeature('csv-export')).toEqual(before);
  });

  it('answers the same Release again as it is, and writes nothing', () => {
    const model = named();
    const link = model.linkFeatureToRelease('csv-export', 'rel-a');

    leavesAlone(model, () => {
      expect(model.linkFeatureToRelease('csv-export', 'rel-a')).toEqual(link);
    });
  });

  it('lets a Release be named for several Features, and a Feature for several Releases', () => {
    const model = named();
    const first = model.linkFeatureToRelease('csv-export', 'rel-a');
    const second = model.linkFeatureToRelease('pdf-export', 'rel-a');
    model.linkFeatureToRelease('csv-export', 'rel-b');

    expect(second.id).not.toBe(first.id);
    expect(slugs(model, 'csv-export')).toEqual(['rel-b', 'rel-a']);
    expect(model.listFeatureLinkedReleases('pdf-export')).toEqual([second]);
  });

  it('answers a Feature it does not know with its own code, whatever the Release', () => {
    const model = named();

    for (const release of ['rel-a', 'missing']) {
      refused(
        () => model.linkFeatureToRelease('ghost', release),
        404,
        'LinkFeatureToRelease.NotFound',
      );
    }
  });

  it('answers an unknown Release with its own code, and writes nothing', () => {
    const model = named();

    leavesAlone(model, () => {
      const problem = refused(
        () => model.linkFeatureToRelease('csv-export', 'missing'),
        404,
        'LinkFeatureToRelease.ReleaseNotFound',
      );
      expect(problem.message).toBe('Release "missing" not found');
    });
  });

  it('keeps a Feature that never left PLANNED deletable, and takes its entries with it', () => {
    const model = named();
    model.linkFeatureToRelease('csv-export', 'rel-a');
    model.linkFeatureToRelease('pdf-export', 'rel-a');

    expect(model.getFeature('csv-export').deletable).toBe(true);
    model.deleteFeature('csv-export');

    expect(Object.keys(model.snapshot().releaseLinks)).toEqual(['pdf-export']);
    expect(slugs(model, 'pdf-export')).toEqual(['rel-a']);
  });

  it('changes the Releases of an archived Feature too', () => {
    const model = named();
    model.changeFeatureStage('csv-export', { stage: 'ARCHIVED' });

    model.linkFeatureToRelease('csv-export', 'rel-a');
    model.unlinkFeatureFromRelease('csv-export', 'rel-a');

    expect(model.getFeature('csv-export').stage).toBe('ARCHIVED');
  });
});

describe('unlinkFeatureFromRelease, as its integration tests state it', () => {
  it('ends the entry, keeps the copy and records it, at one instant', () => {
    const model = named();
    const made = model.linkFeatureToRelease('csv-export', 'rel-a');

    model.unlinkFeatureFromRelease('csv-export', 'rel-a');

    expect(model.listFeatureLinkedReleases('csv-export')).toEqual([]);
    expect(
      model.listFeatureLinkedReleases('csv-export', { includeEnded: true }),
    ).toEqual([
      { ...made, endedAs: 'UNLINKED', endedAt: AT[3], endedBy: ME },
    ]);
    expect(latest(model, 'csv-export')).toMatchObject({
      carried: { action: 'UNLINKED', release: A },
      kind: 'CARRIED',
      occurredAt: AT[3],
    });
  });

  it('makes a new entry for a Release named again, and keeps the ended one', () => {
    const model = named();
    const first = model.linkFeatureToRelease('csv-export', 'rel-a');
    model.unlinkFeatureFromRelease('csv-export', 'rel-a');

    const second = model.linkFeatureToRelease('csv-export', 'rel-a');

    expect(second.id).not.toBe(first.id);
    expect(
      model
        .listFeatureLinkedReleases('csv-export', { includeEnded: true })
        .map(({ endedAt, id }) => [id, endedAt === null]),
    ).toEqual([
      [second.id, true],
      [first.id, false],
    ]);
  });

  it('refuses a pair that has no live entry, and writes nothing', () => {
    const model = named();
    model.linkFeatureToRelease('pdf-export', 'rel-b');
    model.linkFeatureToRelease('csv-export', 'rel-c');
    model.unlinkFeatureFromRelease('csv-export', 'rel-c');
    // A change of stage names a Release in its own entry, which is not one of these.
    model.changeFeatureStage('csv-export', {
      releaseSlug: 'rel-d',
      stage: 'GA',
    });

    leavesAlone(model, () => {
      for (const release of ['rel-a', 'rel-b', 'rel-c', 'rel-d']) {
        const problem = refused(
          () => model.unlinkFeatureFromRelease('csv-export', release),
          404,
          'UnlinkFeatureFromRelease.NotLinked',
        );
        expect(problem.message).toBe(
          `Release "${release}" is not named for Feature "csv-export"`,
        );
      }
    });
  });

  it('answers an unknown Feature before an unknown Release', () => {
    const model = named();

    refused(
      () => model.unlinkFeatureFromRelease('ghost', 'rel-a'),
      404,
      'UnlinkFeatureFromRelease.NotFound',
    );
    refused(
      () => model.unlinkFeatureFromRelease('ghost', 'missing'),
      404,
      'UnlinkFeatureFromRelease.NotFound',
    );
    refused(
      () => model.unlinkFeatureFromRelease('csv-export', 'missing'),
      404,
      'UnlinkFeatureFromRelease.ReleaseNotFound',
    );
  });
});

describe('listFeatureLinkedReleases, as its integration tests state it', () => {
  it('answers an empty array for a Feature with no Release named, and its own code for one it does not know', () => {
    const model = named();

    expect(
      model.listFeatureLinkedReleases('csv-export', { includeEnded: 'true' }),
    ).toEqual([]);
    refused(
      () => model.listFeatureLinkedReleases('ghost'),
      404,
      'ListFeatureLinkedReleases.NotFound',
    );
  });

  it('lists the live entries, then the ended ones, each by when the Release was named, newest first', () => {
    const model = named();
    for (const release of ['rel-a', 'rel-b', 'rel-c', 'rel-d']) {
      model.linkFeatureToRelease('csv-export', release);
    }
    // Named b then d, withdrawn d then b: by the date they ended b would come first among the
    // ended ones. Both were named after a, which stays live.
    model.unlinkFeatureFromRelease('csv-export', 'rel-d');
    model.unlinkFeatureFromRelease('csv-export', 'rel-b');

    expect(slugs(model, 'csv-export')).toEqual(['rel-c', 'rel-a']);
    expect(slugs(model, 'csv-export', true)).toEqual([
      'rel-c',
      'rel-a',
      'rel-d',
      'rel-b',
    ]);

    model.linkFeatureToRelease('csv-export', 'rel-b');

    expect(slugs(model, 'csv-export', true)).toEqual([
      'rel-b',
      'rel-c',
      'rel-a',
      'rel-d',
      'rel-b',
    ]);
  });
});

describe('a deleted Release, on the Features that named it', () => {
  it('ends the live entries at one instant, in the order of the Features’ ids, and frees every id', () => {
    const model = named();
    model.linkFeatureToRelease('pdf-export', 'rel-a');
    model.linkFeatureToRelease('csv-export', 'rel-a');
    const before = model.getFeature('csv-export');

    model.deleteRelease('rel-a');

    const gone = { id: null, slug: 'rel-a', version: '1.0.0' };
    for (const feature of ['csv-export', 'pdf-export']) {
      expect(model.listFeatureLinkedReleases(feature)).toEqual([]);
      expect(
        model.listFeatureLinkedReleases(feature, { includeEnded: true }),
      ).toEqual([
        expect.objectContaining({
          endedAs: 'DELETED',
          endedAt: AT[4],
          endedBy: ME,
          release: gone,
        }),
      ]);
      expect(
        model.listFeatureHistory(feature).items.map(({ carried }) => carried),
      ).toEqual([
        { action: 'DELETED', release: gone },
        { action: 'LINKED', release: gone },
        undefined,
      ]);
    }
    // csv-export was created first, so its id comes first and its entry was written first.
    const ids = ['csv-export', 'pdf-export'].map(
      (feature) => latest(model, feature)?.id ?? '',
    );
    expect(ids).toEqual([...ids].sort());
    expect(model.getFeature('csv-export')).toEqual(before);
  });

  it('writes nothing when no live entry names it, and the ended ones lose its id', () => {
    const model = named();
    model.linkFeatureToRelease('csv-export', 'rel-a');
    model.unlinkFeatureFromRelease('csv-export', 'rel-a');
    const clock = model.now();
    const entries = model.listFeatureHistory('csv-export').items.length;

    model.deleteRelease('rel-a');

    expect(model.now()).toBe(clock);
    expect(model.listFeatureHistory('csv-export').items).toHaveLength(entries);
    expect(
      model.listFeatureLinkedReleases('csv-export', { includeEnded: true }),
    ).toEqual([
      expect.objectContaining({
        endedAs: 'UNLINKED',
        release: { id: null, slug: 'rel-a', version: '1.0.0' },
      }),
    ]);
  });

  it('leaves the entries of the other Releases as they are', () => {
    const model = named();
    const kept = model.linkFeatureToRelease('csv-export', 'rel-b');
    model.linkFeatureToRelease('csv-export', 'rel-a');

    model.deleteRelease('rel-a');

    expect(model.listFeatureLinkedReleases('csv-export')).toEqual([kept]);
  });

  it('follows the id: a Release declared again under the same slug and version carries nothing over', () => {
    const model = named();
    model.linkFeatureToRelease('csv-export', 'rel-a');
    model.deleteRelease('rel-a');
    model.addRelease({ id: 'release-again', slug: 'rel-a', version: '1.0.0' });

    refused(
      () => model.unlinkFeatureFromRelease('csv-export', 'rel-a'),
      404,
      'UnlinkFeatureFromRelease.NotLinked',
    );
    const link = model.linkFeatureToRelease('csv-export', 'rel-a');

    expect(link.release.id).toBe('release-again');
    expect(
      model
        .listFeatureLinkedReleases('csv-export', { includeEnded: true })
        .map(({ endedAs, release }) => [release.id, endedAs]),
    ).toEqual([
      ['release-again', null],
      [null, 'DELETED'],
    ]);
  });
});

describe('the entries of the Releases, saved and restored', () => {
  it('come back as they were, a deleted Release with no id', () => {
    const model = named();
    model.linkFeatureToRelease('csv-export', 'rel-a');
    model.linkFeatureToRelease('csv-export', 'rel-b');
    model.deleteRelease('rel-a');

    const restored = FeatureCatalogAppModel.fromSerialized(
      JSON.parse(JSON.stringify(model.serializeForMsw())),
    );

    expect(restored.snapshot()).toEqual(model.snapshot());
    const held = Object.values(restored.snapshot().releaseLinks).flatMap(
      (links) => links.map(({ id }) => id),
    );
    expect(held).toHaveLength(2);
    expect(held).not.toContain(
      restored.linkFeatureToRelease('pdf-export', 'rel-b').id,
    );
  });

  it('is refused by the seed when an entry has no history, or names a Release the model does not know', () => {
    const model = named();
    model.linkFeatureToRelease('csv-export', 'rel-a');
    const { releaseLinks: _releaseLinks, ...without } = model.serializeForMsw();
    const state = model.serializeForMsw();

    expect(
      () =>
        new FeatureCatalogAppModel({
          features: without.features,
          history: without.history,
          releases: without.releases,
        }),
    ).toThrow(/the Release links of "csv-export" and its history/);
    expect(
      () =>
        new FeatureCatalogAppModel({
          features: state.features,
          history: state.history,
          releaseLinks: state.releaseLinks,
          releases: RELEASES.slice(1),
        }),
    ).toThrow(/names a Release the model does not know/);
  });

  it('reads a world stored before the entries were kept', () => {
    const { releaseLinks: _releaseLinks, ...stored } = named().serializeForMsw();

    const restored = FeatureCatalogAppModel.fromSerialized(stored);

    expect(restored.listFeatureLinkedReleases('csv-export')).toEqual([]);
  });
});
