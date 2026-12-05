import { describe, expect, it } from 'vite-plus/test';
import {
  buildFeature,
  buildFeatureHistoryEntry,
  buildFeatureRecord,
  type FeatureRecordStep,
  featureSeedOf,
} from '../../e2e/app/_support/fixtures';
import { FeatureCatalogAppModel } from '../../e2e/app/_support/model/feature-catalog-app-model';
import {
  AT,
  catalog,
  RELEASES,
  refused,
  START,
} from './feature-catalog-test-support';

// What the model of the Features takes in, keeps and gives back: its seed, which
// it holds to the contract and to its own rules, the state it saves and restores,
// the refusals a spec arms, and the Releases of the world around it.

const CREATED = '2026-01-12T09:00:00.000Z';
const LATER = '2026-02-02T10:00:00.000Z';

describe('the seed of the model', () => {
  it('keeps the Features and their history in the order it was given, and serves them newest first', () => {
    const records = [
      buildFeatureRecord({
        name: 'Old',
        slug: 'old',
        steps: [
          { at: '2025-12-01T09:00:00.000Z', stage: [null, 'PLANNED'] },
          { at: LATER, stage: ['PLANNED', 'ALPHA'], release: { ...RELEASES[0]! } },
        ],
      }),
      buildFeatureRecord({
        name: 'New',
        slug: 'new-one',
        steps: [{ at: CREATED, stage: [null, 'GA'] }],
      }),
    ];

    const model = catalog(featureSeedOf(records));
    const { features, history, releases } = model.snapshot();

    expect(features.map(({ slug }) => slug)).toEqual(['new-one', 'old']);
    expect(features[1]).toMatchObject({
      createdAt: '2025-12-01T09:00:00.000Z',
      deletable: false,
      stage: 'ALPHA',
      stageSince: LATER,
    });
    expect(history.old?.map(({ id }) => id)).toEqual(['old-entry-2', 'old-entry-1']);
    expect(history.old?.[0]?.stage?.release).toEqual(RELEASES[0]);
    expect(releases).toEqual(RELEASES);
  });

  describe('writes the creation of a Feature that has no history', () => {
    const read = (feature: ReturnType<typeof buildFeature>) =>
      catalog({ features: [feature] }).snapshot().history[feature.slug];

    it('at PLANNED, by the user of the seed', () => {
      const model = catalog({
        features: [buildFeature({ createdAt: CREATED, name: 'A', slug: 'aa' })],
        user: { id: 'user-ada', name: 'Ada Lovelace' },
      });

      expect(model.snapshot().history.aa).toEqual([
        {
          by: { id: 'user-ada', name: 'Ada Lovelace' },
          id: 'feature-aa-history-1',
          kind: 'STAGE',
          occurredAt: CREATED,
          stage: { from: null, to: 'PLANNED' },
        },
      ]);
    });

    it('at the stage it has when it has had it since it was created', () => {
      expect(
        read(buildFeature({ createdAt: CREATED, name: 'A', slug: 'aa', stage: 'GA' })),
      ).toMatchObject([{ stage: { from: null, to: 'GA' } }]);
    });

    it('at PLANNED, then moved when its stage dates from later', () => {
      const entries = read(
        buildFeature({
          createdAt: CREATED,
          name: 'A',
          slug: 'aa',
          stage: 'BETA',
          stageSince: LATER,
        }),
      );

      expect(entries?.map(({ occurredAt, stage }) => [occurredAt, stage])).toEqual([
        [LATER, { from: 'PLANNED', to: 'BETA' }],
        [CREATED, { from: null, to: 'PLANNED' }],
      ]);
    });

    it('with its target set when it was created', () => {
      const entries = read(
        buildFeature({
          createdAt: CREATED,
          name: 'A',
          slug: 'aa',
          target: { period: '2027-H1', stage: 'GA' },
        }),
      );

      expect(entries?.map(({ kind }) => kind)).toEqual(['TARGET', 'STAGE']);
      expect(entries?.[0]?.target).toEqual({
        from: null,
        to: { period: '2027-H1', stage: 'GA' },
      });
    });
  });

  describe('refuses a seed that breaks the contract', () => {
    it('in a Feature', () => {
      expect(() =>
        catalog({ features: [buildFeature({ name: 'A', slug: 'A' })] }),
      ).toThrow(/FeatureCatalogAppModel seed\.features does not match the OpenAPI contract: 0\.slug/);
    });

    it('in an entry of its history, a target move included, which the generated schema leaves open', () => {
      const feature = buildFeature({ createdAt: CREATED, name: 'A', slug: 'aa' });
      const entry = buildFeatureHistoryEntry({
        id: 'e1',
        occurredAt: CREATED,
        stage: { from: null, to: 'PLANNED' },
      });
      const bad = {
        ...buildFeatureHistoryEntry({ id: 'e2', kind: 'TARGET' }),
        target: { from: null, to: 'someday' },
      };

      expect(() =>
        catalog({
          features: [feature],
          history: { aa: [entry, bad as never] },
        }),
      ).toThrow(/seed\.history does not match the OpenAPI contract/);
    });

    it('in the user or the clock', () => {
      expect(() => catalog({ user: { id: 3 } as never })).toThrow(/seed\.user/);
      expect(() => catalog({ clock: 'yesterday' })).toThrow(
        /seed\.clock "yesterday" is not an instant/,
      );
    });
  });

  describe('refuses a seed that contradicts itself', () => {
    const stage = (
      from: 'PLANNED' | null,
      to: 'PLANNED' | 'ALPHA',
      at = CREATED,
    ): FeatureRecordStep => ({ at, stage: [from, to] });
    const record = (
      steps: Parameters<typeof buildFeatureRecord>[0]['steps'],
      slug = 'aa',
    ) => buildFeatureRecord({ name: 'A', slug, steps });
    const rejects = (seed: Parameters<typeof catalog>[0], reason: RegExp) =>
      expect(() => catalog(seed)).toThrow(reason);

    it('when the Feature is not where its history leaves it', () => {
      const { feature, history } = record([
        stage(null, 'PLANNED'),
        stage('PLANNED', 'ALPHA', LATER),
      ]);

      rejects(
        { features: [{ ...feature, stage: 'PLANNED' }], history: { aa: history } },
        /Feature "aa" is PLANNED but its history leaves it ALPHA/,
      );
      rejects(
        {
          features: [{ ...feature, stageSince: CREATED }],
          history: { aa: history },
        },
        /stageSince that is not the date of its last change of stage/,
      );
      rejects(
        {
          features: [{ ...feature, target: { period: '2027', stage: 'GA' } }],
          history: { aa: history },
        },
        /target that its history does not leave/,
      );
      rejects(
        { features: [{ ...feature, createdAt: LATER }], history: { aa: history } },
        /was not created when its first entry says/,
      );
    });

    it('when its deletable is not what its history makes it', () => {
      const { feature, history } = record([
        stage(null, 'PLANNED'),
        stage('PLANNED', 'ALPHA', LATER),
      ]);

      rejects(
        { features: [{ ...feature, deletable: true }], history: { aa: history } },
        /is deletable: true, which its history does not allow/,
      );
      rejects(
        { features: [buildFeature({ name: 'A', slug: 'aa', stage: 'GA', deletable: true })] },
        /is deletable: true/,
      );
    });

    it('when its tags are not sorted, or twice the same', () => {
      rejects(
        { features: [buildFeature({ name: 'A', slug: 'aa', tags: ['b', 'a'] })] },
        /has tags that are not sorted and unique/,
      );
      rejects(
        { features: [buildFeature({ name: 'A', slug: 'aa', tags: ['a', 'a'] })] },
        /has tags that are not sorted and unique/,
      );
    });

    it('when its history is not one a Feature could have', () => {
      const feature = buildFeature({ createdAt: CREATED, name: 'A', slug: 'aa' });
      const entry = (
        id: string,
        part: Omit<Parameters<typeof buildFeatureHistoryEntry>[0], 'id'>,
      ) => buildFeatureHistoryEntry({ ...part, id });
      const created = entry('e1', {
        occurredAt: CREATED,
        stage: { from: null, to: 'PLANNED' },
      });

      // The Feature was PLANNED, not ALPHA.
      rejects(
        {
          features: [feature],
          history: {
            aa: [created, entry('e2', { stage: { from: 'ALPHA', to: 'BETA' } })],
          },
        },
        /its entry e2 moves it from ALPHA to BETA, but it was PLANNED/,
      );
      // A move from a stage to itself, and a creation that comes second.
      rejects(
        {
          features: [feature],
          history: {
            aa: [created, entry('e2', { stage: { from: 'PLANNED', to: 'PLANNED' } })],
          },
        },
        /its entry e2 moves it from PLANNED to PLANNED/,
      );
      rejects(
        {
          features: [feature],
          history: {
            aa: [created, entry('e2', { stage: { from: null, to: 'ALPHA' } })],
          },
        },
        /its entry e2 moves it from null to ALPHA, but it was PLANNED/,
      );
      // A target taken from a Feature that has none, a move that moves nothing, a target before the creation.
      const aim = { period: '2027', stage: 'GA' } as const;
      rejects(
        {
          features: [feature],
          history: {
            aa: [created, entry('e2', { target: { from: aim, to: null } })],
          },
        },
        /its entry e2 moves a target the Feature does not have/,
      );
      rejects(
        {
          features: [feature],
          history: { aa: [entry('e0', { target: { from: null, to: aim } }), created] },
        },
        /its entry e0 is a TARGET entry that is not after its creation/,
      );
      rejects(
        { features: [feature], history: { aa: [] } },
        /has no change of stage in its history/,
      );
    });

    it('when it names a Release it does not know, or names things twice', () => {
      const named = (release: { id: string | null; slug: string; version: string }) =>
        record([
          stage(null, 'PLANNED'),
          { at: LATER, release, stage: ['PLANNED', 'ALPHA'] },
        ]);
      const seedOf = (record: ReturnType<typeof named>) => featureSeedOf([record]);

      rejects(
        seedOf(named({ id: 'release-9', slug: 'release-9-9-9', version: 'v9' })),
        /names a Release the model does not know/,
      );
      // A Release with its id changed, or its version.
      rejects(
        seedOf(named({ ...RELEASES[0]!, version: 'v0.0.1' })),
        /names a Release the model does not know/,
      );
      // A Release deleted since is not the model's to know.
      expect(
        catalog(seedOf(named({ id: null, slug: 'release-1-2-0', version: 'v1.2.0' }))),
      ).toBeInstanceOf(FeatureCatalogAppModel);
      rejects(
        { releases: [RELEASES[0]!, { ...RELEASES[1]!, slug: RELEASES[0]!.slug }] },
        /two Releases have the slug "release-1-4-0"/,
      );
      rejects(
        { features: [buildFeature({ name: 'A', slug: 'aa' }), buildFeature({ name: 'B', slug: 'aa', id: 'b' })] },
        /two Features have the slug "aa"/,
      );
      rejects(
        { features: [buildFeature({ name: 'A', slug: 'aa', id: 'x' }), buildFeature({ name: 'B', slug: 'bb', id: 'x' })] },
        /two Features have the id "x"/,
      );
      rejects(
        { history: { ghost: [] } },
        /the history of "ghost" is that of no Feature/,
      );
    });
  });

  describe('dates the world', () => {
    it('with the latest instant it holds unless it is given one', () => {
      const seed = featureSeedOf([
        buildFeatureRecord({
          name: 'A',
          slug: 'aa',
          steps: [{ at: CREATED, stage: [null, 'PLANNED'] }],
          updatedAt: LATER,
        }),
      ]);

      const model = new FeatureCatalogAppModel(seed);
      const created = model.createFeature({ name: 'B', slug: 'bb' });

      expect(created.createdAt).toBe('2026-02-02T10:01:00.000Z');
      expect(new FeatureCatalogAppModel({}).now()).toBe(START);
    });

    it('a minute apart for each write, and not for a call that writes nothing', () => {
      const model = catalog();

      model.createFeature({ name: 'A', slug: 'aa' });
      expect(model.now()).toBe(AT[0]);
      model.updateFeature('aa', { name: 'A', slug: 'aa' });
      expect(model.now()).toBe(AT[0]);
      model.changeFeatureStage('aa', { stage: 'ALPHA' });

      expect(model.now()).toBe(AT[1]);
    });
  });
});

