import type {
  Feature,
  FeatureEntitlementLink,
  FeatureFlagLink,
  FeatureHistoryEntry,
  FeatureRelease,
  FeatureReleaseLink,
  FeatureTarget,
  User,
} from '@/api-client';
import { TEST_USER } from './build-customer';
import {
  carriedOf,
  type CarriedStep,
  entitlementLinkOf,
  type EntitlementLinkStep,
  flagLinkOf,
  type FlagLinkStep,
  linksOfHistory,
} from './build-feature-links';

type Stage = NonNullable<Feature['stage']>;

const CREATED_AT = '2026-03-01T09:00:00.000Z';

/** The people who recorded the Features of the worlds that the specs, the stories and the tests tell. */
export const ADA: User = { id: 'user-ada', name: 'Ada Lovelace' };
export const GRACE: User = { id: 'user-grace', name: 'Grace Hopper' };

/** The target of a Feature: the stage it aims at, and the period it aims to reach it in. */
export const aimedAt = (
  stage: FeatureTarget['stage'],
  period: string,
): FeatureTarget => ({ period, stage });

/** A Release that was deleted after a change of stage named it: the entry keeps its slug and its version. */
export const DELETED_RELEASE: FeatureRelease = {
  id: null,
  slug: 'release-1-2-0',
  version: 'v1.2.0',
};

/**
 * Build a Feature as the API serves it. Only the name and the slug are needed.
 * A Feature is PLANNED, with no description, no tag and no target, and is
 * deletable while it is PLANNED: a Feature that left PLANNED and came back is
 * not, which `deletable: false` says. Its stage dates from its creation unless
 * `stageSince` says otherwise.
 */
export function buildFeature({
  createdAt = CREATED_AT,
  createdBy = TEST_USER,
  description,
  id,
  name,
  slug,
  stage = 'PLANNED',
  stageSince = createdAt,
  deletable = stage === 'PLANNED',
  tags = [],
  target,
  updatedAt = stageSince,
  updatedBy = createdBy,
}: {
  createdAt?: string;
  /** Who created it. */
  createdBy?: User;
  deletable?: boolean;
  description?: string;
  id?: string;
  name: string;
  slug: string;
  stage?: Stage;
  stageSince?: string;
  tags?: string[];
  target?: FeatureTarget;
  updatedAt?: string;
  /** Who last changed it; its creator when left out. */
  updatedBy?: User;
}): Feature {
  return {
    createdAt,
    createdBy: { ...createdBy },
    deletable,
    ...(description === undefined ? {} : { description }),
    id: id ?? `feature-${slug}`,
    name,
    slug,
    stage,
    stageSince,
    tags,
    ...(target === undefined ? {} : { target }),
    updatedAt,
    updatedBy: { ...updatedBy },
  };
}

/**
 * Build one entry of a Feature's history: a change of stage (`stage`, with the
 * stage it leaves, null on the entry that created the Feature, and the Release
 * it came with), a change of target (`target`, null on a side with none), a
 * change of a link to a feature flag (`flagLink`) or to an entitlement
 * (`entitlementLink`), or a fact about a Release named as carrying the Feature
 * (`carried`). An entry with none of them says its kind itself: it is one the
 * timeline has no words for.
 */
export function buildFeatureHistoryEntry({
  by = TEST_USER,
  carried,
  entitlementLink,
  flagLink,
  id,
  kind,
  note,
  occurredAt = CREATED_AT,
  stage,
  target,
}: {
  by?: User;
  carried?: FeatureHistoryEntry['carried'];
  entitlementLink?: FeatureHistoryEntry['entitlementLink'];
  flagLink?: FeatureHistoryEntry['flagLink'];
  id: string;
  /** Left out, it is the kind of the member given: STAGE with a `stage`, TARGET with a `target`, FLAG_LINK with a `flagLink`, ENTITLEMENT_LINK with an `entitlementLink`, CARRIED with a `carried`. */
  kind?: FeatureHistoryEntry['kind'];
  note?: string;
  occurredAt?: string;
  stage?: { from: Stage | null; release?: FeatureRelease; to: Stage };
  target?: { from: FeatureTarget | null; to: FeatureTarget | null };
}): FeatureHistoryEntry {
  const entryKind =
    kind ??
    (stage
      ? 'STAGE'
      : target
        ? 'TARGET'
        : flagLink
          ? 'FLAG_LINK'
          : entitlementLink
            ? 'ENTITLEMENT_LINK'
            : carried
              ? 'CARRIED'
              : undefined);
  if (entryKind === undefined) {
    throw new Error(
      'buildFeatureHistoryEntry: an entry with none of a stage, a target and a link needs its kind',
    );
  }

  return {
    by: { ...by },
    id,
    kind: entryKind,
    ...(note === undefined ? {} : { note }),
    occurredAt,
    ...(stage ? { stage } : {}),
    ...(target ? { target } : {}),
    ...(flagLink ? { flagLink } : {}),
    ...(entitlementLink ? { entitlementLink } : {}),
    ...(carried ? { carried } : {}),
  };
}

