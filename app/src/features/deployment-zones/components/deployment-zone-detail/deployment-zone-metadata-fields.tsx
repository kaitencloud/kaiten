import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  InlineEditFooter,
  InlineEditPopover,
  InlineText,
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

const INLINE_EDIT = 'Pages.Releases.DeploymentZones.Detail.inlineEdit';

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
  // Strict, as the writes of a zone are: the field's schema is enforced whole.
  const errors = validateDynamicForm([formField], draft, 'strict');
  const isValid = Object.keys(errors).length === 0;
  // An emptied field is left out of the metadata the zone keeps.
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

type DeploymentZoneMetadataFieldProps = {
  descriptor: MetadataFieldDescriptor;
  formField: MetadataFormField;
  value: unknown;
  /** Saves one declared value; `null` takes the key away. */
  onSave: (key: string, value: unknown) => Promise<void>;
  disabled: boolean;
};

/** A declared metadata value of the zone, edited in place. */
export function DeploymentZoneMetadataField({
  descriptor,
  formField,
  value,
  onSave,
  disabled,
}: DeploymentZoneMetadataFieldProps) {
  const { t } = useTranslation();

  function renderValue(shown: unknown) {
    return renderMetadataValue(descriptor, shown);
  }

  return (
    <InlineEditPopover<unknown>
      disabled={disabled}
      label={t(`${INLINE_EDIT}.editMetadataField`, {
        field: descriptor.label,
      })}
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

const isMetadataObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The metadata as the raw editor shows it: indented JSON, or nothing. */
export const metadataToJson = (
  metadata: Record<string, unknown> | null | undefined,
) =>
  metadata && Object.keys(metadata).length > 0
    ? JSON.stringify(metadata, null, 2)
    : '';

/** What the raw editor saves: an empty text clears the metadata. */
export const jsonToMetadata = (json: string): Record<string, unknown> =>
  json.trim() === '' ? {} : (JSON.parse(json) as Record<string, unknown>);

function parsesAsMetadata(json: string) {
  if (json.trim() === '') {
    return true;
  }
  try {
    return isMetadataObject(JSON.parse(json));
  } catch {
    return false;
  }
}

function RawMetadataValue({ json }: { json: string }) {
  const { t } = useTranslation();

  return json ? (
    <pre className="max-h-56 overflow-auto rounded-md bg-muted p-3 text-xs">
      {json}
    </pre>
  ) : (
    <span className="text-sm text-muted-foreground">
      {t('Pages.Releases.DeploymentZones.Detail.Overview.features.empty')}
    </span>
  );
}

function renderRawMetadata(json: string) {
  return <RawMetadataValue json={json} />;
}

type DeploymentZoneRawMetadataFieldProps = {
  metadata: Record<string, unknown> | null | undefined;
  onSave: (metadata: Record<string, unknown>) => Promise<void>;
  disabled: boolean;
};

/**
 * The metadata as a JSON object, for an organization that declared no metadata
 * field: the raw editor of the creation form, in place. The pencil is the
 * trigger, so that the block of JSON is not drawn inside a button.
 */
export function DeploymentZoneRawMetadataField({
  metadata,
  onSave,
  disabled,
}: DeploymentZoneRawMetadataFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineText
      multiline
      disabled={disabled}
      variant="icon"
      iconPosition="end"
      className="w-full"
      label={t(`${INLINE_EDIT}.editMetadata`)}
      fieldLabel={t('Features.Releases.Form.metadata')}
      placeholder='{"region": "eu-west-1", "cluster": "prod"}'
      value={metadataToJson(metadata)}
      renderValue={renderRawMetadata}
      validate={(json) =>
        parsesAsMetadata(json) ? null : t('Features.Releases.Form.invalidJson')
      }
      onSave={(json) => onSave(jsonToMetadata(json))}
    />
  );
}
