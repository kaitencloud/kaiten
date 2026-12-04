import { useStore } from '@tanstack/react-store';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Entitlement, License } from '@/api-client';
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import type { MatrixAddonGrant } from '../../queries';
import { type MatrixEdit, selectMatrixEdit } from '../../store';
import type { MatrixCellValue } from '../../utils/license-matrix-cells.utils';
import {
  type MatrixEditValue,
  matrixEditDestination,
  matrixEditorKind,
  matrixEditRefusal,
  toggleBooleanValue,
} from '../../utils/license-matrix-edit.utils';
import { LicenseMatrixCell } from './license-matrix-cell';
import { LicenseMatrixConfigEditor } from './license-matrix-config-editor';
import {
  type LicenseMatrixEditing,
  useLicenseMatrixEditing,
} from './license-matrix-editing-context';
import { LicenseMatrixNumberEditor } from './license-matrix-number-editor';

export type LicenseMatrixEditableCellProps = {
  addons: MatrixAddonGrant[] | undefined;
  entitlement: Entitlement;
  familyKey: string;
  lifecycleState: License['lifecycleState'];
  /** The value the matrix loaded for the cell. */
  loaded: MatrixCellValue;
  versionSlug: string;
};

const TRIGGER =
  'block w-full text-left outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset';

type EditorCellProps = LicenseMatrixEditableCellProps & {
  edit: MatrixEdit | undefined;
  editing: LicenseMatrixEditing;
  loaded: MatrixEditValue;
};

/** A `NUMBER` or `CONFIG` cell: a button that opens its editor beside it. */
function PopoverCell(props: EditorCellProps) {
  const { t } = useTranslation();
  const { edit, editing, entitlement, loaded } = props;
  const [open, setOpen] = useState(false);
  const shown = edit?.after ?? loaded;
  const destination = matrixEditDestination(props.lifecycleState) ?? 'version';
  const slug = entitlement.slug ?? '';

  function apply(value: MatrixEditValue) {
    editing.actions.setEdit({
      destination,
      entitlementSlug: slug,
      familyKey: props.familyKey,
      loaded,
      value,
      versionSlug: props.versionSlug,
    });
    setOpen(false);
  }
  function revert() {
    editing.actions.revert(props.versionSlug, slug);
    setOpen(false);
  }
  const editorProps = {
    name: entitlement.name,
    onApply: apply,
    onCancel: () => setOpen(false),
    onRevert: edit ? revert : undefined,
    value: shown,
  };
  const kind = matrixEditorKind(entitlement.type);

  return (
    // The focus stays in the editor until it is applied, cancelled or closed
    // with Escape, as in a dialog; the page around it is not locked.
    <Popover modal="trap-focus" onOpenChange={setOpen} open={open}>
      <PopoverTrigger className={TRIGGER} type="button">
        <LicenseMatrixCell addons={props.addons} cell={shown} edit={edit} />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className={cn(kind === 'config' ? 'w-96' : 'w-80')}
      >
        {kind === 'config' ? (
          <LicenseMatrixConfigEditor {...editorProps} />
        ) : (
          <LicenseMatrixNumberEditor
            {...editorProps}
            perResource={entitlement.limitScope === 'RESOURCE'}
          />
        )}
        {/* What lets a touch screen reader leave the editor, whose focus it
            holds: Base UI traps the focus only with a close part inside. */}
        <PopoverClose className="sr-only">{t('Common.close')}</PopoverClose>
      </PopoverContent>
    </Popover>
  );
}

/** A `BOOLEAN` cell: one click includes or excludes. */
function ToggleCell(props: EditorCellProps) {
  const { edit, editing, entitlement, loaded } = props;
  const shown = edit?.after ?? loaded;

  function toggle() {
    editing.actions.setEdit({
      destination: matrixEditDestination(props.lifecycleState) ?? 'version',
      entitlementSlug: entitlement.slug ?? '',
      familyKey: props.familyKey,
      loaded,
      value: toggleBooleanValue(shown),
      versionSlug: props.versionSlug,
    });
  }

  return (
    <button className={TRIGGER} onClick={toggle} type="button">
      <LicenseMatrixCell addons={props.addons} cell={shown} edit={edit} />
    </button>
  );
}

/**
 * A cell of the matrix, with its editor when the session may edit it: a
 * combined entitlement, an archived version, a session without
 * `license.update` and, while AI credits are off, an AI grant only read. The
 * cell reads its own edit from the buffer, so a change draws that cell alone.
 */
export function LicenseMatrixEditableCell(
  props: LicenseMatrixEditableCellProps,
) {
  const editing = useLicenseMatrixEditing();
  const slug = props.entitlement.slug ?? '';
  const edit = useStore(editing.store, (state) =>
    selectMatrixEdit(state, props.versionSlug, slug),
  );
  const refusal = matrixEditRefusal({
    aiAvailable: editing.aiAvailable,
    entitlement: props.entitlement,
    lifecycleState: props.lifecycleState,
    mayCreateVersion: editing.mayCreateVersion,
    mayUpdate: editing.mayUpdate,
  });
  const { loaded } = props;

  if (refusal || loaded.kind === 'combined') {
    // An edit made before the cell became read-only (the version was
    // archived meanwhile) stays shown: the review says what becomes of it.
    return (
      <LicenseMatrixCell
        addons={props.addons}
        cell={edit?.after ?? loaded}
        edit={edit}
      />
    );
  }

  const cellProps = { ...props, edit, editing, loaded };
  return matrixEditorKind(props.entitlement.type) === 'boolean' ? (
    <ToggleCell {...cellProps} />
  ) : (
    <PopoverCell {...cellProps} />
  );
}
