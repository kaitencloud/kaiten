import type { Entitlement } from '@/api-client';
import {
  type CombinedGrant,
  combineGrants,
  isCombinedEntitlement,
} from '@/domains/entitlement-usage';
import type { EditableLicenseEntitlement } from './license-entitlements.utils';

/** What a license grants of one source of a combined entitlement. */
export type ComputedPart = {
  /** What the license grants of the source; -1 is unlimited. */
  grant: number;
  name: string;
  slug: string;
  /** The weight the source is summed at, an exact decimal string. */
  weight: string;
};

/** What a combined entitlement comes to, and what it is made of. */
export type ComputedSum = {
  limit: CombinedGrant;
  /** The sources granted, with their grant; the others count for nothing. */
  parts: ComputedPart[];
};

/** A combined entitlement, as the grants of a license make it. */
export type ComputedEntitlement = ComputedSum & { entitlement: Entitlement };

/**
 * What a combined entitlement comes to for one license version: the weighted
 * sum of the grants of its sources (`combineGrants`, exact, unlimited as soon
 * as a granted source is), and the parts of it. `grantOf` answers a source's
 * threshold (-1 unlimited), or `undefined` for a source the version does not
 * grant, which counts for nothing. `null` when the version grants none of
 * them: the combined entitlement then does not exist for it.
 */
export function computeCombinedSum(
  entitlement: Pick<Entitlement, 'sources'>,
  grantOf: (sourceSlug: string) => number | undefined,
  nameOf: (sourceSlug: string) => string | undefined,
): ComputedSum | null {
  const sources = entitlement.sources ?? [];
  const limit = combineGrants(sources, grantOf);
  if (!limit) {
    return null;
  }

  return {
    limit,
    parts: sources.flatMap(({ entitlementSlug, weight }) => {
      const grant = grantOf(entitlementSlug);

      return grant === undefined
        ? []
        : [
            {
              grant,
              name: nameOf(entitlementSlug) ?? entitlementSlug,
              slug: entitlementSlug,
              weight: weight ?? '1',
            },
          ];
    }),
  };
}

/**
 * The combined entitlements a license version makes, from what it grants of their
 * sources: a combined entitlement is granted by no license, it is the weighted sum of
 * the sources one grants, and it exists for an instance as soon as one of them is
 * granted to it. A combined entitlement none of whose sources the license grants is not
 * listed. `rows` are the grants of the version, `entitlements` the catalogue.
 *
 * A source is summed when its grant is a number, as the API sums it: a
 * `NUMBER_AI_CREDIT` grant is one too, since `resolveLicenseEntitlements` folds
 * it into `NUMBER` (`toEditableEntitlementType`).
 */
export function buildComputedEntitlements(
  entitlements: readonly Entitlement[],
  rows: readonly EditableLicenseEntitlement[],
): ComputedEntitlement[] {
  const bySlug = new Map(
    entitlements.flatMap((entitlement) =>
      entitlement.slug ? [[entitlement.slug, entitlement] as const] : [],
    ),
  );
  const grantById = new Map(
    rows.flatMap((row) =>
      row.entitlementId &&
      row.entitlementType === 'NUMBER' &&
      row.threshold !== null
        ? [[row.entitlementId, row.threshold] as const]
        : [],
    ),
  );
  const grantOf = (slug: string) => {
    const source = bySlug.get(slug);

    return source ? grantById.get(source.id) : undefined;
  };
  const nameOf = (slug: string) => bySlug.get(slug)?.name;

  return entitlements.flatMap((entitlement) => {
    if (!isCombinedEntitlement(entitlement)) {
      return [];
    }
    const sum = computeCombinedSum(entitlement, grantOf, nameOf);

    return sum ? [{ entitlement, ...sum }] : [];
  });
}
