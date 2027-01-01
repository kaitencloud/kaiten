import type { RefusalFields } from '@/domains/billing';
import { ENTITLEMENT_IS_COMBINED } from '@/domains/feature-catalog';

/** The entitlement was deleted since the list of entitlements was read. */
export const ENTITLEMENT_NOT_FOUND =
  'LinkFeatureToEntitlement.EntitlementNotFound';

/**
 * The field of the dialog that links an entitlement each refusal is about: one that is gone, or
 * combined, which the picker does not offer but a list read before it was made combined may still
 * hold. A field takes the refusal back when what was chosen on it changes. What is left, a Feature
 * that is gone, an AI credit entitlement while AI is off, a session the API refuses or a failure
 * of the API, is shown above the buttons.
 */
export const ENTITLEMENT_LINK_REFUSAL_FIELDS = {
  byCode: {
    [ENTITLEMENT_NOT_FOUND]: 'entitlementSlug',
    [ENTITLEMENT_IS_COMBINED]: 'entitlementSlug',
  },
} as const satisfies RefusalFields;
