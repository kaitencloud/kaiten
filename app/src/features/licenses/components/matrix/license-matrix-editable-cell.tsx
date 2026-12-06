import { useStore } from '@tanstack/react-store';
import { MessageSquarePlus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Entitlement, License } from '@/api-client';
import type { MatrixAddonGrant } from '../../queries';
import { selectMatrixEdit, selectMatrixNoteEdit } from '../../store';
import type {
  MatrixCellValue,
  MatrixGrantCell,
} from '../../utils/license-matrix-cells.utils';
import {
  sameShownCell,
  savedTotalBehind,
} from '../../utils/license-matrix-combined.utils';
import {
  type MatrixEditValue,
  matrixEditDestination,
  matrixEditorKind,
  matrixEditRefusal,
  matrixNoteRefusal,
  toggleBooleanValue,
} from '../../utils/license-matrix-edit.utils';
import {
  type MatrixNote,
  shownCell,
} from '../../utils/license-matrix-notes.utils';
import type { MatrixUnsavedCells } from '../../utils/license-matrix-rows.utils';
import { LicenseMatrixBooleanEditor } from './license-matrix-boolean-editor';
import {
  LicenseMatrixCell,
  type MatrixCellChange,
} from './license-matrix-cell';
import { LicenseMatrixCellPopover } from './license-matrix-cell-popover';
import { LicenseMatrixConfigEditor } from './license-matrix-config-editor';
import type { MatrixEditorResult } from './license-matrix-editor-props';
import {
  type LicenseMatrixEditing,
  useLicenseMatrixEditing,
} from './license-matrix-editing-context';
import { LicenseMatrixNoteEditor } from './license-matrix-note-editor';
import { LicenseMatrixNumberEditor } from './license-matrix-number-editor';

export type LicenseMatrixEditableCellProps = {
  addons: MatrixAddonGrant[] | undefined;
  entitlement: Entitlement;
  familyKey: string;
  lifecycleState: License['lifecycleState'];
  /** The value the matrix loaded for the cell's grant. */
  loaded: MatrixGrantCell;
  /** The note the matrix loaded for the cell. */
  loadedNote: MatrixNote;
  /**
   * A combined entitlement's total, read with the unsaved edits of its
   * sources: it moves with them, and is never an edit of its own.
   */
  readCombined?: (unsaved: MatrixUnsavedCells) => MatrixCellValue;
  versionSlug: string;
};

const TRIGGER =
  'block w-full text-left outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset';

/** What a cell shows and how it writes its edits to the buffer. */
type CellModel = {
  apply: (result: MatrixEditorResult) => void;
  /** The cell as drawn: its value, its mark, its note, what it was. */
  view: {
    addons: MatrixAddonGrant[] | undefined;
    cell: ReturnType<typeof shownCell>;
    change: MatrixCellChange | undefined;
    note: MatrixNote;
    savedTotal: MatrixCellValue | undefined;
  };
  note: MatrixNote;
  revert: (() => void) | undefined;
  /** The value of the cell's grant, unsaved one included. */
  value: MatrixEditValue;
};

function useCellModel(
  props: LicenseMatrixEditableCellProps,
  editing: LicenseMatrixEditing,
): CellModel {
  const slug = props.entitlement.slug ?? '';
  const { loaded, loadedNote, versionSlug } = props;
  const edit = useStore(editing.store, (state) =>
    selectMatrixEdit(state, versionSlug, slug),
  );
  const noteEdit = useStore(editing.store, (state) =>
    selectMatrixNoteEdit(state, versionSlug, slug),
  );
  const combined = useStore(
    editing.store,
    (state) => props.readCombined?.(state),
    sameShownCell,
  );
  const destination = matrixEditDestination(props.lifecycleState) ?? 'version';
  // A combined entitlement has no value to edit: what it reads stands for it.
  const loadedValue: MatrixEditValue =
    loaded.kind === 'combined' ? { kind: 'notIncluded' } : loaded;
  const value = edit?.after ?? loadedValue;
  const note = noteEdit?.after ?? loadedNote;
  const changed = edit !== undefined || noteEdit !== undefined;

  function apply({ note: nextNote, value: nextValue }: MatrixEditorResult) {
    const cell = {
      entitlementSlug: slug,
      familyKey: props.familyKey,
      versionSlug,
    };
    if (nextValue) {
      editing.actions.setEdit({
        ...cell,
        destination,
        loaded: loadedValue,
        value: nextValue,
      });
    }
    editing.actions.setNote({ ...cell, loaded: loadedNote, value: nextNote });
  }

  return {
    apply,
    note,
    revert: changed
      ? () => editing.actions.revertCell(versionSlug, slug)
      : undefined,
    value,
    view: {
      addons: props.addons,
      cell: shownCell(combined ?? value, note),
      change: changed
        ? {
            // A combined cell changes by its note alone: its total is no edit.
            before: shownCell(
              combined ?? edit?.before ?? loaded,
              noteEdit?.before ?? loadedNote,
            ),
            newDraft: destination === 'newDraft',
            noteChanged:
              noteEdit !== undefined &&
              noteEdit.after.note !== noteEdit.before.note,
          }
        : undefined,
      note,
      // A total that reads an unsaved edit of a source says so, and what is
      // saved: a mark of its own, never the edit's, and never counted.
      savedTotal: savedTotalBehind(combined, loaded),
    },
  };
}

