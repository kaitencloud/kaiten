import { useTranslation } from 'react-i18next';
import { withForm } from '@/hooks/form';
import type { OrganizationRelease } from '../../hooks/use-organization-releases';
import { featureReleaseLinkFormOpts } from '../../schemas';

const releaseSlugOf = (release: OrganizationRelease) => release.slug;
const releaseVersionOf = (release: OrganizationRelease) => release.version;

/**
 * What a link asks: the Release to link, searched by its version among those the Feature is not
 * linked to, the newest first as the API lists them. The list can be read again while the dialog
 * is open and no longer hold the Release chosen: whoever draws the fields keeps it as it was
 * when chosen, and it keeps its version here.
 */
export const LinkFeatureReleaseFields = withForm({
  ...featureReleaseLinkFormOpts,
  props: {
    chosen: undefined as OrganizationRelease | undefined,
    onChoose: (_release: OrganizationRelease | undefined) => {},
    releases: [] as OrganizationRelease[],
  },
  render: function LinkFeatureReleaseFieldsRender({
    chosen,
    form,
    onChoose,
    releases,
  }) {
    const { t } = useTranslation();

    return (
      <form.AppField
        listeners={{
          onChange: ({ value }) =>
            onChoose(releases.find((release) => release.slug === value)),
        }}
        name="releaseSlug"
      >
        {(field) => (
          <field.ComboboxField
            description={t(
              'Pages.Features.Detail.Links.Releases.Dialog.Descriptions.release',
            )}
            getOptionLabel={releaseVersionOf}
            getOptionValue={releaseSlugOf}
            label={t(
              'Pages.Features.Detail.Links.Releases.Dialog.Labels.release',
            )}
            options={releases}
            placeholder={t(
              'Pages.Features.Detail.Links.Releases.Dialog.Placeholders.release',
            )}
            required
            searchPlaceholder={t(
              'Pages.Features.Detail.Links.Releases.Dialog.searchPlaceholder',
            )}
            valueLabel={chosen?.version}
          />
        )}
      </form.AppField>
    );
  },
});
