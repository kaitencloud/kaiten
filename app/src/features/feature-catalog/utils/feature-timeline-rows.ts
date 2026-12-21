import type { FeatureHistoryEntry, FeatureTarget, User } from '@/api-client';
import {
  type FeatureStage,
  featurePeriodEnd,
  isFeatureStage,
  parseFeaturePeriod,
} from '@/domains/feature-catalog';

/** The Release a change of stage came with, as the entry kept it. */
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
      kind: 'flagLink';
      /** The flag's name when the fact happened. */
      name: string;
    }
  | {
      action: LinkChange;
      kind: 'entitlementLink';
      /** The entitlement's name when the fact happened. */
      name: string;
    }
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
    ...(release
      ? {
          release: {
            linked: release.id !== null,
            slug: release.slug,
            version: release.version,
          },
        }
      : {}),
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

function rowKindOf(entry: FeatureHistoryEntry): TimelineRowKind {
  if (entry.kind === 'STAGE' && entry.stage) {
    return stageRowOf(entry.stage);
  }
  if (entry.kind === 'TARGET' && entry.target) {
    return targetRowOf(entry.target);
  }
  if (entry.kind === 'FLAG_LINK' && entry.flagLink) {
    return {
      action: linkChangeOf(entry.flagLink.action, [
        'linked',
        'unlinked',
        'deleted',
        'roleChanged',
      ]),
      kind: 'flagLink',
      name: linkedName(entry.flagLink.flag),
    };
  }
  if (entry.kind === 'ENTITLEMENT_LINK' && entry.entitlementLink) {
    return {
      action: linkChangeOf(entry.entitlementLink.action, [
        'linked',
        'unlinked',
        'deleted',
      ]),
      kind: 'entitlementLink',
      name: linkedName(entry.entitlementLink.entitlement),
    };
  }

  return { kind: 'other' };
}

/**
 * What a row of the timeline shows for an entry of the history. A change of stage is the
 * creation (it left no stage) or a move between two stages, with the Release it came with
 * and the note it was given. A change of target is set, postponed, brought forward,
 * changed or removed, and carries both targets. A change of a link to a feature flag or to
 * an entitlement says what happened to it and the name of what it links. Any other kind, one
 * the API records later than this build, and an entry without what its kind says it holds,
 * is a row with its date and its author and nothing the screen could word.
 */
export function toTimelineRow(entry: FeatureHistoryEntry): TimelineRow {
  const row = rowKindOf(entry);

  return {
    ...row,
    by: entry.by,
    id: entry.id,
    ...(row.kind !== 'other' && entry.note?.trim() ? { note: entry.note } : {}),
    occurredAt: entry.occurredAt,
  };
}
