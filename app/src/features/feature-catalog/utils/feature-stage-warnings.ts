import type { FeatureWarning } from '@/api-client';

// What a change of stage can notice without refusing it, by the code the API gives it. The
// set is open: the API may notice more than the console has a text for, and a code that is
// not here is told by the sentence the API sent with it. Written out in full, since no check
// reads a key built from a code at run time.
const FEATURE_WARNING_KEYS = {
  GA_WITHOUT_CARRIER: 'Pages.Features.Stage.Warnings.GA_WITHOUT_CARRIER',
  ARCHIVED_WITH_GRANTED_INSTANCES:
    'Pages.Features.Stage.Warnings.ARCHIVED_WITH_GRANTED_INSTANCES.counted',
  ARCHIVED_WITH_CARRYING_ZONES:
    'Pages.Features.Stage.Warnings.ARCHIVED_WITH_CARRYING_ZONES.counted',
} as const satisfies Record<string, string>;

// The sentence of a code that carries a number, for a warning that arrives without one.
const UNCOUNTED_KEYS = {
  ARCHIVED_WITH_GRANTED_INSTANCES:
    'Pages.Features.Stage.Warnings.ARCHIVED_WITH_GRANTED_INSTANCES.uncounted',
  ARCHIVED_WITH_CARRYING_ZONES:
    'Pages.Features.Stage.Warnings.ARCHIVED_WITH_CARRYING_ZONES.uncounted',
} as const satisfies Partial<Record<KnownFeatureWarningCode, string>>;

// The sentence of a code that can name what it counts, for a warning that comes with the names.
const NAMED_KEYS = {
  ARCHIVED_WITH_CARRYING_ZONES:
    'Pages.Features.Stage.Warnings.ARCHIVED_WITH_CARRYING_ZONES.named',
} as const satisfies Partial<Record<KnownFeatureWarningCode, string>>;

type KnownFeatureWarningCode = keyof typeof FEATURE_WARNING_KEYS;

const isCount = (value: number | undefined): value is number =>
  Number.isInteger(value) && (value ?? 0) > 0;

const hasUncountedSentence = (
  code: KnownFeatureWarningCode,
): code is keyof typeof UNCOUNTED_KEYS => Object.hasOwn(UNCOUNTED_KEYS, code);

const hasNamedSentence = (
  code: KnownFeatureWarningCode,
): code is keyof typeof NAMED_KEYS => Object.hasOwn(NAMED_KEYS, code);

const isKnownCode = (code: string): code is KnownFeatureWarningCode =>
  Object.hasOwn(FEATURE_WARNING_KEYS, code);

/**
 * The key of the console's text for a warning code, or nothing when the console has none. A
 * code that carries a number, of Instances or of deployment zones, has the text that says it,
 * with its plural forms, and one without it when the warning came with no usable number. A code
 * that can name what it counts has a text that does, for a warning that comes with the names.
 */
export const featureWarningKey = (
  code: string,
  count?: number,
  named = false,
): string | undefined => {
  if (!isKnownCode(code)) {
    return undefined;
  }
  if (hasUncountedSentence(code) && !isCount(count)) {
    return UNCOUNTED_KEYS[code];
  }
  if (named && hasNamedSentence(code)) {
    return NAMED_KEYS[code];
  }

  return FEATURE_WARNING_KEYS[code];
};

// What each deployment zone of a warning is called. Only the slug of a zone is unique: one that
// shares its name with another of the list is told with its slug too.
const zoneNamesToldApart = (zones: NonNullable<FeatureWarning['zones']>) => {
  const names = zones.map(({ name }) => name);

  return zones.map(({ name, slug }) =>
    names.indexOf(name) === names.lastIndexOf(name)
      ? name
      : `${name} (${slug})`,
  );
};

/**
 * What the console says of a warning: the key of its text and what the text takes, or nothing
 * when it has no text for the code. The deployment zones come only to a session that may read
 * them: their names are then listed as the language lists things, as the API wrote them, with
 * the slug after a name that more than one of them has.
 */
export const featureWarningText = (
  { code, instanceCount, zoneCount, zones = [] }: FeatureWarning,
  language: string,
) => {
  const count =
    code === 'ARCHIVED_WITH_CARRYING_ZONES' ? zoneCount : instanceCount;
  const key = featureWarningKey(code, count, zones.length > 0);
  if (!key) {
    return undefined;
  }
  const names = new Intl.ListFormat(language, {
    style: 'long',
    type: 'conjunction',
  }).format(zoneNamesToldApart(zones));

  return { key, values: { count, zones: names } };
};
