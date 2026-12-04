import { useStore } from '@tanstack/react-form';
import { useTranslation } from 'react-i18next';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { CodeEditor } from '@/functionals/code-editor';
import { createFormSubmitHandler, useAppForm } from '@/hooks/form';
import { matrixConfigEditorSchema } from '../../schemas/license-matrix-editor.schema';
import {
  type ConfigEditorValues,
  configEditorValues,
  parseConfigEditor,
} from '../../utils/license-matrix-edit.utils';
import { LicenseMatrixEditorFooter } from './license-matrix-editor-footer';
import type { LicenseMatrixEditorProps } from './license-matrix-number-editor';

type Mode = ConfigEditorValues['mode'];

const MODES: Mode[] = ['notIncluded', 'config'];

/**
 * The editor of a `CONFIG` cell: not included, or a JSON object, written in
 * the console's code editor. Text that is not a JSON object is refused here.
 */
export function LicenseMatrixConfigEditor({
  name,
  onApply,
  onCancel,
  onRevert,
  value,
}: LicenseMatrixEditorProps) {
  const { t } = useTranslation();
  const form = useAppForm({
    defaultValues: configEditorValues(value),
    validators: { onChange: matrixConfigEditorSchema },
    onSubmit: ({ value: values }) => {
      const next = parseConfigEditor(values);
      if (next) onApply(next);
    },
  });
  const mode = useStore(form.store, (state) => state.values.mode);
  const modeLabel = {
    config: t('Pages.Licenses.Matrix.Editor.configMode'),
    notIncluded: t('Pages.Licenses.Matrix.Cell.notIncluded'),
  } satisfies Record<Mode, string>;

  function renderMode(item: Mode) {
    return (
      <ToggleGroupItem className="flex-1" key={item} value={item}>
        {modeLabel[item]}
      </ToggleGroupItem>
    );
  }

  function renderText() {
    if (mode !== 'config') return null;

    return (
      <form.Field name="text">
        {(field) => (
          <div className="flex flex-col gap-1.5">
            <CodeEditor
              className="text-xs"
              height="12rem"
              language="json"
              onChange={(next) => field.handleChange(next ?? '')}
              options={{
                ariaLabel: t('Pages.Licenses.Matrix.Editor.config', { name }),
                lineNumbers: 'off',
                tabSize: 2,
                wordWrap: 'on',
              }}
              value={field.state.value}
            />
            {field.state.meta.errors.length > 0 ? (
              <p
                className="text-[0.8rem] font-medium text-destructive-subtle-foreground"
                role="alert"
              >
                {t(String(field.state.meta.errors[0]?.message ?? ''))}
              </p>
            ) : null}
          </div>
        )}
      </form.Field>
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
        {renderText()}
        <LicenseMatrixEditorFooter onCancel={onCancel} onRevert={onRevert}>
          <form.SubmitButton label={t('Common.apply')} size="sm" />
        </LicenseMatrixEditorFooter>
      </form.AppForm>
    </form>
  );
}
