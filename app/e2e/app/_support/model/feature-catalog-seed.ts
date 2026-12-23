import { z } from 'zod';
import type {
  Feature,
  FeatureHistoryEntry,
  FeatureTarget,
  User,
} from '@/api-client';
import {
  zFeature,
  zFeatureHistoryEntry,
  zFeatureTarget,
} from '@/api-client/zod.gen';
import { parseContract } from '../contracts/openapi-contract';
import {
  compact,
  isDeletable,
  normalizedTags,
  quoted,
  sameList,
  sameTarget,
} from './feature-catalog-rules';
import type {
  FeatureCatalogRelease,
  FeatureCatalogSeed,
  FeatureStage,
  StoredFeature,
} from './feature-catalog-types';

/**
 * An entry of a seed. The generated schema leaves both sides of a target move
 * open (`unknown`), so they are held here to a target or to none.
 */
export const zSeedEntry = zFeatureHistoryEntry.extend({
  target: z
    .object({
      from: zFeatureTarget.nullable(),
      to: zFeatureTarget.nullable(),
    })
    .optional(),
});

const zRelease = z.object({
  id: z.string().min(1),
  slug: z.string().min(1),
  version: z.string().min(1),
});

type FeatureCatalogWorld = {
  features: StoredFeature[];
  history: Record<string, FeatureHistoryEntry[]>;
  releases: FeatureCatalogRelease[];
};

const sameInstant = (left: string, right: string) =>
  Date.parse(left) === Date.parse(right);

/** The first value that comes twice. */
const firstRepeat = (values: readonly string[]) =>
  values.find((value, index) => values.indexOf(value) !== index);

/**
 * What a Feature with no history in its seed was recorded as: its creation,
 * at the stage it was created at (PLANNED, then a change of stage at
 * `stageSince` when it has moved since), and its target, set at its creation.
 */
function entriesOfCreation(
  feature: Feature,
  user: User,
): FeatureHistoryEntry[] {
  const stage = feature.stage ?? 'PLANNED';
  const movedLater =
    stage !== 'PLANNED' &&
    Date.parse(feature.stageSince) > Date.parse(feature.createdAt);
  const entry = (
    part: Partial<FeatureHistoryEntry>,
    occurredAt: string,
    index: number,
  ): FeatureHistoryEntry => ({
    by: { ...user },
    id: `${feature.id}-history-${index}`,
    kind: 'STAGE',
    occurredAt,
    ...part,
  });

  return [
    entry(
      { stage: { from: null, to: movedLater ? 'PLANNED' : stage } },
      feature.createdAt,
      1,
    ),
    ...(feature.target
      ? [
          entry(
            { kind: 'TARGET', target: { from: null, to: feature.target } },
            feature.createdAt,
            2,
          ),
        ]
      : []),
    ...(movedLater
      ? [
          entry(
            { stage: { from: 'PLANNED', to: stage } },
            feature.stageSince,
            3,
          ),
        ]
      : []),
  ];
}

type Replayed =
  | { problem: string }
  | {
      stage: FeatureStage;
      stageSince: string;
      target: FeatureTarget | null;
    };

/** Whether an entry names a Release by an id the model does not know under that slug and version. */
function namesUnknownRelease(
  entry: FeatureHistoryEntry,
  releases: readonly FeatureCatalogRelease[],
): boolean {
  const release = entry.stage?.release ?? entry.carried?.release;
  if (!release?.id) {
    return false;
  }

  return !releases.some(
    (known) =>
      known.id === release.id &&
      known.slug === release.slug &&
      known.version === release.version,
  );
}

/**
 * What a history leaves a Feature at, written as the API writes it: each
 * change of stage leaves the stage the Feature is at and enters another,
 * each change of target leaves the target it has, and the first entry is the
 * one that created the Feature.
 */
function replay(
  entries: readonly FeatureHistoryEntry[],
  releases: readonly FeatureCatalogRelease[],
): Replayed {
  let stage: FeatureStage | null = null;
  let stageSince = '';
  let target: FeatureTarget | null = null;
  for (const entry of entries) {
    const at = `its entry ${entry.id}`;
    if (namesUnknownRelease(entry, releases)) {
      return { problem: `${at} names a Release the model does not know` };
    }
    if (entry.kind === 'STAGE') {
      const move = entry.stage;
      if (!move) {
        return { problem: `${at} is a STAGE entry with no stage` };
      }
      if (move.from !== stage || move.to === move.from) {
        return {
          problem: `${at} moves it from ${move.from} to ${move.to}, but it was ${stage}`,
        };
      }
      stage = move.to;
      stageSince = entry.occurredAt;
    } else if (entry.kind === 'TARGET') {
      const move = entry.target;
      if (!move || stage === null) {
        return {
          problem: `${at} is a TARGET entry that is not after its creation`,
        };
      }
      if (!sameTarget(move.from, target) || sameTarget(move.from, move.to)) {
        return { problem: `${at} moves a target the Feature does not have` };
      }
      target = move.to;
    }
  }

  return stage === null
    ? { problem: 'has no change of stage in its history' }
    : { stage, stageSince, target };
}

