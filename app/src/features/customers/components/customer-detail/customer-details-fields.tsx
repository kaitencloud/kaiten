import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import type { z } from 'zod';
import type { Customer } from '@/api-client';
import { billingEmailSchema } from '@/domains/customer-management';
import { InlineText } from '@/functionals/inline-edit';
import type { SaveCustomerFields } from '../../hooks/use-save-customer-fields';
import { customerFormSchema } from '../customer-form.shared';

type CustomerFieldProps = {
  customer: Customer;
  onSaveFields: SaveCustomerFields;
  disabled: boolean;
};

/**
 * Checks a value against the rule of the creation form, so that both accept the
 * same values. The messages of those rules are translation keys.
 */
function validateWith(schema: z.ZodType, t: TFunction, value: string) {
  const result = schema.safeParse(value);

  return result.success ? null : t(result.error.issues[0]?.message ?? '');
}

function EmptyValue({ label }: { label: string }) {
  return <span className="font-normal text-muted-foreground">{label}</span>;
}

function renderText(value: string) {
  return value;
}

function renderOptional(value: string) {
  return value || <EmptyValue label="—" />;
}

export function CustomerNameField({
  customer,
  onSaveFields,
  disabled,
}: CustomerFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineText
      disabled={disabled}
      label={t('Pages.Customers.Detail.editName')}
      fieldLabel={t('Pages.Customers.Detail.customerDetails.fields.name')}
      value={customer.name}
      renderValue={renderText}
      validate={(name) => validateWith(customerFormSchema.shape.name, t, name)}
      onSave={(name) => onSaveFields({ name })}
    />
  );
}

export function CustomerExternalIdField({
  customer,
  onSaveFields,
  disabled,
}: CustomerFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineText
      disabled={disabled}
      label={t('Pages.Customers.Detail.inlineEdit.editExternalId')}
      fieldLabel={t('Pages.Customers.Detail.customerDetails.fields.externalId')}
      placeholder={t('Pages.Customers.Mutation.Form.Placeholders.customId')}
      value={customer.externalCustomerId ?? ''}
      renderValue={renderOptional}
      onSave={(externalCustomerId) =>
        onSaveFields({ externalCustomerId: externalCustomerId || undefined })
      }
    />
  );
}

export function CustomerDomainField({
  customer,
  onSaveFields,
  disabled,
}: CustomerFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineText
      disabled={disabled}
      label={t('Pages.Customers.Detail.inlineEdit.editDomain')}
      fieldLabel={t('Pages.Customers.Detail.customerDetails.fields.domain')}
      placeholder={t('Pages.Customers.Mutation.Form.Placeholders.domain')}
      value={customer.domain ?? ''}
      renderValue={renderOptional}
      validate={(domain) =>
        validateWith(customerFormSchema.shape.domain, t, domain)
      }
      onSave={(domain) => onSaveFields({ domain: domain || undefined })}
    />
  );
}

function BillingEmailValue({ email }: { email: string }) {
  const { t } = useTranslation();

  return (
    email || (
      <EmptyValue
        label={t('Pages.Customers.Detail.customerDetails.billingEmailNone')}
      />
    )
  );
}

function renderBillingEmail(email: string) {
  return <BillingEmailValue email={email} />;
}

/** An empty address removes the billing e-mail of the customer. */
export function CustomerBillingEmailField({
  customer,
  onSaveFields,
  disabled,
}: CustomerFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineText
      disabled={disabled}
      label={t('Pages.Customers.Detail.inlineEdit.editBillingEmail')}
      fieldLabel={t(
        'Pages.Customers.Detail.customerDetails.fields.billingEmail',
      )}
      placeholder={t('Pages.Customers.Mutation.Form.Placeholders.billingEmail')}
      value={customer.billingEmail ?? ''}
      renderValue={renderBillingEmail}
      validate={(email) => validateWith(billingEmailSchema, t, email)}
      onSave={(billingEmail) => onSaveFields({ billingEmail })}
    />
  );
}
