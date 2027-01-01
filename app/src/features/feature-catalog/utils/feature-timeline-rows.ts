import type {
  FeatureFlag,
  FeatureHistoryEntry,
  FeatureTarget,
  User,
} from '@/api-client';
import {
  type FeatureStage,
  featurePeriodEnd,
  FLAG_LINK_ROLES,
  type FlagLinkRole,
  isFeatureStage,
  parseFeaturePeriod,
} from '@/domains/feature-catalog';
import { flagPageSlugOf } from './feature-flag-links';

/**
 * A Release an entry names, as the entry kept it: the one a change of stage came with, or a
 * linked one.
 */
export type TimelineRelease = {
  /** Whether the Release still exists, so that its page can be linked: the entry keeps the slug and the version of one that was deleted. */
  linked: boolean;
  slug: string;
  version: string;
};

/** How a change of target reads, told from the two targets. */
export type TargetChange =
  | 'set'
  | 'postponed'
  | 'broughtForward'
  | 'changed'
  | 'removed';

/**
 * What happened to a link, as the screen words it. The API's set of actions is open, and the
 * one a build does not know reads as a change.
 */
export type LinkChange =
  | 'linked'
  | 'unlinked'
  | 'deleted'
  | 'roleChanged'
  | 'changed';

type TimelineRowKind =
  | { kind: 'created'; stage: FeatureStage }
  | {
      kind: 'moved';
      from: FeatureStage;
      release?: TimelineRelease;
      to: FeatureStage;
    }
  | {
      change: TargetChange;
      from: FeatureTarget | null;
      kind: 'target';
      to: FeatureTarget | null;
    }
  | {
      action: LinkChange;
      /** The role the link had before, on a change of role that started from one. */
      fromRole?: FlagLinkRole;
      kind: 'flagLink';
      /** The flag's name when the fact happened. */
      name: string;
      /** Where the flag's page is now: none once the flag is deleted. */
      pageSlug: string | null;
      /** The link's role after the fact, or the one it had when it ended. Absent when it has none, or one this build does not know. */
      role?: FlagLinkRole;
    }
  | {
      action: LinkChange;
      kind: 'entitlementLink';
      /** The entitlement's name when the fact happened. */
      name: string;
      /** Where the entitlement's page is: none once the entitlement is deleted. */
      pageSlug: string | null;
    }
  | { action: LinkChange; kind: 'releaseLink'; release: TimelineRelease }
  | { kind: 'other' };

/** What one row of the timeline shows, without any wording: the screen words it. */
export type TimelineRow = TimelineRowKind & {
  by: User;
  id: string;
  /** The note given with a change of stage, when there is one. */
  note?: string;
  occurredAt: string;
};

// The end of a target's period, as an instant. Nothing when the period is not one this
// build reads.
function periodEndOf(target: FeatureTarget): number | undefined {
  const period = parseFeaturePeriod(target.period);

  return period ? featurePeriodEnd(period).getTime() : undefined;
}

/**
 * How a target that moved reads. The same stage aimed at a later period is postponed, at
 * an earlier one brought forward, and the periods are compared by where they end, so that
 * `2027` and `2027-Q4` are the same date. Another stage, the same period or a period that
 * cannot be read is a change, which never says which way it went.
 */
function moveOf(from: FeatureTarget, to: FeatureTarget): TargetChange {
  const before = periodEndOf(from);
  const after = periodEndOf(to);
  if (from.stage !== to.stage || before === undefined || after === undefined) {
    return 'changed';
  }
  if (after > before) {
    return 'postponed';
  }

  return after < before ? 'broughtForward' : 'changed';
}

function targetRowOf(
  target: NonNullable<FeatureHistoryEntry['target']>,
): TimelineRowKind {
  const { from, to } = target;
  if (from && to) {
    return { change: moveOf(from, to), from, kind: 'target', to };
  }
  if (to) {
    return { change: 'set', from: null, kind: 'target', to };
  }
  if (from) {
    return { change: 'removed', from, kind: 'target', to: null };
  }

  return { kind: 'other' };
}

// A Release that was deleted has no id, and no page is left to link to.
function timelineReleaseOf({
  id,
  slug,
  version,
}: NonNullable<
  NonNullable<FeatureHistoryEntry['stage']>['release']
>): TimelineRelease {
  return { linked: id !== null, slug, version };
}

function stageRowOf(
  move: NonNullable<FeatureHistoryEntry['stage']>,
): TimelineRowKind {
  const { from, release, to } = move;
  if (!isFeatureStage(to) || (from !== null && !isFeatureStage(from))) {
    return { kind: 'other' };
  }
  if (from === null) {
    return { kind: 'created', stage: to };
  }

  return {
    from,
    kind: 'moved',
    ...(release ? { release: timelineReleaseOf(release) } : {}),
    to,
  };
}

