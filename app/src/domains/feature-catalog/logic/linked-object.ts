import type { FeaturesLinkedQuery } from '@/lib/api/all-pages-query-options';

/** The object the Features are linked to: its kind, to switch on, and its slug. */
export type LinkedObject = {
  kind: 'entitlement' | 'flag' | 'release';
  slug: string;
};

/**
 * Which object a filter of the list of Features names. What differs from one kind to another is
 * told by a switch on the kind, so that one of them is never taken for another: a member added to
 * the filter fails the type check here, then at each switch.
 */
export function linkedObjectOf(query: FeaturesLinkedQuery): LinkedObject {
  if ('flag' in query) {
    return { kind: 'flag', slug: query.flag };
  }
  if ('entitlement' in query) {
    return { kind: 'entitlement', slug: query.entitlement };
  }

  return { kind: 'release', slug: query.release };
}
