import { getProblemCode } from '@/domains/billing';

/**
 * What a refusal of a write to a link says has changed since the screen read what it shows: a
 * Feature that is gone, a flag or an entitlement that is gone, a flag another Feature has, a pair
 * that is not linked. The lists the screen holds are then read again, so that what it offers is
 * what is there.
 */
const FEATURE_GONE = [
  'LinkFeatureToFlag.NotFound',
  'UnlinkFeatureFromFlag.NotFound',
  'LinkFeatureToEntitlement.NotFound',
  'UnlinkFeatureFromEntitlement.NotFound',
] as const;

const OBJECT_CHANGED = [
  'LinkFeatureToFlag.FlagNotFound',
  'LinkFeatureToFlag.FlagLinkedElsewhere',
  'UnlinkFeatureFromFlag.FlagNotFound',
  'UnlinkFeatureFromFlag.NotLinked',
  'LinkFeatureToEntitlement.EntitlementNotFound',
  'UnlinkFeatureFromEntitlement.EntitlementNotFound',
  'UnlinkFeatureFromEntitlement.NotLinked',
] as const;

/** Another Feature has the flag: the refusal a person reads in the dialog, naming that Feature. */
export const FLAG_LINKED_ELSEWHERE = 'LinkFeatureToFlag.FlagLinkedElsewhere';

/** The entitlement is combined, so it is never granted and a Feature is never linked to it. */
export const ENTITLEMENT_IS_COMBINED =
  'LinkFeatureToEntitlement.EntitlementIsCombined';

/** What a refusal of a link says has changed: the Feature, or what it was to be linked to. */
export function linkRefusalOf(error: unknown): 'feature' | 'object' | null {
  const code = getProblemCode(error);
  if (FEATURE_GONE.some((known) => known === code)) {
    return 'feature';
  }

  return OBJECT_CHANGED.some((known) => known === code) ? 'object' : null;
}
