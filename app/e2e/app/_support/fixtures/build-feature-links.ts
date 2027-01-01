import type {
  FeatureEntitlementLink,
  FeatureFlag,
  FeatureFlagLink,
  FeatureHistoryEntry,
  FeatureRelease,
  FeatureReleaseLink,
  User,
} from '@/api-client';
import { TEST_USER } from './build-customer';

type Role = NonNullable<FeatureFlagLink['role']>;
type EntitlementType = NonNullable<
  FeatureEntitlementLink['entitlement']['type']
>;

const CREATED_AT = '2026-03-01T09:00:00.000Z';

/** How a link ended: unlinked by a person, or with the deletion of what it named. */
export type EndedLink = {
  /** UNLINKED by a person, DELETED by the deletion of the flag, the entitlement or the Release. */
  as: 'DELETED' | 'UNLINKED';
  at: string;
  by?: User;
};

/**
 * One link of a Feature to a feature flag, as the API serves it: live, or ended with the copy of
 * what it named, whose type it no longer knows. The flag is named by its slug alone, the rest
 * following from it.
 */
export function buildFeatureFlagLink({
  ended,
  flag,
  id,
  linkedAt = CREATED_AT,
  linkedBy = TEST_USER,
  role = null,
}: {
  ended?: EndedLink;
  flag: {
    /** Null once the flag is deleted. */
    id?: string | null;
    name?: string;
    slug: string;
    /** Of a live link only: an ended one does not know it. */
    type?: FeatureFlag['type'];
  };
  id?: string;
  linkedAt?: string;
  linkedBy?: User;
  role?: Role | null;
}): FeatureFlagLink {
  return {
    endedAs: ended?.as ?? null,
    endedAt: ended?.at ?? null,
    endedBy: ended ? { ...(ended.by ?? linkedBy) } : null,
    flag: {
      id: flag.id === undefined ? `feature-flag-${flag.slug}` : flag.id,
      name: flag.name ?? flag.slug,
      slug: flag.slug,
      type: ended ? null : (flag.type ?? 'boolean'),
    },
    id: id ?? `link-to-${flag.slug}`,
    linkedAt,
    linkedBy: { ...linkedBy },
    role,
  };
}

/** The same for a link to an entitlement, which has no role. */
export function buildFeatureEntitlementLink({
  ended,
  entitlement,
  id,
  linkedAt = CREATED_AT,
  linkedBy = TEST_USER,
}: {
  ended?: EndedLink;
  entitlement: {
    id?: string | null;
    name?: string;
    slug: string;
    type?: EntitlementType;
  };
  id?: string;
  linkedAt?: string;
  linkedBy?: User;
}): FeatureEntitlementLink {
  return {
    endedAs: ended?.as ?? null,
    endedAt: ended?.at ?? null,
    endedBy: ended ? { ...(ended.by ?? linkedBy) } : null,
    entitlement: {
      id:
        entitlement.id === undefined
          ? `entitlement-${entitlement.slug}`
          : entitlement.id,
      name: entitlement.name ?? entitlement.slug,
      slug: entitlement.slug,
      type: ended ? null : (entitlement.type ?? 'BOOLEAN'),
    },
    id: id ?? `link-to-${entitlement.slug}`,
    linkedAt,
    linkedBy: { ...linkedBy },
  };
}

/**
 * The same for the entry that names a Release as carrying the Feature. The Release is named by its
 * slug and its version: a live entry shows the Release's own, an ended one the copy it kept.
 */
export function buildFeatureReleaseLink({
  ended,
  id,
  linkedAt = CREATED_AT,
  linkedBy = TEST_USER,
  release,
}: {
  ended?: EndedLink;
  id?: string;
  linkedAt?: string;
  linkedBy?: User;
  release: {
    /** Null once the Release is deleted. */
    id?: string | null;
    slug: string;
    version: string;
  };
}): FeatureReleaseLink {
  return {
    endedAs: ended?.as ?? null,
    endedAt: ended?.at ?? null,
    endedBy: ended ? { ...(ended.by ?? linkedBy) } : null,
    id: id ?? `link-to-${release.slug}`,
    linkedAt,
    linkedBy: { ...linkedBy },
    release: {
      id: release.id === undefined ? release.slug : release.id,
      slug: release.slug,
      version: release.version,
    },
  };
}

/**
 * The fact of a link to a flag a step of a journal tells: what the entry records, and the type of
 * the flag, which an entry does not carry and the link it makes shows while it is live. A flag that
 * was deleted has no id, in every entry that names it.
 */
export type FlagLinkStep = {
  action: NonNullable<FeatureHistoryEntry['flagLink']>['action'];
  flag: {
    id: string | null;
    name: string;
    slug: string;
    type?: FeatureFlag['type'];
  };
  /** The role before a change of role; none when left out. */
  fromRole?: Role | null;
  /** The role after the fact, the role it had for an unlink or a deletion; none when left out. */
  role?: Role | null;
};

export type EntitlementLinkStep = {
  action: NonNullable<FeatureHistoryEntry['entitlementLink']>['action'];
  entitlement: {
    id: string | null;
    name: string;
    slug: string;
    type?: EntitlementType;
  };
};

