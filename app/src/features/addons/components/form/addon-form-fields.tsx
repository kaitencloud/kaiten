import { useTranslation } from 'react-i18next';
import { withForm } from '@/hooks/form';
import { addonFormOpts } from '../../schemas/addon-form-options';
import type { AddonIncreaseBilling, AddonPricingType } from '../../types';
import {
  INCREASE_BILLING_LABEL_KEYS,
  PRICING_TYPE_LABEL_KEYS,
} from '../../utils/addon-labels';

const PRICING_TYPES = ['FREE', 'PAID', 'CUSTOM'] as const;
const INCREASE_BILLINGS = ['TRUE_UP', 'NEXT_BOUNDARY'] as const;

/** What the form is for: a new family, or the next version of one. */
export type AddonFormMode = 'family' | 'version';

type AddonFormFieldsProps = {
  mode: AddonFormMode;
};

/**
 * The fields of a new add-on version: how it is called and sold, and the most an
 * instance can hold. The slug and the family are the API's to name unless the person
 * does for a new family; a version is created as a draft, which is the state that can
 * be given its grants, prices and licenses before it is on sale. How a mid-period
 * increase is billed is the family's: a new family is created with it, while a new
 * version of a family takes the family's as it is (it is changed in place on the page
 * of a version).
 */
export const AddonFormFields = withForm({
  ...addonFormOpts,
  props: {} as AddonFormFieldsProps,
  render: function AddonFormFieldsRender({ form, mode }) {
    const { t } = useTranslation();

    return (
      <div className="space-y-5">
        <form.AppField name="name">
          {(field) => (
            <field.TextField
              description={t('Pages.Addons.Form.Descriptions.name')}
              label={t('Pages.Addons.Form.Labels.name')}
              placeholder={t('Pages.Addons.Form.Placeholders.name')}
              required
            />
          )}
        </form.AppField>
        {mode === 'family' ? (
          <form.AppField name="slug">
            {(field) => (
              <field.TextField
                description={t('Pages.Addons.Form.Descriptions.slug')}
                label={t('Pages.Addons.Form.Labels.slug')}
                placeholder={t('Pages.Addons.Form.Placeholders.slug')}
              />
            )}
          </form.AppField>
        ) : null}
        <form.AppField name="description">
          {(field) => (
            <field.TextAreaField
              description={t('Pages.Addons.Form.Descriptions.description')}
              label={t('Pages.Addons.Form.Labels.description')}
              placeholder={t('Pages.Addons.Form.Placeholders.description')}
            />
          )}
        </form.AppField>
        <form.AppField name="pricingType">
          {(field) => (
            <field.SelectField
              description={t('Pages.Addons.Form.Descriptions.pricingType')}
              getOptionLabel={(option) =>
                t(PRICING_TYPE_LABEL_KEYS[option as AddonPricingType])
              }
              label={t('Pages.Addons.Form.Labels.pricingType')}
              options={[...PRICING_TYPES]}
              required
            />
          )}
        </form.AppField>
        <form.AppField name="versionName">
          {(field) => (
            <field.TextField
              description={t('Pages.Addons.Form.Descriptions.versionName')}
              label={t('Pages.Addons.Form.Labels.versionName')}
              placeholder={t('Pages.Addons.Form.Placeholders.versionName')}
            />
          )}
        </form.AppField>
        <form.AppField name="maxQuantity">
          {(field) => (
            <field.NumberField
              // A quantity out of range is refused in words, and not changed to the bound.
              allowOutOfRange
              description={t('Pages.Addons.Form.Descriptions.maxQuantity')}
              label={t('Pages.Addons.Form.Labels.maxQuantity')}
              min={1}
              placeholder={t('Pages.Addons.Form.Placeholders.maxQuantity')}
              step={1}
            />
          )}
        </form.AppField>
        {mode === 'family' ? (
          <>
            <form.AppField name="increaseBilling">
              {(field) => (
                <field.SelectField
                  description={t(
                    'Pages.Addons.Form.Descriptions.increaseBilling',
                  )}
                  getOptionLabel={(option) =>
                    t(
                      INCREASE_BILLING_LABEL_KEYS[
                        option as AddonIncreaseBilling
                      ],
                    )
                  }
                  label={t('Pages.Addons.Form.Labels.increaseBilling')}
                  options={[...INCREASE_BILLINGS]}
                  required
                />
              )}
            </form.AppField>
            <form.Subscribe selector={(state) => state.values.increaseBilling}>
              {(increaseBilling) =>
                increaseBilling === 'NEXT_BOUNDARY' ? (
                  <p
                    className="-mt-3 text-sm text-warning-subtle-foreground"
                    data-testid="increase-billing-hint"
                  >
                    {t('Pages.Addons.Form.increaseBillingHint')}
                  </p>
                ) : null
              }
            </form.Subscribe>
          </>
        ) : null}
        <form.AppField name="createAsDraft">
          {(field) => (
            <field.CheckboxField
              description={t('Pages.Addons.Form.Descriptions.createAsDraft')}
              label={t('Pages.Addons.Form.Labels.createAsDraft')}
            />
          )}
        </form.AppField>
      </div>
    );
  },
});
