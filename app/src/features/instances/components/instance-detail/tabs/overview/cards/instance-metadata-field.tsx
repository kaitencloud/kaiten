import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  InlineEditFooter,
  InlineEditPopover,
  useCommitOnDismiss,
} from '@/functionals/inline-edit';
import {
  DynamicForm,
  type DynamicFormValue,
  type MetadataFieldDescriptor,
  type MetadataFormField,
  renderMetadataValue,
  validateDynamicForm,
} from '@/functionals/metadata-fields';
import { isSameField } from '@/lib/api/fresh-write';

type MetadataValueEditorProps = {
  formField: MetadataFormField;
  initialValue: unknown;
  onCommit: (value: unknown) => void;
  onCancel: () => void;
  setDismissHandler: (handler: (() => void) | null) => void;
};

/** One declared field, drawn by `DynamicForm` from its JSON Schema. */
function MetadataValueEditor({
  formField,
  initialValue,
  onCommit,
  onCancel,
  setDismissHandler,
}: MetadataValueEditorProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<DynamicFormValue>({
    [formField.key]: initialValue,
  });
  // Tolerant, as the resource is: only the field's own schema is enforced.
  const errors = validateDynamicForm([formField], draft, 'tolerant');
  const isValid = Object.keys(errors).length === 0;
  // An emptied field is sent as `null`, which takes the key away.
  const next = draft[formField.key] ?? null;
  const canCommit = isValid && !isSameField(next, initialValue);

  useCommitOnDismiss({ setDismissHandler, draft: next, canCommit, onCommit });

  return (
    <div className="flex flex-col gap-3">
      <DynamicForm
        fields={[formField]}
        value={draft}
        onChange={setDraft}
        errors={errors}
      />
      <InlineEditFooter
        submitLabel={t('Common.save')}
        canSubmit={canCommit}
        onSubmit={() => onCommit(next)}
        onCancel={onCancel}
      />
    </div>
  );
}

type InstanceMetadataFieldProps = {
  descriptor: MetadataFieldDescriptor;
  formField: MetadataFormField;
  value: unknown;
  onSave: (key: string, value: unknown) => Promise<void>;
  disabled: boolean;
};

/**
 * A metadata value of the instance, edited in place. It is saved alone: the
 * PATCH merges the keys it sends, so the keys the instance reports itself and
 * the other fields are left as they are.
 */
export function InstanceMetadataField({
  descriptor,
  formField,
  value,
  onSave,
  disabled,
}: InstanceMetadataFieldProps) {
  const { t } = useTranslation();

  function renderValue(shown: unknown) {
    return renderMetadataValue(descriptor, shown);
  }

  return (
    <InlineEditPopover<unknown>
      disabled={disabled}
      label={t(
        'Pages.Customers.Instances.Detail.inlineEdit.editMetadataField',
        {
          field: descriptor.label,
        },
      )}
      fieldLabel={descriptor.label}
      value={value}
      isEqual={isSameField}
      renderValue={renderValue}
      onSave={(next) => onSave(descriptor.key, next ?? null)}
      contentClassName="w-80"
    >
      {({ value: initialValue, commit, cancel, setDismissHandler }) => (
        <MetadataValueEditor
          formField={formField}
          initialValue={initialValue}
          onCommit={commit}
          onCancel={cancel}
          setDismissHandler={setDismissHandler}
        />
      )}
    </InlineEditPopover>
  );
}
