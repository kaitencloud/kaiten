import type { AnyFormApi } from '@tanstack/react-form';
import { handleBillingProblem, setProblemFieldError } from '@/domains/billing';
import { FLAG_LINKED_ELSEWHERE } from '@/domains/feature-catalog';

/** The flag was deleted since the list of flags was read. */
export const FLAG_NOT_FOUND = 'LinkFeatureToFlag.FlagNotFound';

const INVALID_ROLE = 'LinkFeatureToFlag.InvalidRole';

/**
 * Shows a refusal of a link where it is about, and says whether it did. A flag that another
 * Feature serves is shown on the flag field in the API's words, which name that Feature; a flag
 * that is gone, in the console's. A role the API does not know is shown on the role. A field takes
 * the refusal back when what was chosen on it changes. What is left, a Feature that is gone, a
 * session the API refuses or a failure of the API, is for the caller to show.
 */
export function placeFlagLinkRefusal(
  form: AnyFormApi,
  error: unknown,
): boolean {
  const problem = handleBillingProblem(error);

  if (problem.code === FLAG_LINKED_ELSEWHERE && problem.detail) {
    setProblemFieldError(form, 'flagSlug', problem.detail);

    return true;
  }
  if (problem.code === FLAG_NOT_FOUND) {
    setProblemFieldError(
      form,
      'flagSlug',
      'Pages.Features.Detail.Links.Flags.Dialog.Errors.flagGone',
    );

    return true;
  }
  if (problem.code === INVALID_ROLE && problem.detail) {
    setProblemFieldError(form, 'role', problem.detail);

    return true;
  }

  return false;
}
