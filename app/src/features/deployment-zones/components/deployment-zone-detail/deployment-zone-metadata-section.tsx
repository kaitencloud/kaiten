import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { DeploymentZone } from '@/api-client';
import { metadataFieldsActiveQueryOptions } from '@/domains/metadata-fields';
import { DetailCard } from '@/functionals/detail-card';
import {
  buildFormFieldsFromSchema,
  type MetadataFieldDescriptor,
  partitionMetadata,
  renderMetadataValue,
} from '@/functionals/metadata-fields';
import { TableJsonDialog } from '@/functionals/table';
import type { SaveDeploymentZoneFields } from '../../hooks/use-save-deployment-zone-fields';
import { sanitizeTypedMetadataValue } from '../deployment-zones/deployment-zone-metadata-fields';
import {
  DeploymentZoneMetadataField,
  DeploymentZoneRawMetadataField,
} from './deployment-zone-metadata-fields';

const EMPTY_FIELDS: MetadataFieldDescriptor[] = [];

type DeploymentZoneMetadataSectionProps = {
  deploymentZone: DeploymentZone;
  onSaveFields: SaveDeploymentZoneFields;
  disabled: boolean;
};

type TypedMetadataProps = DeploymentZoneMetadataSectionProps & {
  metadataFields: MetadataFieldDescriptor[];
};

/**
 * One row per declared field, each saved alone. The update replaces the
 * metadata as a whole and refuses a key no active field declares: it sends the
 * values of the active fields with the one change, as the creation form does,
 * and the API keeps the values of archived fields itself.
 */
function TypedZoneMetadata({
  deploymentZone,
  onSaveFields,
  disabled,
  metadataFields,
}: TypedMetadataProps) {
  const { t } = useTranslation();
  const formFields = useMemo(
    () => buildFormFieldsFromSchema(metadataFields),
    [metadataFields],
  );
  const { knownActive, archivedLeftovers, unknown } = partitionMetadata(
    deploymentZone.metadata,
    metadataFields,
  );
  const extras = { ...archivedLeftovers, ...unknown };

  const saveField = (key: string, value: unknown) =>
    onSaveFields({
      metadata: sanitizeTypedMetadataValue(
        { ...knownActive, [key]: value },
        metadataFields,
      ),
    });

  function renderFieldRow(field: MetadataFieldDescriptor) {
    const formField = formFields.find(
      (candidate) => candidate.key === field.key,
    );

    return (
      <DetailCard.Row
        key={field.id}
        align="start"
        label={field.label}
        value={
          formField ? (
            <DeploymentZoneMetadataField
              descriptor={field}
              formField={formField}
              value={knownActive[field.key]}
              onSave={saveField}
              disabled={disabled}
            />
          ) : (
            // A type the form cannot draw is shown and left as it is.
            renderMetadataValue(field, knownActive[field.key])
          )
        }
      />
    );
  }

  return (
    <DetailCard.Rows>
      {metadataFields.map(renderFieldRow)}
      {Object.keys(extras).length > 0 ? (
        <DetailCard.Row
          label={t('Features.Releases.ExtraMetadata.title')}
          value={
            <TableJsonDialog
              title={t('Features.Releases.ExtraMetadata.title')}
              description={t('Features.Releases.ExtraMetadata.description')}
              triggerAriaLabel={t('Features.Releases.ExtraMetadata.title')}
              value={extras}
            />
          }
        />
      ) : null}
    </DetailCard.Rows>
  );
}

/**
 * The metadata of the zone, edited in place as the creation form edits it: a
 * typed input per active metadata field when the organization declared some,
 * the raw JSON object otherwise. The fields are read without suspense: a
 * failed or refused read reads as "no field declared".
 */
export function DeploymentZoneMetadataSection({
  deploymentZone,
  onSaveFields,
  disabled,
}: DeploymentZoneMetadataSectionProps) {
  const { t } = useTranslation();
  const { data, isPending } = useQuery(
    metadataFieldsActiveQueryOptions('DEPLOYMENT_ZONE'),
  );
  const metadataFields = data ?? EMPTY_FIELDS;

  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        {t('Pages.Releases.DeploymentZones.Detail.Overview.features.title')}
      </p>
      {metadataFields.length > 0 ? (
        <TypedZoneMetadata
          deploymentZone={deploymentZone}
          onSaveFields={onSaveFields}
          disabled={disabled}
          metadataFields={metadataFields}
        />
      ) : (
        // Outside a row: the block shows its pencil when it is hovered.
        <div className="group/detail-row">
          <DeploymentZoneRawMetadataField
            metadata={deploymentZone.metadata}
            // While the fields are read, what an edit should look like is not known.
            disabled={disabled || isPending}
            onSave={(metadata) => onSaveFields({ metadata })}
          />
        </div>
      )}
    </div>
  );
}
