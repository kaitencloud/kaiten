import type { RefusalFields } from '@/domains/billing';
import { FLAG_LINKED_ELSEWHERE } from '@/domains/feature-catalog';

/** The flag was deleted since the list of flags was read. */
export const FLAG_NOT_FOUND = 'LinkFeatureToFlag.FlagNotFound';

/**
 * The field of the dialog that links a flag each refusal is about: a flag that another Feature
 * serves or that is gone on the flag, a role the API does not know on the role. A field takes the
 * refusal back when what was chosen on it changes. What is left, a Feature that is gone, a session
 * the API refuses or a failure of the API, is shown above the buttons.
 */
export const FLAG_LINK_REFUSAL_FIELDS = {
  byCode: {
    [FLAG_LINKED_ELSEWHERE]: 'flagSlug',
    [FLAG_NOT_FOUND]: 'flagSlug',
    'LinkFeatureToFlag.InvalidRole': 'role',
  },
} as const satisfies RefusalFields;
