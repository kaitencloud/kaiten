import { Badge } from '@/components/ui/badge';
import { EntityIcon } from '@/components/ui/icon';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import type { Entitlement } from '@/api-client';
import { zEntitlementWritable } from '@/api-client/zod.gen';
import { InlineSelect, InlineText } from '@/functionals/inline-edit';
import type { SaveEntitlementFields } from '../../hooks/use-save-entitlement-fields';
import { entitlementNameSchema } from '../form/entitlement-form.shared';

export type EntitlementFieldProps = {
  entitlement: Entitlement;
  onSaveFields: SaveEntitlementFields;
  disabled: boolean;
};

export const INLINE_EDIT = 'Pages.Entitlements.Detail.inlineEdit';
const FIELDS = 'Pages.Entitlements.Detail.Overview.general.fields';

/** A whole number written in the field, or an empty one. */
const WHOLE_NUMBER = /^\d+$/;

// The rule of the creation form, so that both accept the same names.
function validateName(t: TFunction, name: string) {
  const result = entitlementNameSchema.safeParse(name);

  return result.success ? null : t(result.error.issues[0]?.message ?? '');
}

function NameValue({
  entitlement,
  name,
}: {
  entitlement: Entitlement;
  name: string;
}) {
  return (
    <span className="flex items-center gap-2">
      <EntityIcon
        token={entitlement.icon}
        className="size-4 shrink-0 text-muted-foreground"
      />
      <span>{name}</span>
    </span>
  );
}

export function EntitlementNameField({
  entitlement,
  onSaveFields,
  disabled,
}: EntitlementFieldProps) {
  const { t } = useTranslation();

  function renderName(name: string) {
    return <NameValue entitlement={entitlement} name={name} />;
  }

  return (
    <InlineText
      disabled={disabled}
      label={t('Pages.Entitlements.Detail.editName')}
      fieldLabel={t(`${FIELDS}.name`)}
      value={entitlement.name}
      renderValue={renderName}
      validate={(name) => validateName(t, name)}
      onSave={(name) => onSaveFields({ name })}
    />
  );
}

function DescriptionValue({ description }: { description: string }) {
  const { t } = useTranslation();

  return (
    <span className="font-normal text-muted-foreground">
      {description || t('Pages.Entitlements.Detail.fallback.notAvailable')}
    </span>
  );
}

function renderDescription(description: string) {
  return <DescriptionValue description={description} />;
}

/** The description is optional, as on the creation form: an empty one is saved empty. */
export function EntitlementDescriptionField({
  entitlement,
  onSaveFields,
  disabled,
}: EntitlementFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineText
      multiline
      disabled={disabled}
      label={t(`${INLINE_EDIT}.editDescription`)}
      fieldLabel={t(`${FIELDS}.description`)}
      placeholder={t(
        'Pages.Entitlements.Mutation.Form.Placeholders.description',
      )}
      value={entitlement.description ?? ''}
      renderValue={renderDescription}
      onSave={(description) => onSaveFields({ description })}
    />
  );
}

type Visibility = 'visible' | 'hidden';

const VISIBILITIES: readonly Visibility[] = ['visible', 'hidden'];

function getVisibilityValue(visibility: Visibility) {
  return visibility;
}

function VisibilityBadge({
  visibility,
}: {
  visibility: string | null | undefined;
}) {
  const { t } = useTranslation();

  return visibility === 'visible' ? (
    <Badge variant="success">
      {t('Pages.Entitlements.Detail.Overview.general.values.visible')}
    </Badge>
  ) : (
    <Badge variant="secondary">
      {t('Pages.Entitlements.Detail.Overview.general.values.hidden')}
    </Badge>
  );
}

function renderVisibility(visibility: string | null | undefined) {
  return <VisibilityBadge visibility={visibility} />;
}

/**
 * Whether the entitlement is shown in the customer-facing components. The flag
 * is the entitlement's own: it changes for every license that grants it.
 */
export function EntitlementUserFacingField({
  entitlement,
  onSaveFields,
  disabled,
}: EntitlementFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineSelect
      disabled={disabled}
      variant="bare"
      label={t(`${INLINE_EDIT}.editUserFacing`)}
      fieldLabel={t(`${FIELDS}.userFacing`)}
      value={entitlement.userFacing ? 'visible' : 'hidden'}
      options={VISIBILITIES}
      getOptionValue={getVisibilityValue}
      getOptionLabel={(visibility) =>
        t(`Pages.Entitlements.Detail.Overview.general.values.${visibility}`)
      }
      renderValue={renderVisibility}
      onSave={(visibility) =>
        onSaveFields({ userFacing: visibility === 'visible' })
      }
    />
  );
}

// A cleared order counts as 0, as on the creation form.
function validateDisplayOrder(t: TFunction, order: string) {
  const valid =
    order === '' ||
    (WHOLE_NUMBER.test(order) &&
      zEntitlementWritable.shape.displayOrder.safeParse(Number(order)).success);

  return valid
    ? null
    : t('Pages.Entitlements.Mutation.Form.Errors.displayOrder');
}

function renderNumber(value: string) {
  return value;
}

export function EntitlementDisplayOrderField({
  entitlement,
  onSaveFields,
  disabled,
}: EntitlementFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineText
      disabled={disabled}
      label={t(`${INLINE_EDIT}.editDisplayOrder`)}
      fieldLabel={t('Pages.Entitlements.Mutation.Form.Labels.displayOrder')}
      placeholder={t(
        'Pages.Entitlements.Mutation.Form.Placeholders.displayOrder',
      )}
      value={String(entitlement.displayOrder ?? 0)}
      renderValue={renderNumber}
      validate={(order) => validateDisplayOrder(t, order)}
      onSave={(order) =>
        onSaveFields({ displayOrder: order === '' ? 0 : Number(order) })
      }
    />
  );
}

function validateThreshold(t: TFunction, threshold: string) {
  const valid =
    threshold === '' ||
    (WHOLE_NUMBER.test(threshold) &&
      zEntitlementWritable.shape.warningThresholdPercent.safeParse(
        Number(threshold),
      ).success);

  return valid ? null : t(`${INLINE_EDIT}.thresholdInvalid`);
}

function ThresholdValue({ threshold }: { threshold: string }) {
  const { t } = useTranslation();

  return threshold && threshold !== '0'
    ? t(`${INLINE_EDIT}.thresholdValue`, { percent: threshold })
    : t(`${INLINE_EDIT}.thresholdOff`);
}

function renderThreshold(threshold: string) {
  return <ThresholdValue threshold={threshold} />;
}

/**
 * The early-warning threshold of an AI credit pool, which its creation form
 * asks for. An empty one is sent as none, which the API stores as 0: no warning.
 */
export function EntitlementWarningThresholdField({
  entitlement,
  onSaveFields,
  disabled,
}: EntitlementFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineText
      disabled={disabled}
      label={t(`${INLINE_EDIT}.editWarningThreshold`)}
      fieldLabel={t('AI.warningThreshold')}
      value={String(entitlement.warningThresholdPercent ?? '')}
      renderValue={renderThreshold}
      validate={(threshold) => validateThreshold(t, threshold)}
      onSave={(threshold) =>
        onSaveFields({
          warningThresholdPercent:
            threshold === '' ? undefined : Number(threshold),
        })
      }
    />
  );
}