/**
 * The fact about a Release named as carrying the Feature that a step tells: named, withdrawn, or
 * deleted while it was named. A Release that was deleted has no id, in every entry that names it.
 */
export type CarriedStep = {
  action: NonNullable<FeatureHistoryEntry['carried']>['action'];
  release: FeatureRelease;
};

/** The entry of the history a step of a link tells. */
export const flagLinkOf = (step: FlagLinkStep) => ({
  action: step.action,
  flag: { id: step.flag.id, name: step.flag.name, slug: step.flag.slug },
  fromRole: step.fromRole ?? null,
  role: step.role ?? null,
});

export const entitlementLinkOf = (step: EntitlementLinkStep) => ({
  action: step.action,
  entitlement: {
    id: step.entitlement.id,
    name: step.entitlement.name,
    slug: step.entitlement.slug,
  },
});

export const carriedOf = (step: CarriedStep) => ({
  action: step.action,
  release: { ...step.release },
});

/**
 * The links a Feature's history leaves, as the API serves them, in the order they were made: a
 * `LINKED` entry makes one, `ROLE_CHANGED` changes the role of the live link to that flag,
 * `UNLINKED` and `DELETED` end it, keeping the name and the slug the entry gives (the slug and the
 * version, of a Release). The flags, the entitlements and the Releases are told apart by their
 * slugs as the entries name them. `types` says the type of a flag or an
 * entitlement a live link names, where it is not the default (a boolean flag, a boolean
 * entitlement).
 */
export function linksOfHistory(
  slug: string,
  history: readonly FeatureHistoryEntry[],
  types: {
    entitlements?: ReadonlyMap<string, EntitlementType>;
    flags?: ReadonlyMap<string, FeatureFlag['type']>;
  } = {},
): {
  entitlementLinks: FeatureEntitlementLink[];
  flagLinks: FeatureFlagLink[];
  releaseLinks: FeatureReleaseLink[];
} {
  const flagLinks: FeatureFlagLink[] = [];
  const entitlementLinks: FeatureEntitlementLink[] = [];
  const releaseLinks: FeatureReleaseLink[] = [];
  const fail = (entry: FeatureHistoryEntry, why: string): never => {
    throw new Error(`linksOfHistory: ${slug}, entry ${entry.id}: ${why}`);
  };
  for (const entry of history) {
    const flag = entry.flagLink;
    if (flag) {
      const live = flagLinks.find(
        (link) => link.endedAt === null && link.flag.slug === flag.flag.slug,
      );
      if (flag.action === 'LINKED') {
        if (live) {
          fail(entry, `${flag.flag.slug} is linked already`);
        }
        flagLinks.push(
          buildFeatureFlagLink({
            flag: { ...flag.flag, type: types.flags?.get(flag.flag.slug) },
            id: `${slug}-flag-link-${flagLinks.length + 1}`,
            linkedAt: entry.occurredAt,
            linkedBy: entry.by,
            role: flag.role,
          }),
        );
      } else if (!live) {
        fail(entry, `${flag.flag.slug} is not linked`);
      } else if (flag.action === 'ROLE_CHANGED') {
        live.role = flag.role;
      } else {
        live.endedAs = flag.action;
        live.endedAt = entry.occurredAt;
        live.endedBy = { ...entry.by };
        live.flag = { ...flag.flag, type: null };
      }
    }
    const entitlement = entry.entitlementLink;
    if (entitlement) {
      const live = entitlementLinks.find(
        (link) =>
          link.endedAt === null &&
          link.entitlement.slug === entitlement.entitlement.slug,
      );
      if (entitlement.action === 'LINKED') {
        if (live) {
          fail(entry, `${entitlement.entitlement.slug} is linked already`);
        }
        entitlementLinks.push(
          buildFeatureEntitlementLink({
            entitlement: {
              ...entitlement.entitlement,
              type: types.entitlements?.get(entitlement.entitlement.slug),
            },
            id: `${slug}-entitlement-link-${entitlementLinks.length + 1}`,
            linkedAt: entry.occurredAt,
            linkedBy: entry.by,
          }),
        );
      } else if (!live) {
        fail(entry, `${entitlement.entitlement.slug} is not linked`);
      } else {
        live.endedAs = entitlement.action;
        live.endedAt = entry.occurredAt;
        live.endedBy = { ...entry.by };
        live.entitlement = { ...entitlement.entitlement, type: null };
      }
    }
    const carried = entry.carried;
    const release = carried?.release;
    if (carried && release) {
      const live = releaseLinks.find(
        (link) => link.endedAt === null && link.release.slug === release.slug,
      );
      if (carried.action === 'LINKED') {
        if (live) {
          fail(entry, `${release.slug} is linked already`);
        }
        releaseLinks.push(
          buildFeatureReleaseLink({
            id: `${slug}-release-link-${releaseLinks.length + 1}`,
            linkedAt: entry.occurredAt,
            linkedBy: entry.by,
            release,
          }),
        );
      } else if (!live) {
        fail(entry, `${release.slug} is not linked`);
      } else {
        live.endedAs = carried.action;
        live.endedAt = entry.occurredAt;
        live.endedBy = { ...entry.by };
        live.release = { ...release };
      }
    }
  }

  return { entitlementLinks, flagLinks, releaseLinks };
}
