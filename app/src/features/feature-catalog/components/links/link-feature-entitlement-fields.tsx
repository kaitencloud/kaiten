import { useTranslation } from 'react-i18next';
import { choicesByName } from '@/domains/feature-catalog';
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
 * Feature is not linked to and that can be linked at all, in the order of their names. The list
 * can be read again while the dialog is open and no longer hold the entitlement chosen: whoever
 * draws the fields keeps it as it was when chosen, and it keeps its name here.
 */
export const LinkFeatureEntitlementFields = withForm({
  ...featureEntitlementLinkFormOpts,
  props: {
    chosen: undefined as LinkableEntitlement | undefined,
    entitlements: [] as LinkableEntitlement[],
    onChoose: (_entitlement: LinkableEntitlement | undefined) => {},
  },
  render: function LinkFeatureEntitlementFieldsRender({
    chosen,
    entitlements,
    form,
    onChoose,
  }) {
    const { i18n, t } = useTranslation();

    return (
      <form.AppField
        listeners={{
          onChange: ({ value }) =>
            onChoose(
              entitlements.find((entitlement) => entitlement.slug === value),
            ),
        }}
        name="entitlementSlug"
      >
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
            options={choicesByName(entitlements, i18n.language)}
            placeholder={t(
              'Pages.Features.Detail.Links.Entitlements.Dialog.Placeholders.entitlement',
            )}
            required
            searchPlaceholder={t(
              'Pages.Features.Detail.Links.Entitlements.Dialog.searchPlaceholder',
            )}
            valueLabel={chosen ? entitlementChoiceLabel(chosen) : undefined}
          />
        )}
      </form.AppField>
    );
  },
});
