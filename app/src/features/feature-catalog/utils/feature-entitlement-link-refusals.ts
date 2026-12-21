import type { AnyFormApi } from '@tanstack/react-form';
import { handleBillingProblem, setProblemFieldError } from '@/domains/billing';
import { ENTITLEMENT_IS_COMBINED } from '@/domains/feature-catalog';

/** The entitlement was deleted since the list of entitlements was read. */
export const ENTITLEMENT_NOT_FOUND =
  'LinkFeatureToEntitlement.EntitlementNotFound';

/**
 * Shows a refusal of a link where it is about, and says whether it did. An entitlement that is
 * gone is shown on the entitlement field in the console's words; a combined one, which the picker
 * does not offer but a list read before it was made combined may still hold, in the API's words.
 * A field takes the refusal back when what was chosen on it changes. What is left, a Feature that
 * is gone, an AI credit entitlement while AI is off, a session the API refuses or a failure of
 * the API, is for the caller to show.
 */
export function placeEntitlementLinkRefusal(
  form: AnyFormApi,
  error: unknown,
): boolean {
  const problem = handleBillingProblem(error);

  if (problem.code === ENTITLEMENT_NOT_FOUND) {
    setProblemFieldError(
      form,
      'entitlementSlug',
      'Pages.Features.Detail.Links.Entitlements.Dialog.Errors.entitlementGone',
    );

    return true;
  }
  if (problem.code === ENTITLEMENT_IS_COMBINED && problem.detail) {
    setProblemFieldError(form, 'entitlementSlug', problem.detail);

    return true;
  }

  return false;
}