describe('the state the mocks save and restore', () => {
  const written = () => {
    const model = catalog(
      featureSeedOf([
        buildFeatureRecord({
          name: 'A',
          slug: 'aa',
          steps: [{ at: CREATED, stage: [null, 'PLANNED'] }],
        }),
      ]),
    );
    model.createFeature({ name: 'B', slug: 'bb', target: { period: '2027', stage: 'GA' } });
    model.changeFeatureStage('bb', { releaseSlug: 'release-1-4-0', stage: 'ALPHA' });

    return model;
  };

  it('is what the model holds, and brings back a model that holds it', () => {
    const model = written();
    const state = JSON.parse(JSON.stringify(model.serializeForMsw()));

    const restored = FeatureCatalogAppModel.fromSerialized(state);

    expect(restored.serializeForMsw()).toEqual(state);
    expect(restored.snapshot()).toEqual(model.snapshot());
    expect(restored.now()).toBe(model.now());
  });

  it('goes on where the model left off: the clock, the ids of the Features and of the entries', () => {
    const model = written();
    const restored = FeatureCatalogAppModel.fromSerialized(
      JSON.parse(JSON.stringify(model.serializeForMsw())),
    );

    const next = restored.createFeature({ name: 'C', slug: 'cc' });
    const same = model.createFeature({ name: 'C', slug: 'cc' });

    expect(next).toEqual(same);
    expect(restored.snapshot().history.cc).toEqual(model.snapshot().history.cc);
  });

  it('keeps an id that was used when its Feature was deleted from coming back', () => {
    const model = catalog();
    const first = model.createFeature({ name: 'A', slug: 'aa' });
    model.deleteFeature('aa');

    expect(model.createFeature({ name: 'A', slug: 'aa' }).id).not.toBe(first.id);
  });

  it('is held to the contract again when it is restored, and to the rules of the seed', () => {
    const state = JSON.parse(JSON.stringify(written().serializeForMsw()));
    state.features[0].stage = 'ARCHIVED';

    expect(() => FeatureCatalogAppModel.fromSerialized(state)).toThrow(
      /its history leaves it/,
    );
  });
});

