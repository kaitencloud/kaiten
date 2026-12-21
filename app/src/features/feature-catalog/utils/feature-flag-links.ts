import type { FeatureFlag, FeatureFlagLink } from '@/api-client';
import { betaStageOf } from '@/domains/flag-signals';

/** How a Feature uses a flag it is linked to. */
export type FlagLinkRole = NonNullable<FeatureFlagLink['role']>;

/** The roles a link can have, in the order they are offered. */
export const FLAG_LINK_ROLES = [
  'GATING',
  'ROLLOUT',
  'AB_TEST',
  'KILL_SWITCH',
] as const satisfies readonly FlagLinkRole[];

/** What a list of roles holds for a link that has none: the roles have no empty value of their own. */
export const NO_ROLE = 'none';

/** The choices of a role: none, then the four roles. */
export const ROLE_OPTIONS = [NO_ROLE, ...FLAG_LINK_ROLES] as const;

export type RoleOption = (typeof ROLE_OPTIONS)[number];

/** The choice that stands for a link's role. */
export const roleOptionOf = (role: FeatureFlagLink['role']): RoleOption =>
  role ?? NO_ROLE;

/**
 * The body of the write of a link with the role chosen. The API replaces the link as a whole, so a
 * body with no role is how a link is left with none.
 */
export function roleBodyOf(option: string): { role: FlagLinkRole } | undefined {
  const role = FLAG_LINK_ROLES.find((known) => known === option);

  return role ? { role } : undefined;
}

/** A link that has not ended. */
export const isLiveLink = (link: FeatureFlagLink): boolean =>
  link.endedAt === null;

/** The links with the live ones first, each kind in the order the API gave it. */
export function liveLinksFirst(
  links: readonly FeatureFlagLink[],
): FeatureFlagLink[] {
  return [...links.filter(isLiveLink), ...links.filter((l) => !isLiveLink(l))];
}

/** What the link says of its flag, matched with the flag the organization has now, when it is read. */
export type FlagLinkRow = {
  /** The stage the flag's metadata names as a beta, as written; none when the flag has none or is not known. */
  betaStage: string | null;
  /** The flag as the organization has it now: absent when it is gone or the flags are not read. */
  flag: FeatureFlag | undefined;
  link: FeatureFlagLink;
  live: boolean;
  /** Where the flag's page is: the slug the flag has now, or none once it is gone. */
  pageSlug: string | null;
};

/**
 * The flag of a link: by its id while it has one, which survives a rename, or else by the slug the
 * link names. A flag the API says is gone is none, whatever a flag of the same slug is now.
 */
export function flagOfLink(
  link: FeatureFlagLink,
  flags: readonly FeatureFlag[] | undefined,
): FeatureFlag | undefined {
  if (!flags || link.flag.id === null) {
    return undefined;
  }

  return flags.find((flag) => flag.id === link.flag.id);
}

/**
 * The stage a flag's metadata names, one of the console's own or the organization's, which is
 * shown as it is written. A flag that names none, or a stage that is not text, has none.
 */
export function betaStageOfFlag(flag: FeatureFlag | undefined): string | null {
  if (!flag) {
    return null;
  }
  const known = betaStageOf(flag.metadata);
  if (known) {
    return known;
  }
  const own = flag.metadata.stage;

  return typeof own === 'string' && own !== '' ? own : null;
}

/**
 * The rows of the card: the live links first, then the ended ones, each with the flag it names as
 * the organization has it. `flags` is undefined when the session may not read them or they are not
 * read yet, so that no row has a beta stage.
 */
export function flagLinkRows(
  links: readonly FeatureFlagLink[],
  flags: readonly FeatureFlag[] | undefined,
): FlagLinkRow[] {
  return liveLinksFirst(links).map((link) => {
    const flag = flagOfLink(link, flags);

    return {
      betaStage: betaStageOfFlag(flag),
      flag,
      link,
      live: isLiveLink(link),
      pageSlug: link.flag.id === null ? null : (flag?.slug ?? link.flag.slug),
    };
  });
}

/** A flag a link can be made to: one with a slug, which the API names it by. */
export type LinkableFlag = FeatureFlag & { slug: string };

/**
 * The flags of the organization this Feature is not linked to yet. A flag another Feature serves
 * is offered all the same: the API says so, naming that Feature, when it is chosen.
 */
export function linkableFlags(
  flags: readonly FeatureFlag[],
  links: readonly FeatureFlagLink[],
): LinkableFlag[] {
  const linked = new Set(
    links.filter(isLiveLink).map((link) => link.flag.id ?? link.flag.slug),
  );

  return flags.filter(
    (flag): flag is LinkableFlag =>
      flag.slug !== undefined && !linked.has(flag.id) && !linked.has(flag.slug),
  );
}

/** What a picker shows of a flag: its name and, when the name is not it, its slug. */
export const flagChoiceLabel = (flag: LinkableFlag): string =>
  flag.name === flag.slug ? flag.slug : `${flag.name} (${flag.slug})`;

/**
 * What the card offers for linking a flag. `available`: the button. `needsScope`: the session may
 * write the Feature but may not read flags, so it has none to choose among; the card says so.
 * `failed`: the flags could not be read. `none`: nothing is offered, because the session may not
 * write, the reads are on their way, or every flag is linked already.
 */
export type FlagLinkOffer = 'available' | 'failed' | 'needsScope' | 'none';

export function flagLinkOffer({
  flagsState,
  linkableCount,
  linksReady,
  mayWrite,
}: {
  flagsState: 'failed' | 'loading' | 'needsScope' | 'ready';
  linkableCount: number;
  /** The links of the Feature are read: which flags are linked is known. */
  linksReady: boolean;
  mayWrite: boolean;
}): FlagLinkOffer {
  if (!mayWrite) {
    return 'none';
  }
  if (flagsState === 'needsScope' || flagsState === 'failed') {
    return flagsState;
  }

  return flagsState === 'ready' && linksReady && linkableCount > 0
    ? 'available'
    : 'none';
}
