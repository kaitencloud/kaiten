import type { ProblemReasonOf } from '@/lib/errors';

const FORM = 'Pages.Entitlements.Mutation.Form';

/**
 * What the API refuses in the sources of a combined entitlement, by the end of its
 * code: a creation and an update refuse the same things, in the same words. They are
 * about what the person chose, so they are shown on the sources, which they can
 * change: on the creation page and in the dialog that edits the sources.
 */
export const SOURCE_REFUSALS: Partial<
  Record<ProblemReasonOf<'CreateEntitlement' | 'UpdateEntitlement'>, string>
> = {
  CombinedSourceDuplicate: `${FORM}.Errors.sourceDuplicate`,
  CombinedSourceWeightInvalid: `${FORM}.Errors.sourceWeight`,
  CombinedSourcesRequired: `${FORM}.Errors.sourcesMin`,
  CombinedWindowMismatch: `${FORM}.Refusals.sourceWindowMismatch`,
  SourceIsCombined: `${FORM}.Refusals.sourceIsCombined`,
  SourceIsPerResource: `${FORM}.Refusals.sourceIsPerResource`,
  SourceNotFound: `${FORM}.Refusals.sourceNotFound`,
  SourceUnsupportedAggregation: `${FORM}.Refusals.sourceUnsupportedAggregation`,
  SourceUnsupportedType: `${FORM}.Refusals.sourceUnsupportedType`,
  SourceWindowMismatch: `${FORM}.Refusals.sourceWindowMismatch`,
};

/** The refusals of the sources an operation answers, by their full code. */
export const sourceRefusalsOf = (
  operation: 'CreateEntitlement' | 'UpdateEntitlement',
): Record<string, string> =>
  Object.fromEntries(
    Object.entries(SOURCE_REFUSALS).map(([code, messageKey]) => [
      `${operation}.${code}`,
      messageKey,
    ]),
  );
