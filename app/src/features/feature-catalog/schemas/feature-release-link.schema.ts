import { z } from 'zod';

// The text of the refusal of the form, written out in full: no check reads a key built at run
// time.
const KEYS = {
  releaseRequired:
    'Pages.Features.Detail.Links.Releases.Dialog.Errors.releaseRequired',
} as const;

/** What the dialog that links a Release holds: the slug of the Release chosen, empty until one is. */
export type FeatureReleaseLinkValues = {
  releaseSlug: string;
};

/** What a link is checked against before it is sent: a Release is chosen. The API checks the rest. */
export const featureReleaseLinkSchema = z.object({
  releaseSlug: z.string().min(1, KEYS.releaseRequired),
});

/** The values the dialog opens with: no Release. */
export const initialFeatureReleaseLinkValues =
  (): FeatureReleaseLinkValues => ({
    releaseSlug: '',
  });
