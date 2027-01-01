// What a change of stage can notice without refusing it, by the code the API gives it. The
// set is open: the API may notice more than the console has a text for, and a code that is
// not here is told by the sentence the API sent with it. Written out in full, since no check
// reads a key built from a code at run time.
const FEATURE_WARNING_KEYS = {
  GA_WITHOUT_CARRIER: 'Pages.Features.Stage.Warnings.GA_WITHOUT_CARRIER',
  ARCHIVED_WITH_GRANTED_INSTANCES:
    'Pages.Features.Stage.Warnings.ARCHIVED_WITH_GRANTED_INSTANCES.counted',
} as const satisfies Record<string, string>;

// The sentence of a code that carries a number, for a warning that arrives without one.
const UNCOUNTED_KEYS = {
  ARCHIVED_WITH_GRANTED_INSTANCES:
    'Pages.Features.Stage.Warnings.ARCHIVED_WITH_GRANTED_INSTANCES.uncounted',
} as const satisfies Partial<Record<KnownFeatureWarningCode, string>>;

type KnownFeatureWarningCode = keyof typeof FEATURE_WARNING_KEYS;

const isCount = (value: number | undefined): value is number =>
  Number.isInteger(value) && (value ?? 0) > 0;

const hasUncountedSentence = (
  code: KnownFeatureWarningCode,
): code is keyof typeof UNCOUNTED_KEYS => Object.hasOwn(UNCOUNTED_KEYS, code);

const isKnownCode = (code: string): code is KnownFeatureWarningCode =>
  Object.hasOwn(FEATURE_WARNING_KEYS, code);

/**
 * The key of the console's text for a warning code, or nothing when the console has none. A
 * code that carries a number of Instances has the text that says it, with its plural forms,
 * and one without it when the warning came with no usable number.
 */
export const featureWarningKey = (
  code: string,
  instanceCount?: number,
): string | undefined => {
  if (!isKnownCode(code)) {
    return undefined;
  }
  if (hasUncountedSentence(code) && !isCount(instanceCount)) {
    return UNCOUNTED_KEYS[code];
  }

  return FEATURE_WARNING_KEYS[code];
};
