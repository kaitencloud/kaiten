import type { QueryClient } from '@tanstack/react-query';
import type { License } from '@/api-client';
import { isNotFoundError } from '@/lib/errors';
import type { MatrixDraftCopy, MatrixEdit, MatrixNoteEdit } from '../store';
import {
  findCopyConflicts,
  findMatrixConflicts,
  findNoteConflicts,
  type MatrixConflict,
  type MatrixNoteConflict,
} from '../utils/license-matrix-conflicts.utils';
import type { MatrixCatalogue } from '../utils/license-matrix-grants.utils';
import {
  basesToCheck,
  type MatrixSaveTouch,
  touchedColumns,
  versionsToRead,
} from '../utils/license-matrix-save-touches.utils';
import type { MatrixVersionState } from '../utils/license-matrix-save.types';
import { getCopiablePrices } from '../utils/license-price-copy.utils';
import { readMatrixVersion } from './license-matrix-writes';
import { licensePricesQueryOptions } from './license-query-options';

/** The versions a save touches, as they were just read, and what changed in them since. */
export type MatrixSaveSnapshot = {
  conflicts: MatrixConflict[];
  /** The notes someone saved otherwise since the matrix read them. */
  noteConflicts: MatrixNoteConflict[];
  fresh: ReadonlyMap<string, MatrixVersionState>;
  /** The entitlements the copiable prices of each base meter, where billing is on. */
  meteredBy: ReadonlyMap<string, readonly string[]> | undefined;
  touches: MatrixSaveTouch[];
};

type ReadMatrixSnapshotInput = {
  catalogue: MatrixCatalogue;
  copies: ReadonlyMap<string, MatrixDraftCopy>;
  /** The newest draft of a family, as the matrix loaded it. */
  draftOf: (familyKey: string) => string | undefined;
  edits: readonly MatrixEdit[];
  /** A version as the matrix loaded it: what the review names one deleted since. */
  loaded: (licenseSlug: string) => License | undefined;
  notes: readonly MatrixNoteEdit[];
  /** Reads what the copiable prices of a base meter; absent where billing is off. */
  readMetered?: (licenseSlug: string) => Promise<string[]>;
};

/** A version read again, or `gone` when it was deleted since the matrix read it. */
async function readOrGone(
  licenseSlug: string,
  loaded: ReadMatrixSnapshotInput['loaded'],
): Promise<MatrixVersionState> {
  try {
    return await readMatrixVersion(licenseSlug);
  } catch (error) {
    if (!isNotFoundError(error)) throw error;
    return {
      gone: true,
      grants: new Map(),
      notes: new Map(),
      // A version the matrix never loaded (a draft a save made) is named by its slug.
      license:
        loaded(licenseSlug) ??
        ({ name: licenseSlug, slug: licenseSlug } as License),
    };
  }
}

/** What the copiable prices of a base meter: a draft made from it must grant each. */
export async function readMeteredEntitlements(
  queryClient: QueryClient,
  licenseSlug: string,
): Promise<string[]> {
  try {
    const prices =
      (await queryClient.fetchQuery({
        ...licensePricesQueryOptions(licenseSlug),
        staleTime: 0,
      })) ?? [];
    return getCopiablePrices(prices).flatMap((price) =>
      price.metered?.entitlementSlug ? [price.metered.entitlementSlug] : [],
    );
  } catch (error) {
    if (isNotFoundError(error)) return [];
    throw error;
  }
}

/**
 * Reads again, fresh from the server, every version a save touches, and
 * lists the cells whose saved value, or note, is no longer the one the matrix
 * had loaded, and the grants a draft a save left unfinished was still to copy
 * that someone saved otherwise since. A version deleted since is not an error: the review says so, and
 * its edits can be dropped. No write has a precondition, so this narrows the
 * race with another tab and does not close it.
 */
export async function readMatrixSnapshot({
  catalogue,
  copies,
  draftOf,
  edits,
  loaded,
  notes,
  readMetered,
}: ReadMatrixSnapshotInput): Promise<MatrixSaveSnapshot> {
  const touches = touchedColumns(edits, copies, draftOf, notes);
  const slugs = versionsToRead(touches);
  const read = await Promise.all(
    slugs.map(async (slug) => [slug, await readOrGone(slug, loaded)] as const),
  );
  const fresh = new Map(read);
  const grants = new Map(
    read.flatMap(([slug, version]) =>
      version.gone ? [] : [[slug, version.grants] as const],
    ),
  );
  // An unfinished draft published since is forgotten, not completed.
  const drafts = new Map(
    read.flatMap(([slug, version]) =>
      !version.gone && version.license.lifecycleState === 'DRAFT'
        ? [[slug, version.grants] as const]
        : [],
    ),
  );
  const bases = basesToCheck(touches).filter(
    (slug) => fresh.get(slug)?.gone !== true,
  );
  const meteredBy = readMetered
    ? new Map(
        await Promise.all(
          bases.map(async (slug) => [slug, await readMetered(slug)] as const),
        ),
      )
    : undefined;

  return {
    conflicts: [
      ...findMatrixConflicts(edits, grants, catalogue),
      ...findCopyConflicts(copies, drafts, catalogue),
    ],
    fresh,
    meteredBy,
    noteConflicts: findNoteConflicts(
      notes,
      new Map(
        read.flatMap(([slug, version]) =>
          version.gone ? [] : [[slug, version.notes] as const],
        ),
      ),
    ),
    touches,
  };
}
