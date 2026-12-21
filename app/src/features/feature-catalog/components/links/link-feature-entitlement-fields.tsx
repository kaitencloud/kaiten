import { useTranslation } from 'react-i18next';
import { withForm } from '@/hooks/form';
import { featureEntitlementLinkFormOpts } from '../../schemas';
import {
  entitlementChoiceLabel,
  type LinkableEntitlement,
} from '../../utils/feature-entitlement-links';

const entitlementSlugOf = (entitlement: LinkableEntitlement) =>
  entitlement.slug;

/**
 * What a link asks: the entitlement to link, searched by its name or its slug among those the
 * Feature is not linked to and that can be linked at all.
 */
export const LinkFeatureEntitlementFields = withForm({
  ...featureEntitlementLinkFormOpts,
  props: { entitlements: [] as LinkableEntitlement[] },
  render: function LinkFeatureEntitlementFieldsRender({ entitlements, form }) {
    const { t } = useTranslation();

    return (
      <form.AppField name="entitlementSlug">
        {(field) => (
          <field.ComboboxField
            description={t(
              'Pages.Features.Detail.Links.Entitlements.Dialog.Descriptions.entitlement',
            )}
            getOptionLabel={entitlementChoiceLabel}
            getOptionValue={entitlementSlugOf}
            label={t(
              'Pages.Features.Detail.Links.Entitlements.Dialog.Labels.entitlement',
            )}
            options={[...entitlements]}
            placeholder={t(
              'Pages.Features.Detail.Links.Entitlements.Dialog.Placeholders.entitlement',
            )}
            required
            searchPlaceholder={t(
              'Pages.Features.Detail.Links.Entitlements.Dialog.searchPlaceholder',
            )}
          />
        )}
      </form.AppField>
    );
  },
});
