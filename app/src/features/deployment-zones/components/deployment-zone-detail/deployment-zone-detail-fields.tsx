import { Badge } from '@/components/ui/badge';
import { useQuery } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import type { DeploymentZone } from '@/api-client';
import { getZoneTypeSuggestions } from '@/domains/release-management';
import { InlineSelect, InlineText } from '@/functionals/inline-edit';
import type { SaveDeploymentZoneFields } from '../../hooks/use-save-deployment-zone-fields';
import { deploymentZonesQueryOptions } from '../../queries';
import { deploymentZoneFormSchema } from '../../schemas/deployment-zone.schema';
import {
  formatZoneType,
  getZoneTypeBadgeVariant,
} from '../../utils/deployment-zone-helpers';

export type DeploymentZoneFieldProps = {
  deploymentZone: DeploymentZone;
  onSaveFields: SaveDeploymentZoneFields;
  disabled: boolean;
};

const INLINE_EDIT = 'Pages.Releases.DeploymentZones.Detail.inlineEdit';

// The rules of the creation form, so that both accept the same values.
function validateName(t: TFunction, name: string) {
  return deploymentZoneFormSchema.shape.name.safeParse(name).success
    ? null
    : t(`${INLINE_EDIT}.nameRequired`);
}

function validateDescription(t: TFunction, description: string) {
  return deploymentZoneFormSchema.shape.description.safeParse(description)
    .success
    ? null
    : t(`${INLINE_EDIT}.descriptionRequired`);
}

function renderName(name: string) {
  return name;
}

export function DeploymentZoneNameField({
  deploymentZone,
  onSaveFields,
  disabled,
}: DeploymentZoneFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineText
      disabled={disabled}
      label={t(`${INLINE_EDIT}.editName`)}
      fieldLabel={t('Features.Releases.Table.Columns.name')}
      value={deploymentZone.name}
      renderValue={renderName}
      validate={(name) => validateName(t, name)}
      onSave={(name) => onSaveFields({ name })}
    />
  );
}

function ZoneTypeBadge({ type }: { type: string }) {
  const { t } = useTranslation();

  return (
    <Badge variant={getZoneTypeBadgeVariant(type)}>
      {formatZoneType(type, t)}
    </Badge>
  );
}

function renderZoneType(type: string | null | undefined) {
  return <ZoneTypeBadge type={type ?? ''} />;
}

function getTypeValue(type: string) {
  return type;
}

/**
 * The type is free-form: the editor suggests the three classes the console
 * knows and every type the organization already uses, and accepts a new one,
 * as the creation form does. Not awaited: without the list the three classes
 * are still offered.
 */
export function DeploymentZoneTypeField({
  deploymentZone,
  onSaveFields,
  disabled,
}: DeploymentZoneFieldProps) {
  const { t } = useTranslation();
  const { data: zones } = useQuery(deploymentZonesQueryOptions);
  const suggestions = getZoneTypeSuggestions([
    ...(zones?.items ?? []).map((zone) => zone.type),
    deploymentZone.type,
  ]);

  return (
    <InlineSelect
      allowCustomValue
      disabled={disabled}
      variant="bare"
      label={t(`${INLINE_EDIT}.editType`)}
      fieldLabel={t('Features.Releases.Table.Columns.type')}
      searchPlaceholder={t('Features.Releases.Form.searchType')}
      value={deploymentZone.type}
      options={suggestions}
      getOptionValue={getTypeValue}
      getOptionLabel={(type) => formatZoneType(type, t)}
      renderValue={renderZoneType}
      onSave={(type) => onSaveFields({ type })}
    />
  );
}

function DescriptionValue({ description }: { description: string }) {
  const { t } = useTranslation();

  return (
    <span className="font-normal text-muted-foreground">
      {description ||
        t('Pages.Releases.DeploymentZones.Detail.fallback.noDescription')}
    </span>
  );
}

function renderDescription(description: string) {
  return <DescriptionValue description={description} />;
}

/** The description is required, as on the creation form. */
export function DeploymentZoneDescriptionField({
  deploymentZone,
  onSaveFields,
  disabled,
}: DeploymentZoneFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineText
      multiline
      disabled={disabled}
      label={t(`${INLINE_EDIT}.editDescription`)}
      fieldLabel={t('Features.Releases.Table.Columns.description')}
      placeholder={t('Features.Releases.Form.zoneDescriptionPlaceholder')}
      value={deploymentZone.description ?? ''}
      renderValue={renderDescription}
      validate={(description) => validateDescription(t, description)}
      onSave={(description) => onSaveFields({ description })}
    />
  );
}
