import type { AnyFormApi } from '@tanstack/react-form';
import {
  applyProblemFieldErrors,
  handleBillingProblem,
  setProblemFieldError,
} from '@/domains/billing';

/** Someone else moved the Feature to the stage meanwhile. */
export const ALREADY_IN_STAGE = 'ChangeFeatureStage.AlreadyInStage';

/** The Feature was deleted since the dialog was opened. */
export const FEATURE_NOT_FOUND = 'ChangeFeatureStage.NotFound';

/** The Release named was deleted since the list of them was read. */
export const RELEASE_NOT_FOUND = 'ChangeFeatureStage.ReleaseNotFound';

const INVALID_NOTE = 'ChangeFeatureStage.InvalidNote';

// Where a 422 that locates its errors is shown, by the location it gives, which a field of
// the form is named without.
const FIELDS_BY_LOCATION = {
  note: 'note',
  releaseSlug: 'releaseSlug',
  stage: 'stage',
} as const;

/**
 * Shows a refusal of a change of stage where it is about, and says whether it did. A Release
 * that is gone is shown on the Release field, in the console's words. The errors a 422
 * locates are shown on their fields, in the API's: they say what is wrong with the value,
 * where the `detail` of the problem only says that something is. A note the API refuses
 * without locating it, a character it cannot hold, is shown on the note with the `detail`,
 * which says why. A field takes the refusal back when what was typed on it changes. What is
 * left, a Feature moved or deleted meanwhile or a failure of the API, is for the caller.
 */
export function placeStageRefusal(form: AnyFormApi, error: unknown): boolean {
  const problem = handleBillingProblem(error);

  if (problem.code === RELEASE_NOT_FOUND) {
    setProblemFieldError(
      form,
      'releaseSlug',
      'Pages.Features.Stage.Form.Errors.releaseNotFound',
    );

    return true;
  }
  if (applyProblemFieldErrors(form, problem, FIELDS_BY_LOCATION)) {
    return true;
  }
  if (problem.code === INVALID_NOTE && problem.detail) {
    setProblemFieldError(form, 'note', problem.detail);

    return true;
  }

  return false;
}
