import type { AnyFormApi } from '@tanstack/react-form';
import { getProblemCode, type RefusalFields } from '@/domains/billing';
import { lookupProblemCode } from '@/lib/errors';

/**
 * Whether a refusal is about a field that no longer holds what was sent. The fields of a link stay
 * open while the answer, and the name it may need, are on their way; a refusal placed then would
 * be read under the new choice, which it is not about, and would keep that choice from being sent.
 * It is dropped, as a refusal on a field is once the field changes.
 */
export function isOutdatedLinkRefusal(
  form: AnyFormApi,
  error: unknown,
  { byCode = {} }: RefusalFields,
  sent: Readonly<Record<string, string>>,
): boolean {
  const field = lookupProblemCode(byCode, getProblemCode(error));

  return field !== undefined && form.getFieldValue(field) !== sent[field];
}
