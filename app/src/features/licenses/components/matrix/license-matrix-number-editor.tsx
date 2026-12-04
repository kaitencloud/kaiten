import { useStore } from '@tanstack/react-form';
import { useTranslation } from 'react-i18next';
import { createFormSubmitHandler, useAppForm } from '@/hooks/form';
import { matrixNumberEditorSchema } from '../../schemas/license-matrix-editor.schema';
import {
  type NumberEditorValues,
  numberEditorValues,
  parseNumberEditor,
} from '../../utils/license-matrix-edit.utils';
import { LicenseMatrixChoiceField } from './license-matrix-choice-field';
import type { LicenseMatrixEditorProps } from './license-matrix-editor-props';
import { LicenseMatrixEditorFooter } from './license-matrix-editor-footer';
import { useMatrixNoteFieldProps } from './use-matrix-note-field-props';

type Mode = NumberEditorValues['mode'];
type Enforcement = NumberEditorValues['enforcement'];

const MODES: Mode[] = ['notIncluded', 'limit', 'unlimited'];
const ENFORCEMENTS: Enforcement[] = ['hard', 'soft'];

/**
 * The editor of a `NUMBER` or `NUMBER_AI_CREDIT` cell: not included, a limit
 * or unlimited, or to decide (no grant, and the cell marked), at the limit
 * hard or soft with the overage it allows, and the cell's note.
 */
export function LicenseMatrixNumberEditor({
  canDecide,
  name,
  note,
  onApply,
  onCancel,
  onRevert,
  perResource,
  value,
}: LicenseMatrixEditorProps & { perResource: boolean }) {
  const { t } = useTranslation();
  const form = useAppForm({
    defaultValues: {
      ...numberEditorValues(value),
      ...(note.toDecide && canDecide ? { mode: 'toDecide' as const } : {}),
      note: note.note,
    },
    validators: { onChange: matrixNumberEditorSchema },
    onSubmit: ({ value: values }) => {
      const next = parseNumberEditor(values, perResource);
      if (next) {
        onApply({
          note: { note: values.note, toDecide: values.mode === 'toDecide' },
          value: next,
        });
      }
    },
  });
  const mode = useStore(form.store, (state) => state.values.mode);
  const enforcement = useStore(form.store, (state) => state.values.enforcement);
  const modeLabel = {
    limit: t('Pages.Licenses.Matrix.Editor.limitMode'),
    notIncluded: t('Pages.Licenses.Matrix.Cell.notIncluded'),
    toDecide: t('Pages.Licenses.Matrix.Cell.toDecide'),
    unlimited: t('Pages.Licenses.Matrix.Cell.unlimited'),
  } satisfies Record<Mode, string>;
  const enforcementLabel = {
    hard: t('Pages.Licenses.Matrix.Editor.hard'),
    soft: t('Pages.Licenses.Matrix.Editor.soft'),
  } satisfies Record<Enforcement, string>;

  function renderLimitFields() {
    if (mode !== 'limit') return null;

    return (
      <>
        <form.AppField name="limit">
          {(field) => (
            <field.TextField
              inputMode="numeric"
              label={t('Pages.Licenses.Matrix.Editor.limit')}
              required
            />
          )}
        </form.AppField>
        <form.Field name="enforcement">
          {(field) => (
            <LicenseMatrixChoiceField
              ariaLabel={t('Pages.Licenses.Matrix.Editor.atLimit')}
              items={ENFORCEMENTS}
              labels={enforcementLabel}
              onChange={field.handleChange}
              value={field.state.value}
            />
          )}
        </form.Field>
        {enforcement === 'soft' ? (
          <form.AppField name="overagePercent">
            {(field) => (
              <field.TextField
                inputMode="numeric"
                label={t('Pages.Licenses.Matrix.Editor.overage')}
                required
              />
            )}
          </form.AppField>
        ) : null}
      </>
    );
  }

  const noteField = useMatrixNoteFieldProps(name);

  function renderNote() {
    return (
      <form.AppField name="note">
        {(field) => <field.CountedTextAreaField {...noteField} />}
      </form.AppField>
    );
  }

  return (
    <form
      aria-label={t('Pages.Licenses.Matrix.Editor.title', { name })}
      className="flex flex-col gap-3"
      onSubmit={createFormSubmitHandler(form.handleSubmit)}
    >
      <form.AppForm>
        <form.Field name="mode">
          {(field) => (
            <LicenseMatrixChoiceField
              ariaLabel={t('Pages.Licenses.Matrix.Editor.mode', { name })}
              items={canDecide ? [...MODES, 'toDecide'] : MODES}
              labels={modeLabel}
              onChange={field.handleChange}
              value={field.state.value}
            />
          )}
        </form.Field>
        {renderLimitFields()}
        {renderNote()}
        <LicenseMatrixEditorFooter onCancel={onCancel} onRevert={onRevert}>
          <form.SubmitButton label={t('Common.apply')} size="sm" />
        </LicenseMatrixEditorFooter>
      </form.AppForm>
    </form>
  );
}
