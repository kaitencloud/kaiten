import { useTranslation } from 'react-i18next';
import {
  ROLE_LABEL_KEYS,
  ROLE_OPTIONS,
  type RoleOption,
} from '@/domains/feature-catalog';
import { withForm } from '@/hooks/form';
import { featureFlagLinkFormOpts } from '../../schemas';
import {
  flagChoiceLabel,
  type LinkableFlag,
} from '../../utils/feature-flag-links';

const flagSlugOf = (flag: LinkableFlag) => flag.slug;

/**
 * What a link asks: the flag to link, searched by its name or its slug among those the Feature
 * is not linked to, and, if the Feature is to use it in a certain way, the role, which is
 * "None" until one is chosen.
 */
export const LinkFeatureFlagFields = withForm({
  ...featureFlagLinkFormOpts,
  props: { flags: [] as LinkableFlag[] },
  render: function LinkFeatureFlagFieldsRender({ flags, form }) {
    const { t } = useTranslation();

    return (
      <div className="space-y-6">
        <form.AppField name="flagSlug">
          {(field) => (
            <field.ComboboxField
              description={t(
                'Pages.Features.Detail.Links.Flags.Dialog.Descriptions.flag',
              )}
              getOptionLabel={flagChoiceLabel}
              getOptionValue={flagSlugOf}
              label={t('Pages.Features.Detail.Links.Flags.Dialog.Labels.flag')}
              options={[...flags]}
              placeholder={t(
                'Pages.Features.Detail.Links.Flags.Dialog.Placeholders.flag',
              )}
              required
              searchPlaceholder={t(
                'Pages.Features.Detail.Links.Flags.Dialog.searchPlaceholder',
              )}
            />
          )}
        </form.AppField>
        <form.AppField name="role">
          {(field) => (
            <field.SelectField
              description={t(
                'Pages.Features.Detail.Links.Flags.Dialog.Descriptions.role',
              )}
              getOptionLabel={(option) =>
                t(ROLE_LABEL_KEYS[option as RoleOption])
              }
              label={t('Pages.Features.Detail.Links.Flags.Dialog.Labels.role')}
              options={[...ROLE_OPTIONS]}
            />
          )}
        </form.AppField>
      </div>
    );
  },
});