/** One fact of the journal a Feature is told from, in the order it was recorded. */
export type FeatureRecordStep = {
  at: string;
  /** Who recorded it; the Feature's own author when left out. */
  by?: User;
  /** The fact about a Release named as carrying the Feature: no stage, no target, and the Feature itself is left as it is. */
  carried?: CarriedStep;
  /** The fact of a link to an entitlement: no stage, no target, and the Feature itself is left as it is. */
  entitlementLink?: EntitlementLinkStep;
  /** The fact of a link to a feature flag: no stage, no target, and the Feature itself is left as it is. */
  flagLink?: FlagLinkStep;
  /** The kind of a step that gives no member: an entry the timeline has no words for, such as a CARRIED one that names no Release. */
  kind?: FeatureHistoryEntry['kind'];
  note?: string;
  /** The Release a change of stage came with. */
  release?: FeatureRelease;
  /** A change of stage: the stage it leaves (null at creation) and the one it enters. */
  stage?: [from: Stage | null, to: Stage];
  /** A change of target: null on a side with none. */
  target?: [from: FeatureTarget | null, to: FeatureTarget | null];
};

/** A Feature with its history, as a model takes them in its seed. */
export type FeatureRecord = {
  /** The links to entitlements the journal leaves, live and ended, in the order they were made. */
  entitlementLinks: FeatureEntitlementLink[];
  feature: Feature;
  /** The links to feature flags the journal leaves. */
  flagLinks: FeatureFlagLink[];
  history: FeatureHistoryEntry[];
  /** The entries of the Releases named as carrying the Feature that the journal leaves. */
  releaseLinks: FeatureReleaseLink[];
};

/**
 * Tell a Feature from its journal: the history is what the steps record, and
 * the Feature is what the API would serve once they were: created at the first
 * step, at the stage and the target the last ones left, deletable while no
 * step left PLANNED. Edits that write no history (a name, a description, tags)
 * are told by `updatedAt`, which is the last step unless it says otherwise.
 * The first step creates the Feature, so it is a change of stage from null.
 */
export function buildFeatureRecord({
  by = TEST_USER,
  description,
  id,
  name,
  slug,
  steps,
  tags,
  updatedAt,
}: {
  by?: User;
  description?: string;
  id?: string;
  name: string;
  slug: string;
  steps: FeatureRecordStep[];
  tags?: string[];
  updatedAt?: string;
}): FeatureRecord {
  const history = steps.map((step, index) =>
    buildFeatureHistoryEntry({
      by: step.by ?? by,
      carried: step.carried && carriedOf(step.carried),
      entitlementLink:
        step.entitlementLink && entitlementLinkOf(step.entitlementLink),
      flagLink: step.flagLink && flagLinkOf(step.flagLink),
      id: `${slug}-entry-${index + 1}`,
      kind: step.kind,
      note: step.note,
      occurredAt: step.at,
      stage: step.stage && {
        from: step.stage[0],
        ...(step.release ? { release: step.release } : {}),
        to: step.stage[1],
      },
      target: step.target && { from: step.target[0], to: step.target[1] },
    }),
  );
  const moves = history.filter((entry) => entry.stage);
  const lastMove = moves.at(-1);
  const created = history[0];
  if (!created || !lastMove?.stage) {
    throw new Error(`buildFeatureRecord: ${slug} has no change of stage`);
  }
  const lastTarget = [...history].reverse().find((entry) => entry.target);
  // A link leaves the Feature as it is, and so does naming a Release: its `updatedAt` is that of
  // the last thing that changed it.
  const lastChange = [...history]
    .reverse()
    .find(
      (entry) =>
        entry.kind !== 'FLAG_LINK' &&
        entry.kind !== 'ENTITLEMENT_LINK' &&
        !entry.carried,
    );
  const types = {
    entitlements: new Map(
      steps.flatMap(({ entitlementLink: link }) =>
        link?.entitlement.type
          ? [[link.entitlement.slug, link.entitlement.type] as const]
          : [],
      ),
    ),
    flags: new Map(
      steps.flatMap(({ flagLink: link }) =>
        link?.flag.type ? [[link.flag.slug, link.flag.type] as const] : [],
      ),
    ),
  };

  return {
    ...linksOfHistory(slug, history, types),
    feature: buildFeature({
      createdAt: created.occurredAt,
      createdBy: created.by,
      deletable: moves.every((entry) => entry.stage?.to === 'PLANNED'),
      description,
      id,
      name,
      slug,
      stage: lastMove.stage.to,
      stageSince: lastMove.occurredAt,
      tags,
      target: lastTarget?.target?.to ?? undefined,
      updatedAt: updatedAt ?? lastChange?.occurredAt,
      updatedBy: lastChange?.by,
    }),
    history,
  };
}

/**
 * The seed of a model from the Features told by their journals. The links are there only when a
 * Feature has some.
 */
export function featureSeedOf(records: readonly FeatureRecord[]) {
  const linked = <Link>(links: (record: FeatureRecord) => Link[]) =>
    records.filter((record) => links(record).length > 0);
  const flagLinks = linked((record) => record.flagLinks);
  const entitlementLinks = linked((record) => record.entitlementLinks);
  const releaseLinks = linked((record) => record.releaseLinks);

  return {
    ...(entitlementLinks.length > 0
      ? {
          entitlementLinks: Object.fromEntries(
            entitlementLinks.map((record) => [
              record.feature.slug,
              record.entitlementLinks,
            ]),
          ),
        }
      : {}),
    features: records.map((record) => record.feature),
    ...(flagLinks.length > 0
      ? {
          flagLinks: Object.fromEntries(
            flagLinks.map((record) => [record.feature.slug, record.flagLinks]),
          ),
        }
      : {}),
    history: Object.fromEntries(
      records.map((record) => [record.feature.slug, record.history]),
    ),
    ...(releaseLinks.length > 0
      ? {
          releaseLinks: Object.fromEntries(
            releaseLinks.map((record) => [
              record.feature.slug,
              record.releaseLinks,
            ]),
          ),
        }
      : {}),
  };
}
