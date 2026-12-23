import type { RefusalFields } from '@/domains/billing';

/** The Release was deleted since the list of Releases was read. */
export const RELEASE_NOT_FOUND = 'LinkFeatureToRelease.ReleaseNotFound';

/**
 * The field of the dialog that links a Release each refusal is about: one that is gone. The field
 * takes the refusal back when what was chosen on it changes. What is left, a Feature that is gone,
 * a session the API refuses or a failure of the API, is shown above the buttons.
 */
export const RELEASE_LINK_REFUSAL_FIELDS = {
  byCode: {
    [RELEASE_NOT_FOUND]: 'releaseSlug',
  },
} as const satisfies RefusalFields;
