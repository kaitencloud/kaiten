import type {
  Entitlement,
  LicenseEntitlement,
  LicenseEntitlementWritable,
} from '@/api-client';
import {
  isUnlimitedThreshold,
  resolveLimitCapExceededOveragePercent,
  UNLIMITED_OVERAGE_PERCENT,
  UNLIMITED_THRESHOLD,
} from '@/domains/entitlement-usage';
import type { MatrixGrant } from '../queries/license-matrix-query-options';
import { matrixCellValue, stableJson } from './license-matrix-cells.utils';
import {
  type MatrixEditValue,
  sameMatrixValue,
} from './license-matrix-edit.utils';

/** What one version grants, by entitlement slug. */
export type MatrixGrantMap = ReadonlyMap<string, MatrixGrant>;

/** The entitlements of the catalogue a grant is read against, by slug. */
export type MatrixCatalogue = ReadonlyMap<
  string,
  Pick<Entitlement, 'limitScope' | 'type' | 'usageSource'>
>;

/** One write of a save: a grant added, changed or removed on a version. */
export type MatrixGrantOp =
  | { entitlementSlug: string; grant: MatrixGrant; kind: 'add' | 'update' }
  | { entitlementSlug: string; kind: 'remove' };

type GrantValue = { type?: unknown; value?: unknown };

/** A grant as the REST read lists it, in the shape the matrix reads. */
export function matrixGrantOf(grant: LicenseEntitlement): MatrixGrant {
  const value = (grant.value ?? {}) as Record<string, unknown> & GrantValue;
  const limit =
    value.type === 'number' && typeof value.value === 'number'
      ? value.value
      : null;

  return {
    entitlementSlug: grant.entitlementSlug ?? '',
    limitCapExceededOveragePercent:
      grant.limitCapExceededOveragePercent ?? null,
    unlimited: limit !== null && isUnlimitedThreshold(limit),
    value,
  };
}

export const grantMapOf = (grants: readonly MatrixGrant[]): MatrixGrantMap =>
  new Map(grants.map((grant) => [grant.entitlementSlug, grant]));

/**
 * The grant that gives a cell its value, or nothing for "not included",
 * which is no grant: the matrix never writes a `BOOLEAN` at `false`.
 */
export function grantOfValue(
  entitlementSlug: string,
  value: MatrixEditValue,
): MatrixGrant | undefined {
  const grant = (
    grantValue: Record<string, unknown>,
    limitCapExceededOveragePercent: number | null = null,
  ): MatrixGrant => ({
    entitlementSlug,
    limitCapExceededOveragePercent,
    unlimited: limitCapExceededOveragePercent === UNLIMITED_OVERAGE_PERCENT,
    value: grantValue,
  });

  switch (value.kind) {
    case 'notIncluded':
      return undefined;
    case 'included':
      return grant({ type: 'boolean', value: true });
    case 'unlimited':
      return grant(
        { type: 'number', value: UNLIMITED_THRESHOLD },
        UNLIMITED_OVERAGE_PERCENT,
      );
    case 'limit':
      return grant(
        { type: 'number', value: value.limit },
        value.overagePercent,
      );
    case 'config':
      return grant({ type: 'object', value: value.value });
  }
}

/**
 * What writes a grant. A number carries the percentage the API derives its
 * enforcement from (an omitted one is reset to a hard limit); a `BOOLEAN` or a
 * `CONFIG` carries none.
 */
export function grantBody(grant: MatrixGrant): LicenseEntitlementWritable {
  const value = grant.value as GrantValue;
  if (value.type !== 'number') {
    return {
      entitlementSlug: grant.entitlementSlug,
      value: grant.value as LicenseEntitlementWritable['value'],
    };
  }
  const threshold = grant.unlimited ? UNLIMITED_THRESHOLD : Number(value.value);

  return {
    entitlementSlug: grant.entitlementSlug,
    limitCapExceededOveragePercent: resolveLimitCapExceededOveragePercent(
      threshold,
      grant.limitCapExceededOveragePercent,
    ),
    value: { type: 'number', value: threshold },
  };
}

