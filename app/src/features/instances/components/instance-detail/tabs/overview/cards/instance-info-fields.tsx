import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import type { Customer, Instance } from '@/api-client';
import {
  getLifecycleStageLabel,
  InstanceLifecycleStageBadge,
  LIFECYCLE_STAGE_DEFAULTS,
} from '@/domains/customer-management';
import { InlineSelect, InlineText } from '@/functionals/inline-edit';
import type { SaveInstanceFields } from '../../../../../hooks/use-instance-detail-view-model';
import { instanceDetailsFormSchema } from '../../../../../utils/instance-form.shared';

export type InstanceCustomerOption = Pick<Customer, 'id' | 'name' | 'slug'>;

type InstanceFieldProps = {
  instance: Instance;
  onSaveFields: SaveInstanceFields;
  disabled: boolean;
};

function renderName(name: string) {
  return name;
}

// The rules of the creation form, so that both accept the same values.
function validateName(t: TFunction, name: string) {
  return instanceDetailsFormSchema.shape.name.safeParse(name).success
    ? null
    : t('Pages.Customers.Instances.Detail.inlineEdit.nameTooShort');
}

function validateDescription(t: TFunction, description: string) {
  return instanceDetailsFormSchema.shape.description.safeParse(description)
    .success
    ? null
    : t('Pages.Customers.Instances.Detail.inlineEdit.descriptionInvalid');
}

export function InstanceNameField({
  instance,
  onSaveFields,
  disabled,
}: InstanceFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineText
      disabled={disabled}
      label={t('Pages.Customers.Instances.Detail.editName')}
      fieldLabel={t('Pages.Customers.Instances.Detail.fields.name')}
      value={instance.name}
      renderValue={renderName}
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
      {t('Pages.Customers.Instances.Detail.inlineEdit.addDescription')}
    </span>
  );
}

function renderDescription(description: string) {
  return <DescriptionValue description={description} />;
}

export function InstanceDescriptionField({
  instance,
  onSaveFields,
  disabled,
}: InstanceFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineText
      multiline
      disabled={disabled}
      label={t('Pages.Customers.Instances.Detail.inlineEdit.editDescription')}
      fieldLabel={t('Pages.Customers.Instances.Detail.fields.description')}
      placeholder={t(
        'Pages.Customers.Instances.Detail.inlineEdit.descriptionPlaceholder',
      )}
      value={instance.description ?? ''}
      renderValue={renderDescription}
      validate={(description) => validateDescription(t, description)}
      onSave={(description) => onSaveFields({ description })}
    />
  );
}

function getCustomerId(customer: InstanceCustomerOption) {
  return customer.id;
}

function getCustomerName(customer: InstanceCustomerOption) {
  return customer.name;
}

type InstanceCustomerFieldProps = InstanceFieldProps & {
  customerName?: string | null;
  customers: InstanceCustomerOption[];
  isLoadingCustomers: boolean;
};

/**
 * While a subscription bills the instance, the API refuses another customer
 * (`UpdateInstance.BillingActive`) and the editor shows its words.
 */
export function InstanceCustomerField({
  instance,
  onSaveFields,
  disabled,
  customerName,
  customers,
  isLoadingCustomers,
}: InstanceCustomerFieldProps) {
  const { t } = useTranslation();
  const findCustomer = (customerId: string | null | undefined) =>
    customers.find((customer) => customer.id === customerId);

  // While a new customer saves, its name comes from the options.
  function renderCustomer(customerId: string | null | undefined) {
    return (
      findCustomer(customerId)?.name ??
      customerName ??
      t('Pages.Customers.Instances.Detail.fallback.unknownCustomer')
    );
  }

  return (
    <InlineSelect
      disabled={disabled}
      label={t('Pages.Customers.Instances.Detail.inlineEdit.editCustomer')}
      fieldLabel={t('Pages.Customers.Instances.Detail.fields.customer')}
      searchPlaceholder={t(
        'Pages.Customers.Instances.Mutation.Form.Placeholders.customerIdSearch',
      )}
      value={instance.customerId}
      options={customers}
      isLoading={isLoadingCustomers}
      getOptionValue={getCustomerId}
      getOptionLabel={getCustomerName}
      renderValue={renderCustomer}
      onSave={(customerId) =>
        onSaveFields(
          { customerId },
          { customerSlug: findCustomer(customerId)?.slug },
        )
      }
    />
  );
}

function getStageValue(stage: string) {
  return stage;
}

function renderLifecycleStage(stage: string | null | undefined) {
  return <InstanceLifecycleStageBadge stage={stage} />;
}

type InstanceLifecycleStageFieldProps = {
  instance: Instance;
  onSaveLifecycleStage: (lifecycleStage: string) => Promise<void>;
  disabled: boolean;
};

/** A PATCH of its own; the API keeps a stage once set, so it is never cleared. */
export function InstanceLifecycleStageField({
  instance,
  onSaveLifecycleStage,
  disabled,
}: InstanceLifecycleStageFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineSelect
      allowCustomValue
      disabled={disabled}
      label={t(
        'Pages.Customers.Instances.Detail.inlineEdit.editLifecycleStage',
      )}
      fieldLabel={t(
        'Pages.Customers.Instances.Detail.lifecycleStageEditor.label',
      )}
      searchPlaceholder={t(
        'Pages.Customers.Instances.Detail.lifecycleStageEditor.searchPlaceholder',
      )}
      value={instance.lifecycleStage}
      options={LIFECYCLE_STAGE_DEFAULTS}
      getOptionValue={getStageValue}
      getOptionLabel={(stage) => getLifecycleStageLabel(t, stage)}
      renderOption={renderLifecycleStage}
      renderValue={renderLifecycleStage}
      onSave={onSaveLifecycleStage}
    />
  );
}
