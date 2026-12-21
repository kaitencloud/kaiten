import { z } from 'zod';

// The text of the refusal of the form, written out in full: no check reads a key built at run
// time.
const KEYS = {
  entitlementRequired:
    'Pages.Features.Detail.Links.Entitlements.Dialog.Errors.entitlementRequired',
} as const;

/** What the dialog that links an entitlement holds: the slug of the entitlement chosen, empty until one is. */
export type FeatureEntitlementLinkValues = {
  entitlementSlug: string;
};

/**
 * What a link is checked against before it is sent: an entitlement is chosen. The API checks the
 * rest, a combined entitlement and an AI credit one while AI is off among them.
 */
export const featureEntitlementLinkSchema = z.object({
  entitlementSlug: z.string().min(1, KEYS.entitlementRequired),
});

/** The values the dialog opens with: no entitlement. */
export const initialFeatureEntitlementLinkValues =
  (): FeatureEntitlementLinkValues => ({
    entitlementSlug: '',
  });
