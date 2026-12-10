import { useTranslation } from 'react-i18next';
import type { Entitlement } from '@/api-client';
import { useCanPerform } from '@/domains/billing';
import { DetailCard } from '@/functionals/detail-card';
import { formatDetailDateTime } from '@/lib/detail';
import { useSaveEntitlementFields } from '../../hooks/use-save-entitlement-fields';
import { AggregationMethodDisplay } from '../display/aggregation-method-display';
import { EntitlementTypeDisplay } from '../display/entitlement-type-display';
import {
  EntitlementDescriptionField,
  EntitlementDisplayOrderField,
  type EntitlementFieldProps,
  EntitlementNameField,
} from './entitlement-detail-fields';
import {
  LimitScopeRow,
  ResetPeriodRows,
  UnitRows,
  UsageSourceRow,
  UserFacingRow,
  WarningThresholdRow,
} from './entitlement-detail-metadata-rows';
import { EntitlementGroupsField } from './entitlement-groups-field';
import { getEntitlementAuditMetadata } from './entitlement-detail-overview.helpers';
import type { EntitlementAuditFields } from './entitlement-detail-overview.types';

type EntitlementDetailGeneralCardProps = {
  entitlement: Entitlement;
  entitlementAudit: EntitlementAuditFields;
  locale: string;
};

// What the creation form set, edited in place: the name, the description, the
// groups, the user-facing flag, the display order, the units, the threshold of a
// credit pool and the cadence of a lifetime counter. The type, the usage source,
// the aggregation and what the limit applies to are fixed at creation.
function EntitlementGeneralCardRows({
  locale,
  ...fieldProps
}: EntitlementFieldProps & { locale: string }) {
  const { t } = useTranslation();
  const { entitlement } = fieldProps;

  return (
    <DetailCard.Rows>
      <DetailCard.Row
        label={t('Pages.Entitlements.Detail.Overview.general.fields.name')}
        value={<EntitlementNameField {...fieldProps} />}
      />
      <DetailCard.Row
        label={t('Pages.Entitlements.Detail.Overview.general.fields.type')}
        value={
          <EntitlementTypeDisplay
            entitlementType={entitlement.type ?? 'BOOLEAN'}
          />
        }
      />
      <UsageSourceRow entitlement={entitlement} />
      <DetailCard.Row
        label={t(
          'Pages.Entitlements.Detail.Overview.general.fields.aggregationMethod',
        )}
        value={
          <AggregationMethodDisplay
            aggregationMethod={entitlement.aggregationMethod}
          />
        }
      />
      <LimitScopeRow entitlement={entitlement} />
      <ResetPeriodRows {...fieldProps} />
      <WarningThresholdRow {...fieldProps} />
      <UnitRows {...fieldProps} locale={locale} />
      <UserFacingRow {...fieldProps} />
      <DetailCard.Row
        label={t('Pages.Entitlements.Mutation.Form.Labels.displayOrder')}
        value={<EntitlementDisplayOrderField {...fieldProps} />}
      />
      <DetailCard.Row
        align="start"
        label={t('Pages.Entitlements.Detail.Overview.general.fields.groups')}
        value={<EntitlementGroupsField {...fieldProps} />}
        valueClassName="max-w-md"
      />
      <DetailCard.Row
        align="start"
        label={t(
          'Pages.Entitlements.Detail.Overview.general.fields.description',
        )}
        value={<EntitlementDescriptionField {...fieldProps} />}
        valueClassName="max-w-md"
      />
    </DetailCard.Rows>
  );
}

function EntitlementGeneralCardAudit({
  createdAt,
  createdByName,
  locale,
  notAvailableLabel,
  updatedAt,
  updatedByName,
}: {
  createdAt?: string;
  createdByName: string;
  locale: string;
  notAvailableLabel: string;
  updatedAt?: string;
  updatedByName: string;
}) {
  const { t } = useTranslation();

  return (
    <div className="flex items-start justify-between gap-4">
      <div className="space-y-1">
        <p className="text-xs text-muted-foreground">
          {t(
            'Pages.Entitlements.Detail.Overview.general.audit.createdAt',
            'Created at',
          )}
        </p>
        <p className="text-sm">
          {createdAt
            ? formatDetailDateTime(createdAt, locale)
            : notAvailableLabel}
        </p>
        {createdByName ? (
          <p className="text-xs text-muted-foreground">
            {t('Pages.Entitlements.Detail.Overview.general.audit.by', 'by')}{' '}
            {createdByName}
          </p>
        ) : null}
      </div>
      <div className="space-y-1 text-right">
        <p className="text-xs text-muted-foreground">
          {t(
            'Pages.Entitlements.Detail.Overview.general.audit.updatedAt',
            'Last update',
          )}
        </p>
        <p className="text-sm">
          {updatedAt
            ? formatDetailDateTime(updatedAt, locale)
            : notAvailableLabel}
        </p>
        {updatedByName ? (
          <p className="text-xs text-muted-foreground">
            {t('Pages.Entitlements.Detail.Overview.general.audit.by', 'by')}{' '}
            {updatedByName}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/**
 * The General card is where an entitlement is edited: each value is changed
 * where it is shown and saved on its own. A session that may not update
 * entitlements reads the values as plain text.
 */
export function EntitlementDetailGeneralCard({
  entitlement,
  entitlementAudit,
  locale,
}: EntitlementDetailGeneralCardProps) {
  const { t } = useTranslation();
  const { createdAt, createdByName, updatedAt, updatedByName } =
    getEntitlementAuditMetadata(entitlementAudit);
  const notAvailableLabel = t(
    'Pages.Entitlements.Detail.fallback.notAvailable',
  );
  const onSaveFields = useSaveEntitlementFields(entitlement);
  const mayUpdate = useCanPerform('entitlement.update');
  const fieldProps: EntitlementFieldProps = {
    entitlement,
    onSaveFields,
    disabled: !mayUpdate || !entitlement.slug,
  };

  return (
    <DetailCard className="xl:col-span-2">
      <DetailCard.Header>
        <DetailCard.Title>
          {t('Pages.Entitlements.Detail.Overview.general.title')}
        </DetailCard.Title>
        <DetailCard.Description>
          {t('Pages.Entitlements.Detail.Overview.general.description')}
        </DetailCard.Description>
      </DetailCard.Header>
      <DetailCard.Content>
        <EntitlementGeneralCardRows {...fieldProps} locale={locale} />
        <DetailCard.Divider />
        <EntitlementGeneralCardAudit
          createdAt={createdAt}
          createdByName={createdByName}
          locale={locale}
          notAvailableLabel={notAvailableLabel}
          updatedAt={updatedAt}
          updatedByName={updatedByName}
        />
      </DetailCard.Content>
    </DetailCard>
  );
}
