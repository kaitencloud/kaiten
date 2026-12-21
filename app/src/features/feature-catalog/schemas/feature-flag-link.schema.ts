import { z } from 'zod';
import { NO_ROLE } from '../utils/feature-flag-links';

// The texts of the refusals of the form, written out in full: no check reads a key built at run
// time.
const KEYS = {
  flagRequired: 'Pages.Features.Detail.Links.Flags.Dialog.Errors.flagRequired',
} as const;

/**
 * What the dialog that links a flag holds: the slug of the flag chosen (empty until one is) and
 * the role, which is `none` until one is chosen.
 */
export type FeatureFlagLinkValues = {
  flagSlug: string;
  role: string;
};

/**
 * What a link is checked against before it is sent: a flag is chosen. The role is one of the
 * choices the dialog offers, and the API checks the rest, naming the Feature that has the flag.
 */
export const featureFlagLinkSchema = z.object({
  flagSlug: z.string().min(1, KEYS.flagRequired),
  role: z.string(),
});

/** The values the dialog opens with: no flag, and no role. */
export const initialFeatureFlagLinkValues = (): FeatureFlagLinkValues => ({
  flagSlug: '',
  role: NO_ROLE,
});
