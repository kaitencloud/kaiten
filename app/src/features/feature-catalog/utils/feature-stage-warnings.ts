// What a change of stage can notice without refusing it, by the code the API gives it. The
// set is open: the API may notice more than the console has a text for, and a code that is
// not here is told by the sentence the API sent with it. Written out in full, since no check
// reads a key built from a code at run time.
const FEATURE_WARNING_KEYS = {
  GA_WITHOUT_CARRIER: 'Pages.Features.Stage.Warnings.GA_WITHOUT_CARRIER',
} as const satisfies Record<string, string>;

type KnownFeatureWarningCode = keyof typeof FEATURE_WARNING_KEYS;

const isKnownCode = (code: string): code is KnownFeatureWarningCode =>
  Object.hasOwn(FEATURE_WARNING_KEYS, code);

/** The key of the console's text for a warning code, or nothing when the console has none. */
export const featureWarningKey = (code: string): string | undefined =>
  isKnownCode(code) ? FEATURE_WARNING_KEYS[code] : undefined;
