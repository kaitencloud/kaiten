import { useQueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { useCallback, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useCanPerform } from '@/domains/billing';
import { saveBlob } from '@/lib/download-blob';
import {
  type LicenseMatrixView,
  useLicenseMatrix,
} from '../../hooks/use-license-matrix';
import { useLicenseMatrixBuffer } from '../../hooks/use-license-matrix-buffer';
import { useLicenseMatrixReview } from '../../hooks/use-license-matrix-review';
import type { MatrixSaveOutcome } from '../../hooks/license-matrix-save-runner';
import { useLicenseMatrixSave } from '../../hooks/use-license-matrix-save';
import { useLicenseMatrixSearch } from '../../hooks/use-license-matrix-search';
import {
  type LicensesPageSearch,
  type MatrixSearch,
  readMatrixSearch,
} from '../../schemas/license-matrix-search.schema';
import {
  licenseFamiliesQueryOptions,
  licensesWithInstancesQueryOptions,
} from '../../queries';
import {
  buildMatrixFamilies,
  isFamilyShown,
  type MatrixColumn,
  type MatrixFamily,
  newestDraftSlug,
  nextVersionNumber,
} from '../../utils/license-matrix-columns.utils';
import type { MatrixCellValue } from '../../utils/license-matrix-cells.utils';
import { buildMatrixCsv } from '../../utils/license-matrix-csv.utils';
import { unfinishedDrafts } from '../../utils/license-matrix-discard.utils';
import { LicenseMatrixAddonNotice } from './license-matrix-addon-notice';
import { LicenseMatrixChangesBar } from './license-matrix-changes-bar';
import { LicenseMatrixDiscardDialog } from './license-matrix-discard-dialog';
import { LicenseMatrixEditingProvider } from './license-matrix-editing-context';
import { LicenseMatrixGrid } from './license-matrix-grid';
import { LicenseMatrixNewLicenseDialog } from './license-matrix-new-license-dialog';
import { LicenseMatrixReviewSheet } from './license-matrix-review-sheet';
import { LicenseMatrixToolbar } from './license-matrix-toolbar';
import { useMatrixCellLabel } from './use-matrix-cell-label';

/** What the body of the grid says when no row is left, and why. */
function emptyMessage(
  t: TFunction,
  view: LicenseMatrixView,
  matrix: MatrixSearch,
) {
  if (view.columns.length === 0) return t('Pages.Licenses.Matrix.noColumn');
  if (matrix.q) return t('Pages.Licenses.Matrix.noMatch', { q: matrix.q });
  if (matrix.diff && view.rowCount > 0) {
    return t('Pages.Licenses.Matrix.noDifference');
  }
  return t('Pages.Licenses.Matrix.noEntitlement');
}

/**
 * Saves the columns shown as a CSV, each cell in words, as saved: with
 * "differences only", its rows are those that differ as saved, not those an
 * unsaved edit keeps on screen. The toolbar says so while edits are pending.
 */
function exportCsv(
  t: TFunction,
  view: LicenseMatrixView,
  cellLabel: (cell: MatrixCellValue) => string,
) {
  const columnName = (column: MatrixColumn) =>
    t('Pages.Licenses.Matrix.Csv.column', {
      name: column.family.name,
      number: column.license.version,
    });
  const csv = buildMatrixCsv(view, {
    cell: cellLabel,
    column: columnName,
    entitlement: t('Pages.Licenses.Matrix.Csv.entitlement'),
    group: t('Pages.Licenses.Matrix.Csv.group'),
    noGroup: t('Pages.Licenses.Matrix.noGroup'),
    note: (column) =>
      t('Pages.Licenses.Matrix.Csv.note', { column: columnName(column) }),
    slug: t('Pages.Licenses.Matrix.Csv.slug'),
    toDecide: (column) =>
      t('Pages.Licenses.Matrix.Csv.toDecide', { column: columnName(column) }),
    toDecideMark: t('Pages.Licenses.Matrix.Csv.toDecideMark'),
  });
  const stamp = new Date().toISOString().slice(0, 10);
  saveBlob(
    new Blob([csv], { type: 'text/csv;charset=utf-8;' }),
    `licenses-matrix-${stamp}.csv`,
  );
}

/** A version by its family's name and its number, as the matrix loaded it; else its slug. */
function versionName(
  t: TFunction,
  families: readonly MatrixFamily[],
  slug: string,
) {
  for (const family of families) {
    const version = family.versions.find((license) => license.slug === slug);
    if (version) {
      return t('Pages.Licenses.Matrix.Discard.version', {
        name: family.name,
        number: version.version,
      });
    }
  }
  return slug;
}

/** The family of a key, as the matrix loaded it. */
const familyOf = (families: readonly MatrixFamily[], key: string) =>
  families.find((family) => family.key === key);

/** The review and the save, and what they read of the matrix. */
function useMatrixSaving(
  view: LicenseMatrixView,
  buffer: ReturnType<typeof useLicenseMatrixBuffer>,
  showVersions: ReturnType<typeof useLicenseMatrixSearch>['showVersions'],
) {
  const { families } = view;
  const queryClient = useQueryClient();
  // Read from the cache when asked, not from this render: a review read again
  // after Reload sees a draft made meanwhile.
  const draftOf = useCallback(
    (key: string) => {
      const current = buildMatrixFamilies(
        queryClient.getQueryData(licensesWithInstancesQueryOptions.queryKey) ??
          [],
        queryClient.getQueryData(licenseFamiliesQueryOptions.queryKey)?.items ??
          [],
      );
      return newestDraftSlug(familyOf(current, key));
    },
    [queryClient],
  );
  const loaded = useCallback(
    (slug: string) =>
      families
        .flatMap((family) => family.versions)
        .find((version) => version.slug === slug),
    [families],
  );
  // The columns now show the versions written: a new draft, or the draft
  // continued, in place of the published version the edits were made on.
  const onWritten = useCallback(
    (written: MatrixSaveOutcome['written']) =>
      showVersions(written.filter((item) => item.slug !== item.sourceSlug)),
    [showVersions],
  );
  const save = useLicenseMatrixSave({
    buffer: buffer.buffer,
    draftOf,
    loaded,
    onWritten,
  });
  const review = useLicenseMatrixReview(save, buffer.buffer);

  return {
    nameOf: (slug: string) => save.catalogue.get(slug)?.name ?? slug,
    nextVersion: (key: string) => nextVersionNumber(familyOf(families, key)),
    review,
  };
}

/**
 * While a save runs, the matrix is read-only: what the grid hands its cells
 * says so, and a navigation that would drop the buffer is held without a
 * question, since the answer could discard edits the save is writing.
 */
function useSaveLock(
  buffer: ReturnType<typeof useLicenseMatrixBuffer>,
  locked: boolean,
) {
  const { asking, cancel } = buffer.guard;
  useEffect(() => {
    if (locked && asking) cancel();
  }, [asking, cancel, locked]);

  return useMemo(
    () => ({ ...buffer.editing, locked }),
    [buffer.editing, locked],
  );
}

/**
 * The Matrix tab of the Licenses page: every licence side by side, entitlement
 * by entitlement. What it shows is in the URL, so that a link gives the same
 * comparison to whoever opens it.
 *
 * A cell the session may edit opens its editor; what is changed waits in the
 * buffer (`useLicenseMatrixBuffer`), which lives as long as the tab and so
 * outlasts a new read and a change of the URL, and is never put in it. The
 * guard asks before a navigation or "Discard" drops it. "Review changes" reads
 * the versions again and opens what saving writes, as drafts only; a draft is
 * published from its head, and "+" adds a licence as a new column.
 */
export function LicenseMatrix({ search }: { search: LicensesPageSearch }) {
  const { t } = useTranslation();
  const matrix = useMemo(() => readMatrixSearch(search), [search]);
  const buffer = useLicenseMatrixBuffer();
  const view = useLicenseMatrix(matrix, buffer);
  const { guard } = buffer;
  const cellLabel = useMatrixCellLabel();
  const shownFamilies = new Set(
    view.families
      .filter((family) => isFamilyShown(family, matrix))
      .map((family) => family.key),
  );
  const write = useLicenseMatrixSearch(
    matrix,
    view.families,
    shownFamilies,
    search.newLicense === true,
  );
  const saving = useMatrixSaving(view, buffer, write.showVersions);
  const locked = saving.review.saving;
  const editing = useSaveLock(buffer, locked);
  const mayCreate = useCanPerform('license.create');
  const shownRows = new Set(
    view.groups.flatMap((group) => group.rows.map((row) => row.slug)),
  ).size;

  function discardAll() {
    guard.run(buffer.actions.discardAll);
  }

  return (
    <LicenseMatrixEditingProvider value={editing}>
      <div className="flex h-full min-h-0 flex-col gap-4 pt-6">
        <LicenseMatrixToolbar
          columnCount={view.columns.length}
          diff={matrix.diff}
          exportsSaved={buffer.count > 0}
          families={view.families}
          onDiffChange={write.setDiff}
          onExport={() => exportCsv(t, view, cellLabel)}
          onQueryChange={write.setQuery}
          onToggleFamily={write.toggleFamily}
          q={matrix.q}
          rowCount={shownRows}
          shownFamilies={shownFamilies}
        />
        <LicenseMatrixChangesBar
          copyCount={buffer.copyCount}
          count={buffer.count}
          locked={locked}
          onDiscard={discardAll}
          onReview={saving.review.open}
          versionCount={buffer.versionCount}
        />
        <LicenseMatrixAddonNotice
          families={view.addonFailures.families}
          onRetry={view.addonFailures.retry}
        />
        <div className="min-h-0 flex-1">
          <LicenseMatrixGrid
            addons={view.addons}
            columns={view.columns}
            context={view.context}
            emptyMessage={emptyMessage(t, view, matrix)}
            groups={view.groups}
            onNewLicense={mayCreate ? write.openNewLicense : undefined}
            onPickVersion={write.pickVersion}
            onToggleAllVersions={write.toggleAllVersions}
          />
        </div>
      </div>
      <LicenseMatrixReviewSheet
        nameOf={saving.nameOf}
        nextVersion={saving.nextVersion}
        review={saving.review}
      />
      {search.newLicense && mayCreate ? (
        <LicenseMatrixNewLicenseDialog
          columns={view.columns}
          onClose={write.closeNewLicense}
          onCreated={write.showNewFamily}
        />
      ) : null}
      <LicenseMatrixDiscardDialog
        count={buffer.count}
        drafts={unfinishedDrafts(buffer.copies, (slug) =>
          versionName(t, view.families, slug),
        )}
        onCancel={guard.cancel}
        onConfirm={guard.confirm}
        open={guard.asking && !locked}
      />
    </LicenseMatrixEditingProvider>
  );
}
