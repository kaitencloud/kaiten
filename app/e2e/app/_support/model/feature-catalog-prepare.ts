import type { FeatureWritable } from '@/api-client';
import { BillingProblem } from './billing-problem';

/**
 * What the use cases refuse once the schema has read the request, which the
 * schema cannot say: a free text that cannot be stored
 * (api/internal/modules/features/catalogue/prepare.go) and a note that is
 * blank (changefeaturestage/handler.go). They answer 422 with the code of
 * their operation and a detail, and no `errors`.
 */

/**
 * Go's `strings.TrimSpace` takes `unicode.IsSpace` for space, which counts
 * U+0085 and not U+FEFF, as `String.prototype.trim` does the other way round.
 */
const SPACES =
  /^[\t-\r \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]*$/;

const isBlank = (text: string) => SPACES.test(text);

/**
 * Whether a free text can be stored as it is. Postgres refuses a NUL
 * character, which the schema lets through. A text that is not valid UTF-8
 * cannot be written as a string here: the API's JSON decoder reads a lone
 * surrogate as U+FFFD, which is valid.
 */
const isStorable = (text: string) => !text.includes('\u0000');

/** The name and the description of a Feature that a create or an update writes. */
export function prepareFeature(
  feature: FeatureWritable,
  operation: 'CreateFeature' | 'UpdateFeature',
) {
  const invalid = (member: string) =>
    new BillingProblem(
      422,
      `${operation}.InvalidFeature`,
      `a Feature's ${member} is valid UTF-8, without a NUL character`,
    );
  if (!isStorable(feature.name)) {
    throw invalid('name');
  }
  if (feature.description !== undefined && !isStorable(feature.description)) {
    throw invalid('description');
  }
}

/** The note of a change of stage, which is 1 to 500 characters, as the schema says, and neither blank nor unstorable. */
export function prepareNote(note: string | undefined) {
  if (note !== undefined && (isBlank(note) || !isStorable(note))) {
    throw new BillingProblem(
      422,
      'ChangeFeatureStage.InvalidNote',
      'a note is 1 to 500 characters of valid UTF-8, not blank, without a NUL character',
    );
  }
}
