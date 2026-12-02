import type { FeatureWritable } from '@/api-client';
import { getFeature, updateFeature } from '@/api-client';
import { FRESH_READ_OPTIONS, writeOnFresh } from '@/lib/api/fresh-write';
import { featureToUpdateBody } from '../schemas';

export type SaveFeatureVariables = {
  featureSlug: string;
  /** What the form sends, built from the values it holds now. */
  edited: FeatureWritable;
  /** What the form opened with, built by the function that built `edited`. */
  opened: FeatureWritable;
};

/**
 * Updates a Feature without overwriting what changed since the form opened. The update
 * replaces the Feature as a whole (a target, tags or a description left out are removed)
 * and has no version check, so the Feature is read again and the form's changes are applied
 * on top of it (`writeOnFresh`): a tag another tab added stays when only the name was
 * changed here. The body has no stage, and the slug is the stored one. A Feature deleted
 * meanwhile is refused by the read, and nothing is written, so that the update cannot
 * bring it back.
 */
export function saveFeatureOnFresh({
  edited,
  featureSlug,
  opened,
}: SaveFeatureVariables) {
  return writeOnFresh({
    edited,
    opened,
    read: async () => {
      const { data } = await getFeature({
        ...FRESH_READ_OPTIONS,
        path: { featureSlug },
        throwOnError: true,
      });

      return data;
    },
    restate: featureToUpdateBody,
    write: async (body) => {
      const { data } = await updateFeature({
        body,
        path: { featureSlug },
        throwOnError: true,
      });

      return data;
    },
  });
}
