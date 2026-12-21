import type { RoleOption } from '../../utils/feature-flag-links';

// Written out in full: no check reads a key built from a role at run time.
export const ROLE_LABEL_KEYS = {
  AB_TEST: 'Pages.Features.Detail.Links.Flags.Roles.AB_TEST',
  GATING: 'Pages.Features.Detail.Links.Flags.Roles.GATING',
  KILL_SWITCH: 'Pages.Features.Detail.Links.Flags.Roles.KILL_SWITCH',
  none: 'Pages.Features.Detail.Links.Flags.Roles.none',
  ROLLOUT: 'Pages.Features.Detail.Links.Flags.Roles.ROLLOUT',
} as const satisfies Record<RoleOption, string>;
