import { useTranslation } from 'react-i18next';
import type { EntitlementFormValues } from './entitlement-form.shared';
import { getEntitlementSlugPreview } from './entitlement-slug.shared';

type EntitlementSlugFieldProps = {
  form: any;
};

/**
 * The slug of a new entitlement is optional. Left blank, the API generates it
 * from the name, so the placeholder and the description show what the name
 * typed so far would give. A slug typed here is sent as it is. The slug cannot
 * be renamed afterwards: the page of an entitlement shows it as plain text.
 */
export function EntitlementSlugField({ form }: EntitlementSlugFieldProps) {
  const { t } = useTranslation();

  return (
    <form.Subscribe
      selector={(state: { values: EntitlementFormValues }) => ({
        name: state.values.name,
        slug: state.values.slug,
      })}
    >
      {({ name, slug }: Pick<EntitlementFormValues, 'name' | 'slug'>) => {
        const preview = getEntitlementSlugPreview(
          name,
          t('Pages.Entitlements.Mutation.Form.Placeholders.slug'),
        );

        return (
          <form.AppField name="slug">
            {(field: any) => (
              <field.TextField
                label={t('Pages.Entitlements.Mutation.Form.Labels.slug')}
                placeholder={preview.placeholder}
                description={
                  slug
                    ? t('Pages.Entitlements.Mutation.Form.Descriptions.slugSet')
                    : t(
                        'Pages.Entitlements.Mutation.Form.Descriptions.slugGenerated',
                        { example: preview.example },
                      )
                }
              />
            )}
          </form.AppField>
        );
      }}
    </form.Subscribe>
  );
}