describe('the refusals a spec arms', () => {
  it('fails the next call to an operation with the status given, once', () => {
    const model = catalog();
    model.setNextError('createFeature', 500);

    expect(() => model.createFeature({ name: 'A', slug: 'aa' })).toThrow(
      'Server error 500',
    );
    expect(model.createFeature({ name: 'A', slug: 'aa' }).slug).toBe('aa');
    expect(model.listFeatures().items).toHaveLength(1);
  });

  it('refuses it with a problem document, once, and only the operation it is armed for', () => {
    const model = catalog();
    model.setNextProblem('changeFeatureStage', {
      code: 'ChangeFeatureStage.AlreadyInStage',
      detail: 'Feature "aa" is already ALPHA',
      status: 409,
    });
    model.createFeature({ name: 'A', slug: 'aa' });

    const problem = refused(
      () => model.changeFeatureStage('aa', { stage: 'ALPHA' }),
      409,
      'ChangeFeatureStage.AlreadyInStage',
    );

    expect(problem.message).toBe('Feature "aa" is already ALPHA');
    expect(model.changeFeatureStage('aa', { stage: 'ALPHA' }).feature.stage).toBe('ALPHA');
  });

  it('refuses before anything is checked or written, so that a race can be played on any call', () => {
    const model = catalog();
    model.setNextProblem('createFeature', {
      code: 'CreateFeature.SlugConflict',
      detail: 'taken since',
      status: 409,
    });

    // An invalid body would be the schema's 422 first, without it.
    refused(
      () => model.createFeature({ name: '', slug: 'a' }),
      409,
      'CreateFeature.SlugConflict',
    );
    expect(model.snapshot().features).toEqual([]);
    expect(model.now()).toBe(START);
  });

  it('lets calls through first, and refuses several in a row, when it is told to', () => {
    const model = catalog();
    model.setNextProblem('getFeature', {
      after: 1,
      code: 'GetFeature.NotFound',
      detail: 'gone',
      status: 404,
      times: 2,
    });
    model.createFeature({ name: 'A', slug: 'aa' });

    expect(model.getFeature('aa').slug).toBe('aa');
    refused(() => model.getFeature('aa'), 404, 'GetFeature.NotFound');
    refused(() => model.getFeature('aa'), 404, 'GetFeature.NotFound');
    expect(model.getFeature('aa').slug).toBe('aa');
  });

  it('is part of what is saved, until it has been met', () => {
    const model = catalog();
    model.setNextError('listFeatures', 503);
    model.setNextProblem('getFeature', { code: 'X.Y', detail: 'no', status: 409 });
    const restored = FeatureCatalogAppModel.fromSerialized(
      JSON.parse(JSON.stringify(model.serializeForMsw())),
    );

    expect(restored.isArmed()).toBe(true);
    expect(restored.isArmed('listFeatures')).toBe(true);
    expect(restored.isArmed('createFeature')).toBe(false);
    expect(() => restored.listFeatures()).toThrow('Server error 503');
    refused(() => restored.getFeature('aa'), 409, 'X.Y');
    expect(restored.isArmed()).toBe(false);
    expect(
      FeatureCatalogAppModel.fromSerialized(
        JSON.parse(JSON.stringify(restored.serializeForMsw())),
      ).isArmed(),
    ).toBe(false);
  });
});

