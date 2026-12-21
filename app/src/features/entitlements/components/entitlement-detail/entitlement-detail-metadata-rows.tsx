import { useTranslation } from 'react-i18next';
import type { Entitlement } from '@/api-client';
import { isCombinedEntitlement } from '@/domains/entitlement-usage';
import { DetailCard } from '@/functionals/detail-card';
import { isNumberFamily } from '../../utils/entitlement-writable';
import {
  ResetAnchorDisplay,
  ResetPeriodDisplay,
} from '../display/reset-period-display';
import { UsageSourceDisplay } from '../display/usage-source-display';
import {
  type EntitlementFieldProps,
  EntitlementUserFacingField,
  EntitlementWarningThresholdField,
} from './entitlement-detail-fields';
import { EntitlementResetPeriodField } from './entitlement-reset-period-field';
import {
  EntitlementBaseUnitField,
  EntitlementSaleUnitField,
} from './entitlement-unit-editors';

// Extra General card rows for the customer-facing presentation attributes
// (visibility flag + measurement units) and the usage-window cadence, edited in
// place. Kept out of the card file so it stays within the 350-line budget.

export function UserFacingRow(fieldProps: EntitlementFieldProps) {
  const { t } = useTranslation();

  return (
    <DetailCard.Row
      label={t('Pages.Entitlements.Detail.Overview.general.fields.userFacing')}
      value={<EntitlementUserFacingField {...fieldProps} />}
    />
  );
}

// The early-warning threshold of an AI credit pool: the one type whose form asks for it.
export function WarningThresholdRow(fieldProps: EntitlementFieldProps) {
  const { t } = useTranslation();

  if (fieldProps.entitlement.type !== 'NUMBER_AI_CREDIT') {
    return null;
  }

  return (
    <DetailCard.Row
      label={t('AI.warningThreshold')}
      value={<EntitlementWarningThresholdField {...fieldProps} />}
    />
  );
}

// Where the usage of a number comes from: reported by the code of the vendor, or the
// weighted sum of other entitlements. A flag and a configuration have no usage.
export function UsageSourceRow({ entitlement }: { entitlement: Entitlement }) {
  const { t } = useTranslation();

  if (!entitlement.usageSource) {
    return null;
  }

  return (
    <DetailCard.Row
      label={t(
        'Pages.Entitlements.Detail.Overview.general.fields.usageSource',
        'Usage source',
      )}
      value={<UsageSourceDisplay usageSource={entitlement.usageSource} />}
    />
  );
}

// What the limit applies to: the API says it for the number family only, so a Boolean
// or a Config entitlement has no row. The words are those of the form's choice.
export function LimitScopeRow({ entitlement }: { entitlement: Entitlement }) {
  const { t } = useTranslation();

  if (!entitlement.limitScope) {
    return null;
  }

  return (
    <DetailCard.Row
      label={t('Pages.Entitlements.Detail.Overview.general.fields.limitScope')}
      value={t(`Pages.Entitlements.LimitScopes.${entitlement.limitScope}`)}
    />
  );
}

// Each label with its English default, written out in full so that a key that does not
// exist fails the check of the keys.
const RESET_LABELS = {
  derived: {
    anchor: [
      'Pages.Entitlements.Detail.Overview.general.fields.resetAnchorDerived',
      'Window aligned on (from its sources)',
    ],
    period: [
      'Pages.Entitlements.Detail.Overview.general.fields.resetPeriodDerived',
      'Usage resets (from its sources)',
    ],
  },
  own: {
    anchor: [
      'Pages.Entitlements.Detail.Overview.general.fields.resetAnchor',
      'Window aligned on',
    ],
    period: [
      'Pages.Entitlements.Detail.Overview.general.fields.resetPeriod',
      'Usage resets',
    ],
  },
} as const;

// The cadence and its phase are catalogue attributes, so they belong on the
// entitlement card. The *current* window is not: it is phased per instance
// when the anchor is LICENSE_START, so a single window shown here would be
// wrong for every instance but one. Window bounds live on the usage views.
export function ResetPeriodRows(fieldProps: EntitlementFieldProps) {
  const { t } = useTranslation();
  const { entitlement } = fieldProps;

  if (
    entitlement.type !== 'NUMBER' &&
    entitlement.type !== 'NUMBER_AI_CREDIT'
  ) {
    return null;
  }

  // A combined entitlement takes the window its sources share: it is theirs, said so.
  const combined = isCombinedEntitlement(entitlement);
  const labels = combined ? RESET_LABELS.derived : RESET_LABELS.own;

  return (
    <>
      <DetailCard.Row
        label={t(...labels.period)}
        value={
          combined ? (
            <ResetPeriodDisplay resetPeriod={entitlement.resetPeriod} />
          ) : (
            <EntitlementResetPeriodField {...fieldProps} />
          )
        }
      />
      {entitlement.resetPeriod ? (
        <DetailCard.Row
          label={t(...labels.anchor)}
          value={<ResetAnchorDisplay resetAnchor={entitlement.resetAnchor} />}
        />
      ) : null}
    </>
  );
}

const formatUnitPair = (
  t: ReturnType<typeof useTranslation>['t'],
  singular: string | null | undefined,
  plural: string | null | undefined,
) => {
  if (!singular || !plural) {
    return null;
  }

  return t(
    'Pages.Entitlements.Detail.Overview.general.unitPair',
    '{{singular}} / {{plural}}',
    { singular, plural },
  );
};

// Unit labels apply to the number family, whose form edits them; both rows are
// edited in place, and the calculation row follows the sale unit.
export function UnitRows({
  locale,
  ...fieldProps
}: EntitlementFieldProps & { locale: string }) {
  const { t } = useTranslation();
  const { entitlement } = fieldProps;

  if (!isNumberFamily(entitlement.type)) {
    return null;
  }

  const saleUnit = formatUnitPair(
    t,
    entitlement.saleUnitSingular,
    entitlement.saleUnitPlural,
  );
  const calculation =
    saleUnit && entitlement.unitPlural && entitlement.saleUnitFactor != null
      ? t(
          'Pages.Entitlements.Detail.Overview.general.calculationFormula',
          '1 {{saleUnit}} = {{factor}} {{baseUnit}}',
          {
            saleUnit: entitlement.saleUnitSingular,
            factor: entitlement.saleUnitFactor.toLocaleString(locale),
            baseUnit: entitlement.unitPlural,
          },
        )
      : null;

  return (
    <>
      <DetailCard.Row
        label={t('Pages.Entitlements.Detail.Overview.general.fields.baseUnit')}
        value={<EntitlementBaseUnitField {...fieldProps} />}
      />
      <DetailCard.Row
        label={t('Pages.Entitlements.Detail.Overview.general.fields.saleUnit')}
        value={<EntitlementSaleUnitField {...fieldProps} />}
      />
      {calculation ? (
        <DetailCard.Row
          label={t(
            'Pages.Entitlements.Detail.Overview.general.fields.calculation',
            'Calculation',
          )}
          value={calculation}
        />
      ) : null}
    </>
  );
}
