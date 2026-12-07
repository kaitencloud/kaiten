import type { Entitlement } from '@/api-client';
import { isAiEntitlement } from '@/domains/ai-credits';
import { UNLIMITED_THRESHOLD } from '@/domains/entitlement-usage';
import type { MatrixGrant } from '../queries/license-matrix-query-options';
import type { MatrixCellValue } from './license-matrix-cells.utils';
import { computeCombinedSum } from './license-computed-entitlements.utils';

/**
 * A combined entitlement in the matrix: the total its sources make in one
 * version, as the API computes it for a licence version
 * (`usage.CombineLimits`, which the public catalogue sums the grants with):
 *
 * - Σ weight × the source's threshold, over the sources the version grants, in
 *   exact decimals. A soft limit counts its threshold; its overage is not
 *   summed. Only a grant whose value is a number is summed (the API parses it
 *   as a threshold and skips any other).
 * - Unlimited as soon as one granted source is (`-1`).
 * - A version that grants none of the sources does not grant it.
 * - A source hidden from the reader, an AI credit pool while AI credits are
 *   off, counts as not granted.
 */

/** A source's threshold in one version (-1 unlimited), or `undefined` when it is not granted. */
export type MatrixSourceThreshold = (sourceSlug: string) => number | undefined;

/** What a saved grant counts for in a sum: its number, or nothing for a grant that is no number. */
export function thresholdOfGrant(
  grant: Pick<MatrixGrant, 'value'> | undefined,
): number | undefined {
  const value = (grant?.value ?? undefined) as
    | { type?: unknown; value?: unknown }
    | undefined;
  return value?.type === 'number' && typeof value.value === 'number'
    ? value.value
    : undefined;
}

/** What a cell's value counts for in a sum: a limit, unlimited, or nothing. */
export function thresholdOfValue(value: MatrixCellValue): number | undefined {
  switch (value.kind) {
    case 'limit':
      return value.limit;
    case 'unlimited':
      return UNLIMITED_THRESHOLD;
    default:
      return undefined;
  }
}

type SourceDefinition = Pick<Entitlement, 'name' | 'type'>;

/**
 * The cell of a combined entitlement in one version: its total and its
 * parts, from `thresholdOf`, what the version grants of each source. The
 * catalogue names the sources and says which are AI credit pools.
 */
export function combinedCellOf(
  entitlement: Pick<Entitlement, 'sources' | 'unitPlural'>,
  catalogue: ReadonlyMap<string, SourceDefinition>,
  thresholdOf: MatrixSourceThreshold,
  aiAvailable: boolean,
): Extract<MatrixCellValue, { kind: 'combined' }> {
  const counted = (slug: string) => {
    const type = catalogue.get(slug)?.type;
    if (!aiAvailable && type !== undefined && isAiEntitlement(type)) {
      return undefined;
    }
    return thresholdOf(slug);
  };
  const sum = computeCombinedSum(
    entitlement,
    counted,
    (slug) => catalogue.get(slug)?.name,
  );

  return {
    kind: 'combined',
    sum: sum ? { ...sum, unit: entitlement.unitPlural ?? undefined } : null,
  };
}

/** Whether two cells read the same, a combined one's parts included: what its tooltip lists. */
export const sameShownCell = (
  a: MatrixCellValue | undefined,
  b: MatrixCellValue | undefined,
) => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * The saved cell of a combined entitlement that, as shown, reads otherwise: an
 * unsaved edit of a source in that column moved its total or one of its parts,
 * which its name and tooltip list. `undefined` for any other cell, or one that
 * reads as saved. Whatever its total, it is no difference.
 */
export function savedTotalBehind(
  shown: MatrixCellValue | undefined,
  saved: MatrixCellValue,
): MatrixCellValue | undefined {
  return shown?.kind === 'combined' &&
    saved.kind === 'combined' &&
    !sameShownCell(shown, saved)
    ? saved
    : undefined;
}
