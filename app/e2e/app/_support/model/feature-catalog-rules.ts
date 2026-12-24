import type {
  FeatureHistoryEntry,
  FeatureTarget,
  FeatureWarning,
  FeatureWarningZone,
} from '@/api-client';
import type { FeatureCursor } from './feature-catalog-pages';
import type { FeatureStage, StoredFeature } from './feature-catalog-types';

export const clone = <T>(value: T): T => structuredClone(value);

/** A string as the API quotes it in its words (Go's %q). */
export const quoted = (text: string) => JSON.stringify(text);

/** An object without the members that are `undefined`, as the API sends it. */
export const compact = <T extends object>(value: T): T =>
  Object.fromEntries(
    Object.entries(value).filter(([, member]) => member !== undefined),
  ) as T;

/**
 * A Feature's tags as it keeps them: no duplicates, in the byte order the
 * database sorts them in (a tag is ASCII).
 */
export const normalizedTags = (tags: readonly string[]): string[] =>
  [...new Set(tags)].sort();

/** Whether two targets are the same, none included: one period has one spelling. */
export const sameTarget = (
  left: FeatureTarget | null | undefined,
  right: FeatureTarget | null | undefined,
): boolean =>
  !left || !right
    ? !left && !right
    : left.stage === right.stage && left.period === right.period;

/** Whether two lists hold the same strings in the same order. */
export const sameList = (left: readonly string[], right: readonly string[]) =>
  left.length === right.length && left.every((tag, i) => tag === right[i]);

/**
 * The deletion rule: a Feature can be deleted while no STAGE entry of its
 * history has ever moved it to another stage than PLANNED, whatever stage it
 * is at. The entry that created it counts.
 */
export const isDeletable = (history: readonly FeatureHistoryEntry[]) =>
  !history.some(
    (entry) =>
      entry.kind === 'STAGE' && entry.stage && entry.stage.to !== 'PLANNED',
  );

/** Whether an earlier change of stage named the Release it came with, as the entry copied it. */
export const namedARelease = (history: readonly FeatureHistoryEntry[]) =>
  history.some((entry) => entry.kind === 'STAGE' && entry.stage?.release);

/** What the API says of a Feature that moved to GA with nothing to say where it is carried. */
export const GA_WITHOUT_CARRIER: FeatureWarning = {
  code: 'GA_WITHOUT_CARRIER',
  message:
    'Nothing records where this Feature is carried: no Release is named for it, and no change of its stage names the Release it came with.',
};

/**
 * What the API says of a Feature that moved to ARCHIVED while Instances are
 * still granted an entitlement it is linked to: the fact and its number, with
 * no advice.
 */
export const archivedWithGrantedInstances = (
  count: number,
): FeatureWarning => ({
  code: 'ARCHIVED_WITH_GRANTED_INSTANCES',
  instanceCount: count,
  message:
    count === 1
      ? '1 Instance is still granted an entitlement this Feature is linked to.'
      : `${count} Instances are still granted an entitlement this Feature is linked to.`,
});

/**
 * What the API says of a Feature that moved to ARCHIVED while deployment zones currently run a
 * Release named as carrying it: their number for every caller, and the zones themselves only for
 * one that may read deployment zones.
 */
export const archivedWithCarryingZones = (
  zones: readonly FeatureWarningZone[],
  zonesReadable: boolean,
): FeatureWarning => ({
  code: 'ARCHIVED_WITH_CARRYING_ZONES',
  message:
    zones.length === 1
      ? '1 deployment zone currently runs a Release linked to this Feature.'
      : `${zones.length} deployment zones currently run a Release linked to this Feature.`,
  zoneCount: zones.length,
  ...(zonesReadable ? { zones: zones.map((zone) => ({ ...zone })) } : {}),
});

/** What a change of stage reads of the Releases named as carrying the Feature. */
type Carried = {
  /** A Release is named as carrying the Feature, by an entry that has not ended. */
  carriedNow?: boolean;
  /** The zones whose current Release is so named, in the order the warning lists them. */
  carryingZones?: readonly FeatureWarningZone[];
  /** The caller may read deployment zones, so the warning names them. */
  zonesReadable?: boolean;
};

/**
 * What a change of stage notices without refusing it: a move to GA that names
 * no Release, when no earlier change of stage named one either and no Release
 * is named as carrying the Feature, and a move to ARCHIVED while Instances
 * (`grantedInstances`, each counted once) are granted an entitlement the
 * Feature is linked to, or while deployment zones currently run a Release named
 * as carrying it, in that order. Never null.
 */
export const stageWarnings = (
  to: FeatureStage,
  namesRelease: boolean,
  namedBefore: boolean,
  grantedInstances = 0,
  {
    carriedNow = false,
    carryingZones = [],
    zonesReadable = true,
  }: Carried = {},
): FeatureWarning[] => [
  ...(to === 'GA' && !namesRelease && !namedBefore && !carriedNow
    ? [{ ...GA_WITHOUT_CARRIER }]
    : []),
  ...(to === 'ARCHIVED' && grantedInstances > 0
    ? [archivedWithGrantedInstances(grantedInstances)]
    : []),
  ...(to === 'ARCHIVED' && carryingZones.length > 0
    ? [archivedWithCarryingZones(carryingZones, zonesReadable)]
    : []),
];

/**
 * The links of a Feature as the API lists them: the live ones first and, when asked, the ended
 * ones after them, each group newest first by the date it was made, then by id.
 */
export const listedLinks = <
  Link extends { endedAt: string | null; id: string; linkedAt: string },
>(
  links: readonly Link[],
  includeEnded: boolean,
): Link[] => {
  const newest = (left: Link, right: Link) =>
    Date.parse(right.linkedAt) - Date.parse(left.linkedAt) ||
    (left.id < right.id ? 1 : left.id > right.id ? -1 : 0);

  return [
    ...links.filter(({ endedAt }) => endedAt === null).sort(newest),
    ...(includeEnded
      ? links.filter(({ endedAt }) => endedAt !== null).sort(newest)
      : []),
  ];
};

/** Newest first by creation, then by id: the order the list of Features is read in. */
export const newestFirst = (left: StoredFeature, right: StoredFeature) =>
  Date.parse(right.createdAt) - Date.parse(left.createdAt) ||
  (left.id < right.id ? 1 : left.id > right.id ? -1 : 0);

/** Whether a row is after the one a cursor names in that order. */
export const comesAfter = (row: StoredFeature, cursor: FeatureCursor) => {
  const created = Date.parse(row.createdAt);

  return (
    created < cursor.createdAt ||
    (created === cursor.createdAt && row.id < cursor.id)
  );
};
