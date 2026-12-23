import { getProblem, getProblemCode } from '@/domains/billing';
import {
  lookupProblemCode,
  type ProblemCode,
  type ProblemCodeTable,
} from '@/lib/errors';

/**
 * What a refusal of a write to a link says has changed since the screen read what it shows: a
 * Feature that is gone, a flag, an entitlement or a Release that is gone, a flag another Feature
 * has, a pair that is not linked. The lists the screen holds are then read again, so that what it offers is
 * what is there.
 */
const FEATURE_GONE = [
  'LinkFeatureToFlag.NotFound',
  'UnlinkFeatureFromFlag.NotFound',
  'LinkFeatureToEntitlement.NotFound',
  'UnlinkFeatureFromEntitlement.NotFound',
  'LinkFeatureToRelease.NotFound',
  'UnlinkFeatureFromRelease.NotFound',
] as const satisfies readonly ProblemCode[];

const OBJECT_CHANGED = [
  'LinkFeatureToFlag.FlagNotFound',
  'LinkFeatureToFlag.FlagLinkedElsewhere',
  'UnlinkFeatureFromFlag.FlagNotFound',
  'UnlinkFeatureFromFlag.NotLinked',
  'LinkFeatureToEntitlement.EntitlementNotFound',
  'UnlinkFeatureFromEntitlement.EntitlementNotFound',
  'UnlinkFeatureFromEntitlement.NotLinked',
  'LinkFeatureToRelease.ReleaseNotFound',
  'UnlinkFeatureFromRelease.ReleaseNotFound',
  'UnlinkFeatureFromRelease.NotLinked',
] as const satisfies readonly ProblemCode[];

/** Another Feature has the flag: the refusal a person reads where they chose it, naming that Feature. */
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

/*
 * The console's words for each refusal of a link: the API's sentences name a Feature, a flag, an
 * entitlement and a Release by their slugs, in quotes and in English. FLAG_LINKED_ELSEWHERE is not
 * here: its words name the Feature that has the flag, which has to be read first
 * (`useLinkRefusalSentence`). A code that is not listed, such as a failure of the API or a missing
 * scope, is shown as any other error is.
 */
const FEATURE_GONE_KEY = 'Features.FeatureCatalog.linkRefusals.featureGone';
const FLAG_GONE_KEY = 'Features.FeatureCatalog.linkRefusals.flagGone';
const ENTITLEMENT_GONE_KEY =
  'Features.FeatureCatalog.linkRefusals.entitlementGone';
const RELEASE_GONE_KEY = 'Features.FeatureCatalog.linkRefusals.releaseGone';

const REFUSAL_KEYS: ProblemCodeTable<string> = {
  'AIUsage.Disabled': 'AI.Errors.unavailable',
  'LinkFeatureToEntitlement.EntitlementIsCombined':
    'Features.FeatureCatalog.linkRefusals.entitlementCombined',
  'LinkFeatureToEntitlement.EntitlementNotFound': ENTITLEMENT_GONE_KEY,
  'LinkFeatureToEntitlement.NotFound': FEATURE_GONE_KEY,
  'LinkFeatureToFlag.FlagNotFound': FLAG_GONE_KEY,
  'LinkFeatureToFlag.InvalidRole':
    'Features.FeatureCatalog.linkRefusals.invalidRole',
  'LinkFeatureToFlag.NotFound': FEATURE_GONE_KEY,
  'LinkFeatureToRelease.NotFound': FEATURE_GONE_KEY,
  'LinkFeatureToRelease.ReleaseNotFound': RELEASE_GONE_KEY,
  'UnlinkFeatureFromEntitlement.EntitlementNotFound': ENTITLEMENT_GONE_KEY,
  'UnlinkFeatureFromEntitlement.NotFound': FEATURE_GONE_KEY,
  'UnlinkFeatureFromEntitlement.NotLinked':
    'Features.FeatureCatalog.linkRefusals.entitlementNotLinked',
  'UnlinkFeatureFromFlag.FlagNotFound': FLAG_GONE_KEY,
  'UnlinkFeatureFromFlag.NotFound': FEATURE_GONE_KEY,
  'UnlinkFeatureFromFlag.NotLinked':
    'Features.FeatureCatalog.linkRefusals.flagNotLinked',
  'UnlinkFeatureFromRelease.NotFound': FEATURE_GONE_KEY,
  'UnlinkFeatureFromRelease.NotLinked':
    'Features.FeatureCatalog.linkRefusals.releaseNotLinked',
  'UnlinkFeatureFromRelease.ReleaseNotFound': RELEASE_GONE_KEY,
};

/*
 * The same words for a screen that is not the page of the Feature, the page of a flag, of an
 * entitlement or of a Release, where "this feature" would name nothing: the sentences that speak of
 * the Feature name it. The object that is gone is the one the page is about, so its sentence is
 * the one above.
 */
const NAMED_FEATURE_GONE_KEY =
  'Features.FeatureCatalog.linkRefusals.featureGoneNamed';

const NAMED_REFUSAL_KEYS: ProblemCodeTable<string> = {
  'LinkFeatureToEntitlement.NotFound': NAMED_FEATURE_GONE_KEY,
  'LinkFeatureToFlag.NotFound': NAMED_FEATURE_GONE_KEY,
  'LinkFeatureToRelease.NotFound': NAMED_FEATURE_GONE_KEY,
  'UnlinkFeatureFromEntitlement.NotFound': NAMED_FEATURE_GONE_KEY,
  'UnlinkFeatureFromEntitlement.NotLinked':
    'Features.FeatureCatalog.linkRefusals.entitlementNotLinkedNamed',
  'UnlinkFeatureFromFlag.NotFound': NAMED_FEATURE_GONE_KEY,
  'UnlinkFeatureFromFlag.NotLinked':
    'Features.FeatureCatalog.linkRefusals.flagNotLinkedNamed',
  'UnlinkFeatureFromRelease.NotFound': NAMED_FEATURE_GONE_KEY,
  'UnlinkFeatureFromRelease.NotLinked':
    'Features.FeatureCatalog.linkRefusals.releaseNotLinkedNamed',
};

/**
 * The text key of the words for a refusal that name the Feature, with `name` as their value, when
 * the refusal speaks of the Feature.
 */
export const namedLinkRefusalKeyOf = (error: unknown): string | undefined =>
  lookupProblemCode(NAMED_REFUSAL_KEYS, getProblemCode(error));

/** The text key of the console's words for a refusal of a link, when it has one. */
export const linkRefusalKeyOf = (error: unknown): string | undefined =>
  lookupProblemCode(REFUSAL_KEYS, getProblemCode(error));

/**
 * A refusal with the console's sentence as what it says, for what shows the `detail` of a problem:
 * an alert, a field of a form. A refusal the console has no sentence for is returned as it came.
 */
export function refusalSaying(
  error: unknown,
  sentence: string | undefined,
): unknown {
  return sentence === undefined
    ? error
    : { ...getProblem(error), detail: sentence };
}
