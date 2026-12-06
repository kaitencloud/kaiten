import {
  associateEntitlementWithLicense,
  createLicense,
  deleteLicenseEntitlement,
  getLicense,
  getLicenseEntitlementNotes,
  getLicenseEntitlements,
  type License,
  type LicenseWritable,
  updateLicenseEntitlement,
  updateLicenseEntitlementNotes,
} from '@/api-client';
import { FRESH_READ_OPTIONS } from '@/lib/api/fresh-write';
import { fetchAllPages, MAX_PAGE_SIZE } from '@/lib/api/pagination';
import {
  grantBody,
  grantMapOf,
  type MatrixGrantOp,
  matrixGrantOf,
} from '../utils/license-matrix-grants.utils';
import {
  type MatrixNoteEntry,
  noteMapOf,
} from '../utils/license-matrix-notes.utils';
import type { MatrixVersionState } from '../utils/license-matrix-save.utils';

/**
 * The calls of the matrix's save: a version read again just before it is
 * written (never from the cache), its new draft, one grant write at a time,
 * and the write of a version's notes. None refreshes anything: the save
 * refreshes once, at its end.
 */

/** A version, what it grants and the notes of its cells, as the server holds them now. */
export async function readMatrixVersion(
  licenseSlug: string,
): Promise<MatrixVersionState> {
  const [{ data: license }, grants, { data: notes }] = await Promise.all([
    getLicense({
      ...FRESH_READ_OPTIONS,
      path: { licenseSlug },
      throwOnError: true,
    }),
    fetchAllPages(
      async (cursor) =>
        (
          await getLicenseEntitlements({
            ...FRESH_READ_OPTIONS,
            path: { licenseSlug },
            query: { cursor, limit: MAX_PAGE_SIZE },
            throwOnError: true,
          })
        ).data,
    ),
    getLicenseEntitlementNotes({
      ...FRESH_READ_OPTIONS,
      path: { licenseSlug },
      throwOnError: true,
    }),
  ]);

  return {
    grants: grantMapOf(grants.map(matrixGrantOf)),
    license,
    notes: noteMapOf(notes),
  };
}

/**
 * Whether a version is a draft now, read fresh just before a save writes on
 * it: what the save read at its start may have been published since.
 */
export async function isMatrixDraft(licenseSlug: string): Promise<boolean> {
  const { data } = await getLicense({
    ...FRESH_READ_OPTIONS,
    path: { licenseSlug },
    throwOnError: true,
  });
  return data.lifecycleState === 'DRAFT';
}

/** The most entries one write of notes lists: the contract's `maxItems`. */
export const MAX_NOTE_ENTRIES_PER_WRITE = 500;

/**
 * Writes the notes of a version: each entry replaces its cell's note, an empty
 * one removes it, and a cell not listed keeps its own. One request, or one per
 * `MAX_NOTE_ENTRIES_PER_WRITE` entries when there are more, one after the
 * other. Each request is whole on the server; when a later one fails, the
 * earlier ones stay written, and writing them again changes nothing.
 */
export async function writeMatrixNotes(
  licenseSlug: string,
  entries: MatrixNoteEntry[],
) {
  for (
    let start = 0;
    start < entries.length;
    start += MAX_NOTE_ENTRIES_PER_WRITE
  ) {
    await updateLicenseEntitlementNotes({
      body: {
        entries: entries.slice(start, start + MAX_NOTE_ENTRIES_PER_WRITE),
      },
      path: { licenseSlug },
      throwOnError: true,
    });
  }
}

/** Creates a version: the draft of a published one, or a new family. */
export async function createMatrixLicense(
  body: LicenseWritable,
): Promise<License & { slug: string }> {
  const { data } = await createLicense({ body, throwOnError: true });
  if (!data.slug) throw new Error('The created license has no slug');
  return { ...data, slug: data.slug };
}

/** Sends one write of a save. */
export async function writeMatrixGrant(licenseSlug: string, op: MatrixGrantOp) {
  const path = { entitlementSlug: op.entitlementSlug, licenseSlug };
  switch (op.kind) {
    case 'add':
      await associateEntitlementWithLicense({
        body: grantBody(op.grant),
        path: { licenseSlug },
        throwOnError: true,
      });
      return;
    case 'update': {
      const { entitlementSlug: _slug, ...body } = grantBody(op.grant);
      await updateLicenseEntitlement({ body, path, throwOnError: true });
      return;
    }
    case 'remove':
      await deleteLicenseEntitlement({ path, throwOnError: true });
  }
}
