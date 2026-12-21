import { Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import type { Customer, License } from '@/api-client';
import { generateSlug } from '@/functionals/slug';
import {
  getLifecycleStageLabel,
  LIFECYCLE_STAGE_DEFAULTS,
} from '@/domains/customer-management';
import {
  formatLicenseOptionLabel,
  getAssignableLicenses,
} from '../../utils/instance-license-options.utils';

type InstanceInformationFieldsProps = {
  customerFieldDisabled?: boolean;
  form: any;
  customers: Array<Pick<Customer, 'id' | 'name'>>;
};

/**
 * The first step of the creation: the details, the slug, which the name fills in
 * as it is typed and which the person can change, and the lifecycle stage. The
 * stage can be taken back to none: nothing is sent for it then, the API taking it
 * in a PATCH after the creation, which refuses an empty one.
 */
export const InstanceInformationFields = ({
  customerFieldDisabled = false,
  form,
  customers,
}: InstanceInformationFieldsProps) => {
  const { t } = useTranslation();

  return (
    <Suspense fallback={null}>
      <form.AppField name="name">
        {(field: any) => (
          <field.TextField
            label={t('Pages.Customers.Instances.Mutation.Form.Labels.name')}
            required
            placeholder={t(
              'Pages.Customers.Instances.Mutation.Form.Placeholders.name',
            )}
            description={t(
              'Pages.Customers.Instances.Mutation.Form.Descriptions.name',
            )}
            onChange={(value: string) =>
              form.setFieldValue('slug', generateSlug(value))
            }
          />
        )}
      </form.AppField>

      <form.AppField name="slug">
        {(field: any) => (
          <field.TextField
            label={t('Pages.Customers.Instances.Mutation.Form.Labels.slug')}
            placeholder={t(
              'Pages.Customers.Instances.Mutation.Form.Placeholders.slug',
            )}
            description={t(
              'Pages.Customers.Instances.Mutation.Form.Descriptions.slug',
            )}
          />
        )}
      </form.AppField>
      <form.AppField name="description">
        {(field: any) => (
          <field.TextAreaField
            label={t(
              'Pages.Customers.Instances.Mutation.Form.Labels.description',
            )}
            placeholder={t(
              'Pages.Customers.Instances.Mutation.Form.Placeholders.description',
            )}
          />
        )}
      </form.AppField>
      <form.AppField name="customerId">
        {(field: any) => (
          <field.ComboboxField
            label={t(
              'Pages.Customers.Instances.Mutation.Form.Labels.customerId',
            )}
            required
            disabled={customerFieldDisabled}
            placeholder={t(
              'Pages.Customers.Instances.Mutation.Form.Placeholders.customerId',
            )}
            description={t(
              'Pages.Customers.Instances.Mutation.Form.Descriptions.customerId',
            )}
            searchPlaceholder={t(
              'Pages.Customers.Instances.Mutation.Form.Placeholders.customerIdSearch',
            )}
            getOptionLabel={(customer: Customer) => customer.name}
            getOptionValue={(customer: Customer) => customer.id}
            options={customers}
          />
        )}
      </form.AppField>
      <form.AppField name="lifecycleStage">
        {(field: any) => (
          <field.ComboboxField
            allowCustomValue
            clearable
            clearLabel={t(
              'Pages.Customers.Instances.Detail.lifecycleStageEditor.none',
            )}
            label={t(
              'Pages.Customers.Instances.Detail.lifecycleStageEditor.label',
            )}
            options={[...LIFECYCLE_STAGE_DEFAULTS]}
            placeholder={t(
              'Pages.Customers.Instances.Detail.lifecycleStageEditor.placeholder',
              'Select or type a stage',
            )}
            searchPlaceholder={t(
              'Pages.Customers.Instances.Detail.lifecycleStageEditor.searchPlaceholder',
              'Search or create a stage',
            )}
            getOptionLabel={(stage: string) => getLifecycleStageLabel(t, stage)}
            getOptionValue={(stage: string) => stage}
          />
        )}
      </form.AppField>
    </Suspense>
  );
};

type InstanceLicenseFieldsProps = {
  form: any;
  licenses: License[];
};

export const InstanceLicenseFields = ({
  form,
  licenses,
}: InstanceLicenseFieldsProps) => {
  const { t } = useTranslation();
  const assignableLicenses = getAssignableLicenses(licenses);

  return (
    <Suspense fallback={null}>
      <form.AppField name="licenseSlug">
        {(field: any) => (
          <field.SelectField
            label={t(
              'Pages.Customers.Instances.Mutation.Form.Labels.licenseId',
            )}
            required
            placeholder={t(
              'Pages.Customers.Instances.Mutation.Form.Placeholders.licenseId',
            )}
            description={t(
              'Pages.Customers.Instances.Mutation.Form.Descriptions.licenseId',
            )}
            options={assignableLicenses}
            getOptionLabel={(license: License) =>
              formatLicenseOptionLabel(license, t)
            }
            getOptionValue={(license: License) => license.slug!}
          />
        )}
      </form.AppField>
      <form.AppField name="licenseDate">
        {(field: any) => (
          <field.DateRangePickerField
            label={t(
              'Pages.Customers.Instances.Mutation.Form.Labels.licenseDate',
            )}
            required
            description={t(
              'Pages.Customers.Instances.Mutation.Form.Descriptions.licenseDate',
            )}
          />
        )}
      </form.AppField>
    </Suspense>
  );
};