const LINK_CHANGES: Record<string, LinkChange> = {
  DELETED: 'deleted',
  LINKED: 'linked',
  ROLE_CHANGED: 'roleChanged',
  UNLINKED: 'unlinked',
};

// The name an entry kept for what it linked, or its slug when the name is blank.
function linkedName({ name, slug }: { name: string; slug: string }): string {
  return name.trim() ? name : slug;
}

function linkChangeOf(action: string, allowed: readonly LinkChange[]) {
  const change = Object.hasOwn(LINK_CHANGES, action)
    ? LINK_CHANGES[action]
    : undefined;

  return change && allowed.includes(change) ? change : 'changed';
}

// A role this build can word, or nothing: the link has none, or the API names one that is newer
// than this build.
function knownRole(role: string | null | undefined): FlagLinkRole | undefined {
  return FLAG_LINK_ROLES.find((known) => known === role);
}

// A role the API names that this build cannot word.
const isUnknownRole = (role: string | null | undefined) =>
  role != null && knownRole(role) === undefined;

function flagLinkRowOf(
  move: NonNullable<FeatureHistoryEntry['flagLink']>,
  flags: readonly FeatureFlag[] | undefined,
): TimelineRowKind {
  const action = linkChangeOf(move.action, [
    'linked',
    'unlinked',
    'deleted',
    'roleChanged',
  ]);
  const name = linkedName(move.flag);
  const pageSlug = flagPageSlugOf(move.flag, flags);
  const unreadable =
    action === 'roleChanged' &&
    (isUnknownRole(move.role) || isUnknownRole(move.fromRole));
  if (unreadable) {
    // A change from or to a role the sentence cannot name reads as a change of the link.
    return { action: 'changed', kind: 'flagLink', name, pageSlug };
  }
  const role = knownRole(move.role);
  const fromRole =
    action === 'roleChanged' ? knownRole(move.fromRole) : undefined;

  return {
    action,
    ...(fromRole ? { fromRole } : {}),
    kind: 'flagLink',
    name,
    pageSlug,
    ...(role ? { role } : {}),
  };
}

// An entitlement keeps its slug for good, so the entry's is where its page is while it exists.
function entitlementLinkRowOf(
  move: NonNullable<FeatureHistoryEntry['entitlementLink']>,
): TimelineRowKind {
  const { entitlement } = move;

  return {
    action: linkChangeOf(move.action, ['linked', 'unlinked', 'deleted']),
    kind: 'entitlementLink',
    name: linkedName(entitlement),
    pageSlug: entitlement.id === null ? null : entitlement.slug,
  };
}

function releaseLinkRowOf(
  action: string,
  release: NonNullable<NonNullable<FeatureHistoryEntry['carried']>['release']>,
): TimelineRowKind {
  return {
    action: linkChangeOf(action, ['linked', 'unlinked', 'deleted']),
    kind: 'releaseLink',
    release: timelineReleaseOf(release),
  };
}

function rowKindOf(
  entry: FeatureHistoryEntry,
  flags: readonly FeatureFlag[] | undefined,
): TimelineRowKind {
  if (entry.kind === 'STAGE' && entry.stage) {
    return stageRowOf(entry.stage);
  }
  if (entry.kind === 'TARGET' && entry.target) {
    return targetRowOf(entry.target);
  }
  if (entry.kind === 'FLAG_LINK' && entry.flagLink) {
    return flagLinkRowOf(entry.flagLink, flags);
  }
  if (entry.kind === 'ENTITLEMENT_LINK' && entry.entitlementLink) {
    return entitlementLinkRowOf(entry.entitlementLink);
  }
  if (entry.kind === 'CARRIED' && entry.carried?.release) {
    return releaseLinkRowOf(entry.carried.action, entry.carried.release);
  }

  return { kind: 'other' };
}

/**
 * What a row of the timeline shows for an entry of the history. A change of stage is the
 * creation (it left no stage) or a move between two stages, with the Release it came with
 * and the note it was given. A change of target is set, postponed, brought forward,
 * changed or removed, and carries both targets. A change of a link to a feature flag or to
 * an entitlement says what happened to it, the name of what it links and where its page is, for
 * which `flags`, the flags of the organization when they are read, give the slug a flag has
 * now; for a feature flag it also carries the role the link has, had, or moved from. A change
 * of a link to a Release says what happened to it and carries the Release. Any other kind, one
 * this screen does not know, and an entry without what its kind says it holds (a CARRIED one
 * that names no Release included), is a row with its date and its author and nothing the screen
 * could word.
 */
export function toTimelineRow(
  entry: FeatureHistoryEntry,
  flags?: readonly FeatureFlag[],
): TimelineRow {
  const row = rowKindOf(entry, flags);

  return {
    ...row,
    by: entry.by,
    id: entry.id,
    ...(row.kind !== 'other' && entry.note?.trim() ? { note: entry.note } : {}),
    occurredAt: entry.occurredAt,
  };
}
