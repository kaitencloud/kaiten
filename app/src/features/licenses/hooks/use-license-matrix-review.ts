import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { getApiErrorMessage } from '@/lib/errors';
import { invalidateLicenseLists } from '../queries';
import {
  type LicenseMatrixBufferStore,
  selectMatrixEditCount,
  selectMatrixPendingCopyCount,
} from '../store';
import {
  matrixConflictKey,
  matrixNoteConflictKey,
} from '../utils/license-matrix-conflicts.utils';
import type {
  MatrixColumnPlan,
  MatrixDraftChoice,
} from '../utils/license-matrix-save.utils';
import type {
  LicenseMatrixSave,
  MatrixSaveSnapshot,
} from './use-license-matrix-save';

type ReviewState =
  | { status: 'closed' }
  | { status: 'failed'; error: unknown }
  | { status: 'reading' }
  | {
      /** The click found a column's changes going elsewhere than the review showed. */
      moved?: boolean;
      snapshot: MatrixSaveSnapshot;
      status: 'ready';
    };

/**
 * The review sheet's state: closed, reading the versions again, failed to
 * read them, or ready with what saving writes. The choice of each published
 * column whose family has a draft is the person's, and outlives a new read.
 */
export function useLicenseMatrixReview(
  save: LicenseMatrixSave,
  buffer: LicenseMatrixBufferStore,
) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [state, setState] = useState<ReviewState>({ status: 'closed' });
  const [choices, setChoices] = useState<Map<string, MatrixDraftChoice>>(
    () => new Map(),
  );
  const [saving, setSaving] = useState(false);
  // A read answered after the sheet was closed or read again is dropped.
  const request = useRef(0);

  async function load() {
    const id = ++request.current;
    setState({ status: 'reading' });
    try {
      const snapshot = await save.read();
      if (id === request.current) setState({ snapshot, status: 'ready' });
    } catch (error) {
      if (id === request.current) setState({ error, status: 'failed' });
    }
  }

  function close() {
    request.current += 1;
    setState({ status: 'closed' });
  }

  function open() {
    setChoices(new Map());
    void load();
  }

  const isEmpty = () =>
    selectMatrixEditCount(buffer.store.state) === 0 &&
    selectMatrixPendingCopyCount(buffer.store.state) === 0;

  /** Takes the saved values of the cells changed since the matrix read them. */
  async function reload() {
    if (state.status !== 'ready') return;
    // A conflict found on the version a plan writes drops the edits behind
    // it, and the marks that would remove the grant saved there.
    for (const { drops, edit } of state.snapshot.conflicts) {
      for (const cell of drops ?? [edit]) {
        buffer.actions.revert(cell.versionSlug, cell.entitlementSlug);
      }
    }
    buffer.actions.discardNotes([
      ...state.snapshot.conflicts.flatMap(({ marks }) => marks ?? []),
      ...state.snapshot.noteConflicts.flatMap(
        ({ drops, edit }) => drops ?? [edit],
      ),
    ]);
    await invalidateLicenseLists(queryClient);
    if (isEmpty()) close();
    else await load();
  }

  /**
   * Saves what the sheet shows: the conflicts it lists are the ones the
   * person chose to overwrite, and its plans what they read.
   */
  async function confirm() {
    if (state.status !== 'ready') return;
    // The sheet cannot be closed while the save runs; were it closed and
    // opened again by some other way, the save's end leaves that one alone.
    const id = request.current;
    setSaving(true);
    try {
      const result = await save.save(
        choices,
        new Set([
          ...state.snapshot.conflicts.map(matrixConflictKey),
          ...state.snapshot.noteConflicts.map(matrixNoteConflictKey),
        ]),
        save.plan(state.snapshot, choices),
      );
      if (id !== request.current) return;
      if (result.kind === 'conflicts' || result.kind === 'moved') {
        setState({
          moved: result.kind === 'moved',
          snapshot: result.snapshot,
          status: 'ready',
        });
      } else {
        close();
      }
    } catch (error) {
      toast.error(getApiErrorMessage(error, t));
    } finally {
      setSaving(false);
    }
  }

  /** Drops the edits of a column that cannot be saved, such as a version deleted since. */
  async function drop(plan: MatrixColumnPlan) {
    for (const { slug } of plan.sources) {
      buffer.actions.discardVersion(slug);
      buffer.actions.finishCopy(slug);
    }
    buffer.actions.discardNotes(plan.notes.moved);
    if (isEmpty()) close();
    else await load();
  }

  function choose(sourceSlug: string, choice: MatrixDraftChoice) {
    setChoices((current) => new Map(current).set(sourceSlug, choice));
  }

  return {
    choices,
    choose,
    close,
    confirm,
    drop,
    load,
    open,
    plans: state.status === 'ready' ? save.plan(state.snapshot, choices) : [],
    reload,
    saving,
    state,
  };
}

export type LicenseMatrixReview = ReturnType<typeof useLicenseMatrixReview>;
