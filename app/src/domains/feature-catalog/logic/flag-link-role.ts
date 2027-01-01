import type { FeatureFlagLink } from '@/api-client';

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

// Written out in full: no check reads a key built from a role at run time.
export const ROLE_LABEL_KEYS = {
  AB_TEST: 'Features.FeatureCatalog.roles.AB_TEST',
  GATING: 'Features.FeatureCatalog.roles.GATING',
  KILL_SWITCH: 'Features.FeatureCatalog.roles.KILL_SWITCH',
  none: 'Features.FeatureCatalog.roles.none',
  ROLLOUT: 'Features.FeatureCatalog.roles.ROLLOUT',
} as const satisfies Record<RoleOption, string>;