type EditorCellProps = LicenseMatrixEditableCellProps & {
  /** Whether the cell's value may be edited; otherwise its note only. */
  editsValue: boolean;
  model: CellModel;
};

/** A cell whose editor opens beside it: a `NUMBER`, a `CONFIG`, or a note alone. */
function PopoverCell({ editsValue, entitlement, model }: EditorCellProps) {
  const kind = matrixEditorKind(entitlement.type);

  function renderEditor(close: () => void) {
    const editorProps = {
      canDecide: editsValue,
      name: entitlement.name,
      note: model.note,
      onApply: (result: MatrixEditorResult) => {
        model.apply(result);
        close();
      },
      onCancel: close,
      onRevert: model.revert
        ? () => {
            model.revert?.();
            close();
          }
        : undefined,
      value: model.value,
    };
    if (!editsValue) return <LicenseMatrixNoteEditor {...editorProps} />;
    return kind === 'config' ? (
      <LicenseMatrixConfigEditor {...editorProps} />
    ) : (
      <LicenseMatrixNumberEditor
        {...editorProps}
        perResource={entitlement.limitScope === 'RESOURCE'}
      />
    );
  }

  return (
    <LicenseMatrixCellPopover
      editor={renderEditor}
      trigger={<LicenseMatrixCell {...model.view} />}
      triggerClassName={TRIGGER}
      wide={editsValue && kind === 'config'}
    />
  );
}

/**
 * A `BOOLEAN` cell: one click includes or excludes (and clears a mark), and a
 * button beside it opens its editor, for to decide and the note.
 */
function ToggleCell({ entitlement, model }: EditorCellProps) {
  const { t } = useTranslation();

  function toggle() {
    model.apply({
      note: { ...model.note, toDecide: false },
      value: toggleBooleanValue(model.value),
    });
  }

  function renderEditor(close: () => void) {
    function apply(result: MatrixEditorResult) {
      model.apply(result);
      close();
    }
    function revert() {
      model.revert?.();
      close();
    }

    return (
      <LicenseMatrixBooleanEditor
        canDecide
        name={entitlement.name}
        note={model.note}
        onApply={apply}
        onCancel={close}
        onRevert={model.revert ? revert : undefined}
        value={model.value}
      />
    );
  }

  return (
    <span className="group/cell flex items-stretch">
      <button className={`${TRIGGER} flex-1`} onClick={toggle} type="button">
        <LicenseMatrixCell {...model.view} />
      </button>
      <LicenseMatrixCellPopover
        editor={renderEditor}
        label={t('Pages.Licenses.Matrix.Editor.openNote', {
          name: entitlement.name,
        })}
        trigger={<MessageSquarePlus aria-hidden="true" className="size-3.5" />}
        triggerClassName="flex w-7 shrink-0 items-start justify-center pt-2 text-muted-foreground outline-none hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      />
    </span>
  );
}

/**
 * A cell of the matrix, with its editor when the session may edit it. Its
 * value is not edited on a combined entitlement, an archived version, for a
 * session without `license.update` (or, in a published column, without
 * `license.createVersion`) and, while AI credits are off, on an AI grant; its
 * note is, on any version and on a combined entitlement, for a session with
 * `license.update`. The cell reads its own edits from the buffer, so a change
 * draws that cell alone.
 */
export function LicenseMatrixEditableCell(
  props: LicenseMatrixEditableCellProps,
) {
  const editing = useLicenseMatrixEditing();
  const model = useCellModel(props, editing);
  const input = {
    aiAvailable: editing.aiAvailable,
    entitlement: props.entitlement,
    lifecycleState: props.lifecycleState,
    mayCreateVersion: editing.mayCreateVersion,
    mayUpdate: editing.mayUpdate,
  };
  // While a save runs, no cell edits: an edit made then could be written
  // under the person's eyes or not, and the save reads the buffer.
  const editsValue =
    !editing.locked &&
    !matrixEditRefusal(input) &&
    props.loaded.kind !== 'combined';
  const editsNote = !editing.locked && !matrixNoteRefusal(input);

  if (!editsValue && !editsNote) {
    // An edit made before the cell became read-only (the version was
    // archived meanwhile, or a save runs) stays shown.
    return <LicenseMatrixCell {...model.view} />;
  }
  const cellProps = { ...props, editsValue, model };
  return editsValue &&
    matrixEditorKind(props.entitlement.type) === 'boolean' ? (
    <ToggleCell {...cellProps} />
  ) : (
    <PopoverCell {...cellProps} />
  );
}
