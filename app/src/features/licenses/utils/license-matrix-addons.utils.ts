import type {
  MatrixAddonGrant,
  MatrixAddonGrantsAnswer,
} from '../queries/license-matrix-query-options';

/** The published add-ons that grant an entitlement on a family, by family key then slug. */
export type MatrixAddonIndex = ReadonlyMap<
  string,
  ReadonlyMap<string, MatrixAddonGrant[]>
>;

/** One family's read of its add-on grants, as a query holds it. */
export type MatrixAddonRead = {
  data?: MatrixAddonGrantsAnswer;
  isError: boolean;
};

export type MatrixAddons = {
  /**
   * What add-ons grant, by family: absent where they cannot be read at all
   * (billing off, or a session without the scope), and without the families
   * whose read failed, whose cells then say nothing of add-ons.
   */
  index: MatrixAddonIndex | undefined;
  /** The families whose read failed, in the order of `families`. */
  failed: string[];
};

/**
 * Indexes the add-on grants of the families shown, one read per family, in
 * the order of `families`. A read that failed is not "no add-on grants
 * this": its family has no entry and is listed in `failed`, for the matrix
 * to say so. A read still running has an empty entry until it answers.
 */
export function indexMatrixAddons(
  families: readonly string[],
  reads: readonly MatrixAddonRead[],
): MatrixAddons {
  const failed = families.filter((_, position) => reads[position]?.isError);
  if (reads.some((read) => read.data && !read.data.readable)) {
    return { failed, index: undefined };
  }
  const index = new Map<string, Map<string, MatrixAddonGrant[]>>();
  families.forEach((family, position) => {
    const read = reads[position];
    if (!read || read.isError) return;
    const bySlug = new Map<string, MatrixAddonGrant[]>();
    const grants = read.data?.readable ? read.data.grants : [];
    for (const grant of grants) {
      if (grant.lifecycleState !== 'PUBLISHED') continue;
      bySlug.set(grant.entitlementSlug, [
        ...(bySlug.get(grant.entitlementSlug) ?? []),
        grant,
      ]);
    }
    index.set(family, bySlug);
  });
  return { failed, index };
}
