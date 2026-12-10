import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import type { FeatureFlag } from '@/api-client';
import { Badge } from '@/components/ui/badge';
import { InlineSelect, InlineText } from '@/functionals/inline-edit';
import type { SaveFeatureFlagFields } from '../../hooks/use-save-feature-flag-fields';
import { featureFlagFormSchema } from '../../schemas/feature-flag.schema';

export type FeatureFlagFieldProps = {
  featureFlag: FeatureFlag;
  onSaveFields: SaveFeatureFlagFields;
};

function renderText(value: string) {
  return value;
}

// The rule of the creation form, so that both accept the same names.
function validateName(t: TFunction, name: string) {
  return featureFlagFormSchema.shape.name.safeParse(name).success
    ? null
    : t('Pages.FeatureFlags.Mutation.Form.SubmitBlockers.Reasons.nameRequired');
}

export function FeatureFlagNameField({
  featureFlag,
  onSaveFields,
}: FeatureFlagFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineText
      label={t('Pages.FeatureFlags.Detail.editName')}
      fieldLabel={t('Pages.FeatureFlags.Detail.Overview.general.fields.name')}
      value={featureFlag.name}
      renderValue={renderText}
      validate={(name) => validateName(t, name)}
      onSave={(name) => onSaveFields({ name })}
    />
  );
}

function DescriptionValue({ description }: { description: string }) {
  const { t } = useTranslation();

  return description ? (
    <span className="line-clamp-3 font-normal text-muted-foreground">
      {description}
    </span>
  ) : (
    <span className="font-normal text-muted-foreground/70">
      {t('Pages.FeatureFlags.Detail.fallback.noDescription')}
    </span>
  );
}

function renderDescription(description: string) {
  return <DescriptionValue description={description} />;
}

/** An emptied description is none: the API takes `null` for it. */
export function FeatureFlagDescriptionField({
  featureFlag,
  onSaveFields,
}: FeatureFlagFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineText
      multiline
      label={t('Pages.FeatureFlags.Detail.inlineEdit.editDescription')}
      fieldLabel={t(
        'Pages.FeatureFlags.Detail.Overview.general.fields.description',
      )}
      placeholder={t(
        'Pages.FeatureFlags.Mutation.Form.Step1.Placeholders.description',
      )}
      value={featureFlag.description ?? ''}
      renderValue={renderDescription}
      onSave={(description) =>
        onSaveFields({ description: description || null })
      }
    />
  );
}

const STATUS_OPTIONS = ['enabled', 'disabled'] as const;

type FeatureFlagStatus = (typeof STATUS_OPTIONS)[number];

const STATUS_LABEL_KEYS = {
  enabled: 'Pages.FeatureFlags.Detail.enabled',
  disabled: 'Pages.FeatureFlags.Detail.disabled',
} as const satisfies Record<FeatureFlagStatus, string>;

function getStatusValue(status: FeatureFlagStatus) {
  return status;
}

function StatusBadge({ status }: { status: FeatureFlagStatus }) {
  const { t } = useTranslation();

  return (
    <Badge variant={status === 'enabled' ? 'success' : 'secondary'}>
      {t(STATUS_LABEL_KEYS[status])}
    </Badge>
  );
}

function renderStatus(status: string | null | undefined) {
  return <StatusBadge status={status === 'enabled' ? 'enabled' : 'disabled'} />;
}

function renderStatusOption(status: FeatureFlagStatus) {
  return <StatusBadge status={status} />;
}

/**
 * Whether the flag is on, for every evaluation at once: saved at the first
 * click, and put back from the toast that confirms it.
 */
export function FeatureFlagStatusField({
  featureFlag,
  onSaveFields,
}: FeatureFlagFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineSelect
      variant="bare"
      label={t('Pages.FeatureFlags.Detail.inlineEdit.editStatus')}
      fieldLabel={t(
        'Pages.FeatureFlags.Detail.Overview.general.fields.enabled',
      )}
      hint={t('Pages.FeatureFlags.Card.confirmToggleDescription')}
      value={featureFlag.enabled ? 'enabled' : 'disabled'}
      options={STATUS_OPTIONS}
      getOptionValue={getStatusValue}
      getOptionLabel={(status) => t(STATUS_LABEL_KEYS[status])}
      renderOption={renderStatusOption}
      renderValue={renderStatus}
      onSave={(status) => onSaveFields({ enabled: status === 'enabled' })}
    />
  );
}
