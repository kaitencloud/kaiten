import { useStore } from '@tanstack/react-store';
import type { TFunction } from 'i18next';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import {
  type LicenseMatrixBufferStore,
  selectMatrixEditCount,
  selectMatrixEditedVersionCount,
  selectMatrixPendingCopyCount,
} from '../../store';
import type { MatrixFamily } from '../../utils/license-matrix-columns.utils';
import {
  partlyWrittenDrafts,
  unfinishedDrafts,
} from '../../utils/license-matrix-discard.utils';
import { LicenseMatrixChangesBar } from './license-matrix-changes-bar';
import { LicenseMatrixDiscardDialog } from './license-matrix-discard-dialog';
import { LicenseMatrixToolbar } from './license-matrix-toolbar';

// The parts of the matrix that say how much is unsaved. Each reads the
// buffer's counts itself, so that an edit draws them and its cell, and
// neither the matrix nor its grid.

type BufferStore = LicenseMatrixBufferStore['store'];

/** The toolbar, which says the CSV writes the saved values while edits are pending. */
export function LicenseMatrixBufferToolbar({
  store,
  ...props
}: Omit<ComponentProps<typeof LicenseMatrixToolbar>, 'exportsSaved'> & {
  store: BufferStore;
}) {
  const exportsSaved = useStore(
    store,
    (state) => selectMatrixEditCount(state) > 0,
  );
  return <LicenseMatrixToolbar {...props} exportsSaved={exportsSaved} />;
}

/** The line of unsaved changes: how many, on how many licences. */
export function LicenseMatrixBufferChangesBar({
  store,
  ...props
}: Omit<
  ComponentProps<typeof LicenseMatrixChangesBar>,
  'copyCount' | 'count' | 'versionCount'
> & { store: BufferStore }) {
  const count = useStore(store, selectMatrixEditCount);
  const versionCount = useStore(store, selectMatrixEditedVersionCount);
  const copyCount = useStore(store, selectMatrixPendingCopyCount);
  return (
    <LicenseMatrixChangesBar
      {...props}
      copyCount={copyCount}
      count={count}
      versionCount={versionCount}
    />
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

/** The question before the buffer is dropped: what it holds, the drafts a save wrote part of, and those left unfinished. */
export function LicenseMatrixBufferDiscardDialog({
  families,
  store,
  ...props
}: Omit<
  ComponentProps<typeof LicenseMatrixDiscardDialog>,
  'count' | 'drafts' | 'partial'
> & { families: readonly MatrixFamily[]; store: BufferStore }) {
  const { t } = useTranslation();
  const count = useStore(store, selectMatrixEditCount);
  const copies = useStore(store, (state) => state.copies);
  const edits = useStore(store, (state) => state.edits);
  const notes = useStore(store, (state) => state.notes);
  const partlyWritten = useStore(store, (state) => state.partlyWritten);
  const nameOf = (slug: string) => versionName(t, families, slug);
  return (
    <LicenseMatrixDiscardDialog
      {...props}
      count={count}
      drafts={unfinishedDrafts({ copies, edits, notes }, nameOf)}
      partial={partlyWrittenDrafts(
        { copies, edits, notes, partlyWritten },
        nameOf,
      )}
    />
  );
}