describe('the Releases of the world around the Features', () => {
  const carried = () => {
    const model = catalog();
    model.createFeature({ name: 'A', slug: 'aa' });
    model.changeFeatureStage('aa', { releaseSlug: 'release-1-4-0', stage: 'ALPHA' });
    model.changeFeatureStage('aa', { releaseSlug: 'release-1-5-0', stage: 'BETA' });

    return model;
  };

  it('keeps the slug and the version of a Release deleted in the entries that named it, and loses its id', () => {
    const model = carried();

    model.deleteRelease('release-1-4-0');

    const stages = model.snapshot().history.aa?.map((entry) => entry.stage?.release);
    expect(stages).toEqual([
      { id: 'release-2', slug: 'release-1-5-0', version: 'v1.5.0' },
      { id: null, slug: 'release-1-4-0', version: 'v1.4.0' },
      undefined,
    ]);
    expect(model.snapshot().releases.map(({ slug }) => slug)).toEqual(['release-1-5-0']);
  });

  it('is not one a change of stage can name once it is deleted, and is again once it is back', () => {
    const model = carried();
    model.deleteRelease('release-1-4-0');

    refused(
      () => model.changeFeatureStage('aa', { releaseSlug: 'release-1-4-0', stage: 'GA' }),
      404,
      'ChangeFeatureStage.ReleaseNotFound',
    );
    model.addRelease({ id: 'release-3', slug: 'release-1-4-0', version: 'v1.4.0' });

    expect(
      model.changeFeatureStage('aa', { releaseSlug: 'release-1-4-0', stage: 'GA' }).feature
        .stage,
    ).toBe('GA');
    // The entry that named the old one is not the new one's.
    expect(model.snapshot().history.aa?.at(-2)?.stage?.release?.id).toBeNull();
  });

  it('is still what a save and a restore bring back, with the entries that lost the id of their Release', () => {
    const model = carried();
    model.deleteRelease('release-1-4-0');

    const restored = FeatureCatalogAppModel.fromSerialized(
      JSON.parse(JSON.stringify(model.serializeForMsw())),
    );

    expect(restored.snapshot()).toEqual(model.snapshot());
  });

  it('gives copies of what it holds, which a spec may change without changing the model', () => {
    const model = carried();

    const first = model.snapshot();
    first.features[0]!.name = 'Changed';
    first.history.aa![0]!.note = 'Changed';
    first.releases.length = 0;
    model.getFeature('aa').tags?.push('x');
    model.listFeatureHistory('aa').items.length = 0;

    expect(model.snapshot().features[0]?.name).toBe('A');
    expect(model.snapshot().history.aa?.[0]).not.toHaveProperty('note');
    expect(model.snapshot().releases).toHaveLength(2);
    expect(model.getFeature('aa').tags).toEqual([]);
  });

  it('is told apart from what the model does not know', () => {
    const model = catalog();

    expect(() => model.deleteRelease('release-9-9-9')).toThrow(/knows no Release/);
    expect(() => model.addRelease(RELEASES[0]!)).toThrow(/knows the Release/);
  });
});
