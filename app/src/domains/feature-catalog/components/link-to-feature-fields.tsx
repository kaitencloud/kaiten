import { useTranslation } from 'react-i18next';
import type { Feature } from '@/api-client';
import { withForm } from '@/hooks/form';
import { choicesByName } from '../logic/choices-by-name';
import { featureChoiceLabelOf } from '../logic/feature-choice';
import { FEATURE_STAGE_LABEL_KEYS } from '../logic/feature-stage';
import {
  ROLE_LABEL_KEYS,
  ROLE_OPTIONS,
  type RoleOption,
} from '../logic/flag-link-role';
import { linkToFeatureFormOpts } from '../logic/link-to-feature-form-options';

const featureSlugOf = (feature: Feature) => feature.slug;

/**
 * What a link asks: the Feature, searched by its name among those offered, in the order of their
 * names, each with its stage, and, when `roleDescription` says what it is for, the role, which is
 * "None" until one is chosen. The list can be read again while the dialog is open and no longer
 * hold the Feature chosen: whoever draws the fields keeps it as it was when chosen, and it keeps
 * its name here.
 */
export const LinkToFeatureFields = withForm({
  ...linkToFeatureFormOpts,
  props: {
    chosen: undefined as Feature | undefined,
    featureDescription: '',
    features: [] as Feature[],
    onChoose: (_feature: Feature | undefined) => {},
    roleDescription: undefined as string | undefined,
  },
  render: function LinkToFeatureFieldsRender({
    chosen,
    featureDescription,
    features,
    form,
    onChoose,
    roleDescription,
  }) {
    const { i18n, t } = useTranslation();
    const labelOf = featureChoiceLabelOf(features, (stage) =>
      t(FEATURE_STAGE_LABEL_KEYS[stage]),
    );

    return (
      <div className="space-y-6">
        <form.AppField
          listeners={{
            onChange: ({ value }) =>
              onChoose(features.find((feature) => feature.slug === value)),
          }}
          name="featureSlug"
        >
          {(field) => (
            <field.ComboboxField
              description={featureDescription}
              getOptionLabel={labelOf}
              getOptionValue={featureSlugOf}
              label={t('Features.FeatureCatalog.linkToFeature.Labels.feature')}
              options={choicesByName(features, i18n.language)}
              placeholder={t(
                'Features.FeatureCatalog.linkToFeature.Placeholders.feature',
              )}
              required
              searchPlaceholder={t(
                'Features.FeatureCatalog.linkToFeature.searchPlaceholder',
              )}
              valueLabel={chosen?.name}
            />
          )}
        </form.AppField>
        {roleDescription ? (
          <form.AppField name="role">
            {(field) => (
              <field.SelectField
                description={roleDescription}
                getOptionLabel={(option) =>
                  t(ROLE_LABEL_KEYS[option as RoleOption])
                }
                label={t('Features.FeatureCatalog.roleField.label')}
                options={[...ROLE_OPTIONS]}
              />
            )}
          </form.AppField>
        ) : null}
      </div>
    );
  },
});