/** Whether two grants write the same thing. */
export const sameGrant = (a: MatrixGrant, b: MatrixGrant) =>
  stableJson(grantBody(a)) === stableJson(grantBody(b));

/** The value a cell reads from a version's grants, or nothing for an entitlement the catalogue lost. */
export function cellOfGrants(
  catalogue: MatrixCatalogue,
  grants: MatrixGrantMap,
  entitlementSlug: string,
) {
  const entitlement = catalogue.get(entitlementSlug);
  return entitlement
    ? matrixCellValue(entitlement, grants.get(entitlementSlug))
    : undefined;
}

/**
 * The grants a version is to have: `start` with each cell set to its edited
 * value. A cell that already reads that value keeps its grant as it is, so a
 * `BOOLEAN` at `false`, which reads "not included", is left alone rather than
 * removed, and a grant copied from a base keeps the exact shape it had.
 */
export function applyMatrixEdits(
  start: MatrixGrantMap,
  edits: ReadonlyArray<{ after: MatrixEditValue; entitlementSlug: string }>,
  catalogue: MatrixCatalogue,
): Map<string, MatrixGrant> {
  const target = new Map(start);
  for (const edit of edits) {
    const current = cellOfGrants(catalogue, start, edit.entitlementSlug);
    if (!current || current.kind === 'combined') continue;
    if (sameMatrixValue(current, edit.after)) continue;
    const grant = grantOfValue(edit.entitlementSlug, edit.after);
    if (grant) target.set(edit.entitlementSlug, grant);
    else target.delete(edit.entitlementSlug);
  }
  return target;
}

/**
 * What to send to bring a version from `current` to `target`: only the
 * differences, the additions and changes first, then the removals.
 */
export function diffMatrixGrants(
  current: MatrixGrantMap,
  target: MatrixGrantMap,
): MatrixGrantOp[] {
  const ops: MatrixGrantOp[] = [];
  for (const [entitlementSlug, grant] of target) {
    const existing = current.get(entitlementSlug);
    if (!existing) ops.push({ entitlementSlug, grant, kind: 'add' });
    else if (!sameGrant(existing, grant)) {
      ops.push({ entitlementSlug, grant, kind: 'update' });
    }
  }
  for (const entitlementSlug of current.keys()) {
    if (!target.has(entitlementSlug)) {
      ops.push({ entitlementSlug, kind: 'remove' });
    }
  }
  return ops;
}

/** Whether a cell shows the grant of an entitlement, so that the review can list it. */
const shownByCell = (
  catalogue: MatrixCatalogue,
  grants: MatrixGrantMap,
  entitlementSlug: string,
) => {
  const cell = cellOfGrants(catalogue, grants, entitlementSlug);
  return cell !== undefined && cell.kind !== 'combined';
};

/**
 * What is left to write of the grants a draft is to hold as they were copied
 * from its base, against what it holds now. A grant it does not hold is
 * `left` to add. One it holds otherwise was saved by someone else since the
 * save that made the draft (a write that went through is no longer to copy):
 * when a cell shows it, it is `changed`, which the review lists and the
 * person overwrites or reloads, and `left`; when no cell shows it, it is left
 * as it is, since nothing could be shown before writing over it.
 */
export function copiedLeft(
  copied: MatrixGrantMap,
  held: MatrixGrantMap,
  catalogue: MatrixCatalogue,
): { changed: string[]; left: Map<string, MatrixGrant> } {
  const changed: string[] = [];
  const left = new Map<string, MatrixGrant>();
  for (const [entitlementSlug, grant] of copied) {
    const now = held.get(entitlementSlug);
    if (!now) {
      left.set(entitlementSlug, grant);
    } else if (
      !sameGrant(now, grant) &&
      shownByCell(catalogue, copied, entitlementSlug) &&
      shownByCell(catalogue, held, entitlementSlug)
    ) {
      changed.push(entitlementSlug);
      left.set(entitlementSlug, grant);
    }
  }
  return { changed, left };
}
