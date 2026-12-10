import type { FeatureFlagWritable } from '@/api-client';
import { getFeatureFlag, updateFeatureFlag } from '@/api-client';
import {
  FRESH_READ_OPTIONS,
  mergeChangedFields,
  writeOnFresh,
} from '@/lib/api/fresh-write';
import type { FeatureFlagFormValues } from '../types';
import { getFeatureFlagFormInitialValues } from '../utils/feature-flag-form-values';

export type SaveFeatureFlagVariables = {
  /** What the form sends, built from the flag it opened with. */
  edited: FeatureFlagFormValues;
  featureFlagSlug: string;
  /** What the form opened with, built by the function that built `edited`. */
  opened: FeatureFlagFormValues;
};

/**
 * Updates a flag without overwriting what changed since the form opened. The
 * update replaces the flag as a whole, rules and variants included, so a switch
 * flipped from the list would take back the targeting another tab saved: the
 * flag is read again and the form's changes are applied on top of it
 * (`writeOnFresh`). A flag deleted meanwhile is refused by the read, and nothing
 * is written. The update answers with no body: this resolves to the body that
 * was sent, which is what the caches are given.
 *
 * The metadata is a map whose keys are written one at a time, from different
 * places (the beta stage and its copy on the detail page, the codegen fallback
 * in the configure form), beside keys of the organization's own: it is merged
 * key by key, so that a key changed here does not take back another one changed
 * elsewhere.
 */
export function saveFeatureFlagOnFresh({
  edited,
  featureFlagSlug,
  opened,
}: SaveFeatureFlagVariables) {
  // The metadata the API holds now, kept by the read for the merge of its keys.
  let freshMetadata: FeatureFlagFormValues['metadata'] = {};

  return writeOnFresh({
    edited,
    opened,
    read: async () => {
      const { data } = await getFeatureFlag({
        ...FRESH_READ_OPTIONS,
        path: { featureFlagSlug },
        throwOnError: true,
      });
      freshMetadata = data.metadata ?? {};

      return data;
    },
    restate: getFeatureFlagFormInitialValues,
    write: async (body) => {
      // The form holds the variants as the API takes them.
      const sent = {
        ...body,
        metadata: mergeChangedFields({
          edited: edited.metadata ?? {},
          fresh: freshMetadata,
          opened: opened.metadata ?? {},
        }),
      } as FeatureFlagWritable;
      await updateFeatureFlag({
        body: sent,
        path: { featureFlagSlug },
        throwOnError: true,
      });

      return sent;
    },
  });
}
