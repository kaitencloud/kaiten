import { useStore } from '@tanstack/react-form';
import { useTranslation } from 'react-i18next';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { createFormSubmitHandler, useAppForm } from '@/hooks/form';
import { matrixNumberEditorSchema } from '../../schemas/license-matrix-editor.schema';
import {
  type MatrixEditValue,
  type NumberEditorValues,
  numberEditorValues,
  parseNumberEditor,
} from '../../utils/license-matrix-edit.utils';
import { LicenseMatrixEditorFooter } from './license-matrix-editor-footer';

export type LicenseMatrixEditorProps = {
  /** The entitlement's name, which the editor's controls are named after. */
  name: string;
  onApply: (value: MatrixEditValue) => void;
  onCancel: () => void;
  onRevert?: () => void;
  /** The value the cell shows: the unsaved one when it is changed. */
  value: MatrixEditValue;
};

type Mode = NumberEditorValues['mode'];
type Enforcement = NumberEditorValues['enforcement'];

const MODES: Mode[] = ['notIncluded', 'limit', 'unlimited'];
const ENFORCEMENTS: Enforcement[] = ['hard', 'soft'];

/**
 * The editor of a `NUMBER` or `NUMBER_AI_CREDIT` cell: not included, a limit
 * or unlimited, and at the limit, hard or soft with the overage it allows.
 */
export function LicenseMatrixNumberEditor({
  name,
  onApply,
  onCancel,
  onRevert,
  perResource,
  value,
}: LicenseMatrixEditorProps & { perResource: boolean }) {
  const { t } = useTranslation();
  const form = useAppForm({
    defaultValues: numberEditorValues(value),
    validators: { onChange: matrixNumberEditorSchema },
    onSubmit: ({ value: values }) => {
      const next = parseNumberEditor(values, perResource);
      if (next) onApply(next);
    },
  });
  const mode = useStore(form.store, (state) => state.values.mode);
  const enforcement = useStore(form.store, (state) => state.values.enforcement);
  const modeLabel = {
    limit: t('Pages.Licenses.Matrix.Editor.limitMode'),
    notIncluded: t('Pages.Licenses.Matrix.Cell.notIncluded'),
    unlimited: t('Pages.Licenses.Matrix.Cell.unlimited'),
  } satisfies Record<Mode, string>;
  const enforcementLabel = {
    hard: t('Pages.Licenses.Matrix.Editor.hard'),
    soft: t('Pages.Licenses.Matrix.Editor.soft'),
  } satisfies Record<Enforcement, string>;

  function renderMode(item: Mode) {
    return (
      <ToggleGroupItem className="flex-1" key={item} value={item}>
        {modeLabel[item]}
      </ToggleGroupItem>
    );
  }

  function renderEnforcement(item: Enforcement) {
    return (
      <ToggleGroupItem className="flex-1" key={item} value={item}>
        {enforcementLabel[item]}
      </ToggleGroupItem>
    );
  }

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
            <ToggleGroup
              aria-label={t('Pages.Licenses.Matrix.Editor.atLimit')}
              className="w-full"
              onValueChange={(next) => {
                const picked = ENFORCEMENTS.find((item) => item === next[0]);
                if (picked) field.handleChange(picked);
              }}
              size="sm"
              value={[field.state.value]}
              variant="outline"
            >
              {ENFORCEMENTS.map(renderEnforcement)}
            </ToggleGroup>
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

  return (
    <form
      aria-label={t('Pages.Licenses.Matrix.Editor.title', { name })}
      className="flex flex-col gap-3"
      onSubmit={createFormSubmitHandler(form.handleSubmit)}
    >
      <form.AppForm>
        <form.Field name="mode">
          {(field) => (
            <ToggleGroup
              aria-label={t('Pages.Licenses.Matrix.Editor.mode', { name })}
              className="w-full"
              onValueChange={(next) => {
                const picked = MODES.find((item) => item === next[0]);
                if (picked) field.handleChange(picked);
              }}
              size="sm"
              value={[field.state.value]}
              variant="outline"
            >
              {MODES.map(renderMode)}
            </ToggleGroup>
          )}
        </form.Field>
        {renderLimitFields()}
        <LicenseMatrixEditorFooter onCancel={onCancel} onRevert={onRevert}>
          <form.SubmitButton label={t('Common.apply')} size="sm" />
        </LicenseMatrixEditorFooter>
      </form.AppForm>
    </form>
  );
}
