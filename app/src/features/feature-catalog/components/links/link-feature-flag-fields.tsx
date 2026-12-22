import { useTranslation } from 'react-i18next';
import {
  choicesByName,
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
 * is not linked to, in the order of their names, and, if the Feature is to use it in a certain
 * way, the role, which is "None" until one is chosen. The flags can be read again while the dialog
 * is open and no longer hold the flag chosen: whoever draws the fields keeps it as it was when
 * chosen, and it keeps its name here.
 */
export const LinkFeatureFlagFields = withForm({
  ...featureFlagLinkFormOpts,
  props: {
    chosen: undefined as LinkableFlag | undefined,
    flags: [] as LinkableFlag[],
    onChoose: (_flag: LinkableFlag | undefined) => {},
  },
  render: function LinkFeatureFlagFieldsRender({
    chosen,
    flags,
    form,
    onChoose,
  }) {
    const { i18n, t } = useTranslation();

    return (
      <div className="space-y-6">
        <form.AppField
          listeners={{
            onChange: ({ value }) =>
              onChoose(flags.find((flag) => flag.slug === value)),
          }}
          name="flagSlug"
        >
          {(field) => (
            <field.ComboboxField
              description={t(
                'Pages.Features.Detail.Links.Flags.Dialog.Descriptions.flag',
              )}
              getOptionLabel={flagChoiceLabel}
              getOptionValue={flagSlugOf}
              label={t('Pages.Features.Detail.Links.Flags.Dialog.Labels.flag')}
              options={choicesByName(flags, i18n.language)}
              placeholder={t(
                'Pages.Features.Detail.Links.Flags.Dialog.Placeholders.flag',
              )}
              required
              searchPlaceholder={t(
                'Pages.Features.Detail.Links.Flags.Dialog.searchPlaceholder',
              )}
              valueLabel={chosen ? flagChoiceLabel(chosen) : undefined}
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