/** Why a Feature and its history cannot both be what the API serves, if they cannot. */
function incoherence(
  feature: Feature,
  entries: readonly FeatureHistoryEntry[],
  releases: readonly FeatureCatalogRelease[],
): string | undefined {
  const left = replay(entries, releases);
  if ('problem' in left) {
    return left.problem;
  }
  const tags = feature.tags ?? [];
  const checks: Array<[ok: boolean, problem: string]> = [
    [
      sameInstant(feature.createdAt, entries[0]?.occurredAt ?? ''),
      'was not created when its first entry says',
    ],
    [
      feature.stage === undefined || feature.stage === left.stage,
      `is ${feature.stage} but its history leaves it ${left.stage}`,
    ],
    [
      sameInstant(feature.stageSince, left.stageSince),
      'has a stageSince that is not the date of its last change of stage',
    ],
    [
      sameTarget(feature.target ?? null, left.target),
      'has a target that its history does not leave',
    ],
    [
      feature.deletable === isDeletable(entries),
      `is deletable: ${feature.deletable}, which its history does not allow`,
    ],
    [
      sameList(tags, normalizedTags(tags)),
      'has tags that are not sorted and unique',
    ],
  ];

  return checks.find(([ok]) => !ok)?.[1];
}

/**
 * The world a seed describes, checked as the API's records are: each member
 * against the generated schemas, the Features and their entries named once,
 * each Feature against its history (what its history leaves it at, when it
 * was created, whether it can be deleted), the history of no Feature that is
 * not there, and the Releases an entry names, which the model knows. A
 * Feature with no history has its creation written for it.
 */
export function normalizeSeed(
  seed: FeatureCatalogSeed,
  user: User,
): FeatureCatalogWorld {
  const label = 'FeatureCatalogAppModel seed';
  const features = structuredClone(
    parseContract(z.array(zFeature), seed.features ?? [], `${label}.features`),
  );
  const given = structuredClone(
    parseContract(
      z.record(z.string(), z.array(zSeedEntry)),
      seed.history ?? {},
      `${label}.history`,
    ),
  );
  const releases = structuredClone(
    parseContract(z.array(zRelease), seed.releases ?? [], `${label}.releases`),
  );
  const history: Record<string, FeatureHistoryEntry[]> = {};
  const fail = (problem: string): never => {
    throw new Error(`${label}: ${problem}`);
  };

  const repeatedSlug = firstRepeat(features.map(({ slug }) => slug));
  if (repeatedSlug) {
    fail(`two Features have the slug "${repeatedSlug}"`);
  }
  const repeatedId = firstRepeat(features.map(({ id }) => id));
  if (repeatedId) {
    fail(`two Features have the id "${repeatedId}"`);
  }
  const lost = Object.keys(given).find(
    (slug) => !features.some((feature) => feature.slug === slug),
  );
  if (lost) {
    fail(`the history of "${lost}" is that of no Feature`);
  }
  for (const [kind, values] of [
    ['slug', releases.map(({ slug }) => slug)],
    ['id', releases.map(({ id }) => id)],
  ] as const) {
    const repeated = firstRepeat(values);
    if (repeated) {
      fail(`two Releases have the ${kind} "${repeated}"`);
    }
  }

  for (const feature of features) {
    const entries = given[feature.slug] ?? entriesOfCreation(feature, user);
    const problem = incoherence(feature, entries, releases);
    if (problem) {
      fail(`Feature "${feature.slug}" ${problem}`);
    }
    history[feature.slug] = entries;
  }
  const repeatedEntry = firstRepeat(
    Object.values(history).flatMap((entries) => entries.map(({ id }) => id)),
  );
  if (repeatedEntry) {
    fail(`two history entries have the id "${repeatedEntry}"`);
  }

  return {
    features: features.map((feature) =>
      compact<StoredFeature>({
        createdAt: feature.createdAt,
        createdBy: feature.createdBy,
        description: feature.description,
        id: feature.id,
        name: feature.name,
        slug: feature.slug,
        stage: feature.stage ?? replayedStage(history[feature.slug]),
        stageSince: feature.stageSince,
        tags: [...(feature.tags ?? [])],
        target: feature.target,
        updatedAt: feature.updatedAt,
        updatedBy: feature.updatedBy,
      }),
    ),
    history,
    releases,
  };
}

/** The stage a history leaves a Feature at, for a Feature of a seed that does not say. */
function replayedStage(entries: readonly FeatureHistoryEntry[] = []) {
  const last = [...entries].reverse().find((entry) => entry.stage);

  return last?.stage?.to ?? 'PLANNED';
}

const DEFAULT_CLOCK = Date.parse('2026-03-01T08:00:00.000Z');

/** The instant the world is at: the one the seed names, else the latest it holds. */
export function startOf(clock: string | undefined, world: FeatureCatalogWorld) {
  if (clock !== undefined) {
    const at = Date.parse(clock);
    if (Number.isNaN(at)) {
      throw new Error(
        `FeatureCatalogAppModel seed.clock ${quoted(clock)} is not an instant`,
      );
    }

    return at;
  }
  const instants = [
    ...world.features.flatMap((row) => [row.createdAt, row.updatedAt]),
    ...Object.values(world.history).flatMap((entries) =>
      entries.map((entry) => entry.occurredAt),
    ),
  ].map((instant) => Date.parse(instant));

  return instants.length > 0 ? Math.max(...instants) : DEFAULT_CLOCK;
}
