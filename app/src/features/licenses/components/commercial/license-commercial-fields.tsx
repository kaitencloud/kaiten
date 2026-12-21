import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import type { z } from 'zod';
import type { License } from '@/api-client';
import { Badge } from '@/components/ui/badge';
import { InlineSelect, InlineText } from '@/functionals/inline-edit';
import type { SaveLicenseCommercialFields } from '../../hooks/use-save-license-commercial-fields';
import { licenseCommercialFormSchema } from '../../schemas/license-commercial.schema';
import {
  getPricingType,
  isHttpUrl,
  PRICING_TYPE_LABEL_KEYS,
  PRICING_TYPES,
  type PricingType,
} from '../../utils/license-commercial.utils';

export type CommercialFieldProps = {
  license: License;
  onSaveFields: SaveLicenseCommercialFields;
  /** The value is plain text: billing is off, or the session may not write licenses. */
  disabled: boolean;
};

/**
 * Checks a value against the rule of the form the terms were edited in, so that
 * the card accepts the same values. The messages of those rules are translation keys.
 */
export function validateCommercialField(
  schema: z.ZodType,
  t: TFunction,
  value: string,
) {
  const result = schema.safeParse(value);

  return result.success ? null : t(result.error.issues[0]?.message ?? '');
}

function identity<TValue>(value: TValue) {
  return value;
}

function PricingTypeBadge({ pricingType }: { pricingType: PricingType }) {
  const { t } = useTranslation();

  return (
    <Badge variant="outline">{t(PRICING_TYPE_LABEL_KEYS[pricingType])}</Badge>
  );
}

function renderPricingType(pricingType: string | null | undefined) {
  return (
    <PricingTypeBadge
      pricingType={getPricingType({
        pricingType: pricingType as PricingType | undefined,
      })}
    />
  );
}

/** A free version that holds a price is refused by the API, which the editor says. */
export function LicensePricingTypeField({
  license,
  onSaveFields,
  disabled,
}: CommercialFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineSelect
      variant="bare"
      align="start"
      disabled={disabled}
      label={t('Pages.Licenses.Commercial.inlineEdit.editPricingType')}
      fieldLabel={t('Pages.Licenses.Commercial.Fields.pricingType')}
      hint={t('Pages.Licenses.Commercial.Form.Descriptions.pricingType')}
      value={getPricingType(license)}
      options={PRICING_TYPES}
      getOptionValue={identity}
      getOptionLabel={(pricingType) => t(PRICING_TYPE_LABEL_KEYS[pricingType])}
      renderValue={renderPricingType}
      onSave={(pricingType) =>
        onSaveFields({ pricingType: pricingType as PricingType })
      }
    />
  );
}

const PAYMENT_METHOD_OPTIONS = ['required', 'notRequired'] as const;

type PaymentMethodOption = (typeof PAYMENT_METHOD_OPTIONS)[number];

const PAYMENT_METHOD_LABEL_KEYS = {
  required: 'Pages.Licenses.Commercial.Values.paymentRequired',
  notRequired: 'Pages.Licenses.Commercial.Values.paymentNotRequired',
} as const satisfies Record<PaymentMethodOption, string>;

function PaymentMethodValue({ option }: { option: PaymentMethodOption }) {
  const { t } = useTranslation();

  return t(PAYMENT_METHOD_LABEL_KEYS[option]);
}

function renderPaymentMethod(option: string | null | undefined) {
  return (
    <PaymentMethodValue
      option={option === 'required' ? 'required' : 'notRequired'}
    />
  );
}

export function LicensePaymentMethodField({
  license,
  onSaveFields,
  disabled,
}: CommercialFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineSelect
      iconPosition="end"
      align="start"
      disabled={disabled}
      label={t('Pages.Licenses.Commercial.inlineEdit.editPaymentMethod')}
      fieldLabel={t('Pages.Licenses.Commercial.Fields.paymentMethod')}
      hint={t('Pages.Licenses.Commercial.Form.Descriptions.paymentMethod')}
      value={license.requiresPaymentMethod ? 'required' : 'notRequired'}
      options={PAYMENT_METHOD_OPTIONS}
      getOptionValue={identity}
      getOptionLabel={(option) => t(PAYMENT_METHOD_LABEL_KEYS[option])}
      renderValue={renderPaymentMethod}
      onSave={(option) =>
        onSaveFields({ requiresPaymentMethod: option === 'required' })
      }
    />
  );
}

// The API only takes an http(s) URL; a link is made of nothing else.
function CtaUrlValue({ url }: { url: string }) {
  if (!url) {
    return <span className="text-muted-foreground">-</span>;
  }

  return isHttpUrl(url) ? (
    <a
      className="break-all text-primary-subtle-foreground underline-offset-4 hover:underline"
      href={url}
      rel="noopener noreferrer"
      target="_blank"
    >
      {url}
    </a>
  ) : (
    <span className="break-all">{url}</span>
  );
}

function renderCtaUrl(url: string) {
  return <CtaUrlValue url={url} />;
}

/**
 * The URL stays a link: a pencil beside it opens the editor. An empty URL
 * clears the one the version had.
 */
export function LicenseCtaUrlField({
  license,
  onSaveFields,
  disabled,
}: CommercialFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineText
      variant="icon"
      iconPosition="end"
      align="start"
      contentClassName="w-96"
      disabled={disabled}
      label={t('Pages.Licenses.Commercial.inlineEdit.editCtaUrl')}
      fieldLabel={t('Pages.Licenses.Commercial.Fields.ctaUrl')}
      placeholder={t('Pages.Licenses.Commercial.Form.Placeholders.ctaUrl')}
      value={license.selfServeCtaUrl ?? ''}
      renderValue={renderCtaUrl}
      validate={(url) =>
        validateCommercialField(
          licenseCommercialFormSchema.shape.selfServeCtaUrl,
          t,
          url,
        )
      }
      onSave={(selfServeCtaUrl) => onSaveFields({ selfServeCtaUrl })}
    />
  );
}
