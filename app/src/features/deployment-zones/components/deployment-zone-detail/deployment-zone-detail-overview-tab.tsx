import { buttonVariants } from '@/components/ui/button';
import { Link } from '@tanstack/react-router';
import { ExternalLink } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Release } from '@/api-client';
import { useCanPerform } from '@/domains/billing';
import { DetailCard } from '@/functionals/detail-card';
import { formatDetailDateTime, getAuditDisplayName } from '@/lib/detail';
import { cn } from '@/lib/utils';
import { useSaveDeploymentZoneFields } from '../../hooks/use-save-deployment-zone-fields';
import { useDeploymentZoneDetailContext } from './deployment-zone-detail-context';
import {
  DeploymentZoneDescriptionField,
  type DeploymentZoneFieldProps,
  DeploymentZoneNameField,
  DeploymentZoneTypeField,
} from './deployment-zone-detail-fields';
import { DeploymentZoneMetadataSection } from './deployment-zone-metadata-section';

const OVERVIEW = 'Pages.Releases.DeploymentZones.Detail.Overview';

function DeploymentZoneDetailLink({
  children,
  releaseSlug,
}: {
  children: string;
  releaseSlug: string;
}) {
  return (
    <Link
      to="/releases/$releaseSlug"
      params={{ releaseSlug }}
      className={cn(
        buttonVariants({ size: 'sm', variant: 'link' }),
        'h-auto gap-1 px-0 font-medium',
      )}
    >
      <span>{children}</span>
      <ExternalLink className="size-3.5" />
    </Link>
  );
}

type AuditStampProps = {
  actorName: string;
  align?: 'left' | 'right';
  label: string;
  value: string;
};

function AuditStamp({
  actorName,
  align = 'left',
  label,
  value,
}: AuditStampProps) {
  const { t } = useTranslation();

  return (
    <div className={align === 'right' ? 'space-y-1 text-right' : 'space-y-1'}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-sm">{value}</p>
      {actorName ? (
        <p className="text-xs text-muted-foreground">
          {t(`${OVERVIEW}.general.audit.by`)} {actorName}
        </p>
      ) : null}
    </div>
  );
}

function IdentifierValue({ children }: { children: string }) {
  return (
    <code className="inline-flex rounded bg-muted px-2 py-1 font-mono text-xs">
      {children}
    </code>
  );
}

// The name, the type and the description are edited in place; the slug and the
// id identify the zone and stay as they are.
function GeneralInformationCard(fieldProps: DeploymentZoneFieldProps) {
  const { i18n, t } = useTranslation();
  const locale = i18n.resolvedLanguage ?? 'en-US';
  const { deploymentZone } = fieldProps;

  return (
    <DetailCard className="lg:col-span-2">
      <DetailCard.Header>
        <DetailCard.Title>{t(`${OVERVIEW}.general.title`)}</DetailCard.Title>
        <DetailCard.Description>
          {t(`${OVERVIEW}.general.description`)}
        </DetailCard.Description>
      </DetailCard.Header>
      <DetailCard.Content>
        <DetailCard.Rows>
          <DetailCard.Row
            label={t('Features.Releases.Table.Columns.name')}
            value={<DeploymentZoneNameField {...fieldProps} />}
          />
          <DetailCard.Row
            label={t('Features.Releases.Table.Columns.type')}
            value={<DeploymentZoneTypeField {...fieldProps} />}
          />
          <DetailCard.Row
            label={t(`${OVERVIEW}.general.fields.slug`)}
            value={
              <IdentifierValue>{deploymentZone.slug ?? '—'}</IdentifierValue>
            }
          />
          <DetailCard.Row
            label={t(`${OVERVIEW}.general.fields.id`)}
            value={<IdentifierValue>{deploymentZone.id}</IdentifierValue>}
          />
          <DetailCard.Row
            align="start"
            label={t('Features.Releases.Table.Columns.description')}
            value={<DeploymentZoneDescriptionField {...fieldProps} />}
            valueClassName="max-w-xl"
          />
        </DetailCard.Rows>

        <DetailCard.Divider />

        <div className="flex items-start justify-between gap-4">
          <AuditStamp
            actorName={getAuditDisplayName({ actor: deploymentZone.createdBy })}
            label={t(`${OVERVIEW}.general.audit.createdAt`)}
            value={formatDetailDateTime(deploymentZone.createdAt, locale)}
          />
          <AuditStamp
            actorName={getAuditDisplayName({ actor: deploymentZone.updatedBy })}
            align="right"
            label={t(`${OVERVIEW}.general.audit.updatedAt`)}
            value={formatDetailDateTime(deploymentZone.updatedAt, locale)}
          />
        </div>
      </DetailCard.Content>
    </DetailCard>
  );
}

type CurrentReleaseCardProps = DeploymentZoneFieldProps & {
  currentRelease: Release | null;
};

// The release changes through a deployment only; the metadata below it is
// edited in place.
function CurrentReleaseCard({
  currentRelease,
  ...fieldProps
}: CurrentReleaseCardProps) {
  const { t } = useTranslation();

  return (
    <DetailCard>
      <DetailCard.Header>
        <DetailCard.Title>{t(`${OVERVIEW}.release.title`)}</DetailCard.Title>
        <DetailCard.Description>
          {t(`${OVERVIEW}.release.description`)}
        </DetailCard.Description>
      </DetailCard.Header>
      <DetailCard.Content>
        {currentRelease ? (
          <DetailCard.Rows>
            <DetailCard.Row
              label={t('Features.Releases.Table.Columns.release')}
              value={
                currentRelease.slug ? (
                  <DeploymentZoneDetailLink releaseSlug={currentRelease.slug}>
                    {currentRelease.version}
                  </DeploymentZoneDetailLink>
                ) : (
                  currentRelease.version
                )
              }
            />
          </DetailCard.Rows>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t('Features.Releases.Table.notDeployed')}
          </p>
        )}

        <DetailCard.Divider />

        <DeploymentZoneMetadataSection {...fieldProps} />
      </DetailCard.Content>
    </DetailCard>
  );
}

/**
 * The Overview of a zone is where it is edited: each field is changed where it
 * is shown and saved on its own. A session that may not update zones reads
 * the values as plain text.
 */
export function DeploymentZoneDetailOverviewTab() {
  const { currentRelease, deploymentZone } = useDeploymentZoneDetailContext();
  const onSaveFields = useSaveDeploymentZoneFields(deploymentZone);
  const readOnly = !useCanPerform('deploymentZone.update');
  const fieldProps: DeploymentZoneFieldProps = {
    deploymentZone,
    onSaveFields,
    disabled: readOnly,
  };

  return (
    <div className="grid items-start gap-4 lg:grid-cols-3">
      <GeneralInformationCard {...fieldProps} />
      <CurrentReleaseCard currentRelease={currentRelease} {...fieldProps} />
    </div>
  );
}
