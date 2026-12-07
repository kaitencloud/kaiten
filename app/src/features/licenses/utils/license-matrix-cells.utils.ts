import type { Entitlement } from '@/api-client';
import {
  isUnlimitedThreshold,
  resolveLimitCapExceededOveragePercent,
} from '@/domains/entitlement-usage';
import type { MatrixGrant } from '../queries/license-matrix-query-options';
import type { ComputedSum } from './license-computed-entitlements.utils';

/**
 * What a combined entitlement comes to in one version: the sum of what the
 * version grants of its sources, with their weights, and the unit it is
 * counted in. Computed from the sources (`combinedCellOf`), never granted.
 */
export type MatrixCombinedSum = ComputedSum & { unit: string | undefined };

/**
 * What a licence version includes of one entitlement. A `BOOLEAN` granted at
 * `false` reads as not included: "not included" is one state, whether the
 * grant is absent or says no.
 */
export type MatrixCellValue =
  | { kind: 'notIncluded' }
  | { kind: 'included' }
  | { kind: 'unlimited'; perResource: boolean }
  | {
      kind: 'limit';
      limit: number;
      /** 0 for a hard limit, else how far usage may run past it. */
      overagePercent: number;
      perResource: boolean;
    }
  | { kind: 'config'; value: Record<string, unknown> }
  /**
   * A combined entitlement: no version grants it, it is the sum of its
   * sources. `sum` is `null` when the version grants none of them, and then
   * the cell reads not included. A grant alone never says it: it is read
   * with the sources' grants (`combinedCellOf`).
   */
  | { kind: 'combined'; sum: MatrixCombinedSum | null }
  /**
   * Not granted, and marked to decide in the cell's note: never read from a
   * grant, only shown (`shownCell`), and never written as one.
   */
  | { kind: 'toDecide' };

/** What a grant (or its absence) reads: every value but "to decide", which a note says. */
export type MatrixGrantCell = Exclude<MatrixCellValue, { kind: 'toDecide' }>;

type MatrixEntitlement = Pick<
  Entitlement,
  'limitScope' | 'type' | 'usageSource'
>;

export const isCombinedEntitlement = (entitlement: MatrixEntitlement) =>
  entitlement.usageSource === 'COMBINED_USAGE';

const NOT_INCLUDED: MatrixGrantCell = { kind: 'notIncluded' };

function numberCell(
  entitlement: MatrixEntitlement,
  grant: MatrixGrant,
  limit: unknown,
): MatrixGrantCell {
  const perResource = entitlement.limitScope === 'RESOURCE';
  if (
    grant.unlimited ||
    typeof limit !== 'number' ||
    isUnlimitedThreshold(limit)
  ) {
    return { kind: 'unlimited', perResource };
  }

  return {
    kind: 'limit',
    limit,
    overagePercent: resolveLimitCapExceededOveragePercent(
      limit,
      grant.limitCapExceededOveragePercent,
    ),
    perResource,
  };
}

/** The value of one cell, from the entitlement of its row and the grant, if any. */
export function matrixCellValue(
  entitlement: MatrixEntitlement,
  grant: MatrixGrant | undefined,
): MatrixGrantCell {
  if (isCombinedEntitlement(entitlement))
    return { kind: 'combined', sum: null };
  if (!grant) return NOT_INCLUDED;

  const value = (grant.value ?? {}) as { type?: unknown; value?: unknown };
  switch (value.type) {
    case 'boolean':
      return value.value === true ? { kind: 'included' } : NOT_INCLUDED;
    case 'number':
      return numberCell(entitlement, grant, value.value);
    case 'object':
      return {
        kind: 'config',
        value: (value.value ?? {}) as Record<string, unknown>,
      };
    default:
      return { kind: 'included' };
  }
}

/**
 * Whether a cell includes anything: what a group's heading counts. A combined
 * entitlement is included where its sources make a total.
 */
export const isIncluded = (cell: MatrixCellValue) =>
  cell.kind === 'combined'
    ? cell.sum !== null
    : cell.kind !== 'notIncluded' && cell.kind !== 'toDecide';

/** A combined entitlement's total, as one string: what two cells compare on. */
const combinedKey = (sum: MatrixCombinedSum | null) => {
  if (!sum) return 'none';
  return sum.limit.unlimited ? 'unlimited' : sum.limit.limit;
};

/** One string per distinct value: two cells that read the same compare equal. */
export function matrixCellKey(cell: MatrixCellValue): string {
  switch (cell.kind) {
    case 'limit':
      return `limit:${cell.limit}:${cell.overagePercent}`;
    case 'config':
      return `config:${stableJson(cell.value)}`;
    case 'combined':
      return `combined:${combinedKey(cell.sum)}`;
    default:
      return cell.kind;
  }
}

/** JSON with the keys of every object sorted: two equal values write the same text. */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${stableJson((value as Record<string, unknown>)[key])}`,
      )
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

/** A configuration on one line, keys sorted. */
export const formatConfigValue = (value: Record<string, unknown>) =>
  stableJson(value);
