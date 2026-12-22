import { z } from 'zod';
import { NO_ROLE } from '@/domains/feature-catalog';

// The texts of the refusals of the form, written out in full: no check reads a key built at run
// time.
const KEYS = {
  featureRequired:
    'Features.FeatureCatalog.linkToFeature.Errors.featureRequired',
} as const;

/**
 * What the dialog that links a flag to a Feature holds: the slug of the Feature chosen (empty
 * until one is) and the role, which is `none` until one is chosen.
 */
export type LinkToFeatureValues = {
  featureSlug: string;
  role: string;
};

/**
 * What a link is checked against before it is sent: a Feature is chosen. The role is one of the
 * choices the dialog offers, and the API checks the rest.
 */
export const linkToFeatureSchema = z.object({
  featureSlug: z.string().min(1, KEYS.featureRequired),
  role: z.string(),
});

/** The values the dialog opens with: no Feature, and no role. */
export const initialLinkToFeatureValues = (): LinkToFeatureValues => ({
  featureSlug: '',
  role: NO_ROLE,
});
