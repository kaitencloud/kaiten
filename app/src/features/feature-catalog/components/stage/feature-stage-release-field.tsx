import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { withForm } from '@/hooks/form';
import {
  type FeatureReleaseChoice,
  useFeatureReleases,
} from '../../hooks/use-feature-releases';
import { featureStageFormOpts } from '../../schemas';

type UnavailableState = 'empty' | 'failed' | 'loading' | 'needsScope';

// Written out in full: no check reads a key built from a state at run time.
const UNAVAILABLE_KEYS = {
  empty: 'Pages.Features.Stage.Release.empty',
  failed: 'Pages.Features.Stage.Release.failed',
  loading: 'Pages.Features.Stage.Release.loading',
  needsScope: 'Pages.Features.Stage.Release.needsScope',
} as const satisfies Record<UnavailableState, string>;

type ReleaseUnavailableProps = {
  onRetry: () => void;
  state: UnavailableState;
};

/**
 * What stands where the Release field would: its label and one line that says why there is
 * nothing to pick, with a way to ask again when the read failed. Naming a Release is optional,
 * so none of these stops the change of stage.
 */
function ReleaseUnavailable({ onRetry, state }: ReleaseUnavailableProps) {
  const { t } = useTranslation();

  return (
    <div className="grid gap-2" data-state={state} data-testid="stage-release">
      <p className="text-sm leading-none font-medium">
        {t('Pages.Features.Stage.Form.Labels.release')}
      </p>
      <p
        className="text-[0.8rem] text-muted-foreground"
        role={state === 'loading' || state === 'failed' ? 'status' : undefined}
      >
        {t(UNAVAILABLE_KEYS[state])}
      </p>
      {state === 'failed' ? (
        <Button
          className="justify-self-start"
          onClick={onRetry}
          size="sm"
          type="button"
          variant="outline"
        >
          {t('Common.retry')}
        </Button>
      ) : null}
    </div>
  );
}

/**
 * The Release a change of stage came with: one of the organization's Releases that has a slug,
 * searched by its version, "None" until one is picked and again once it is taken back. The
 * value is the slug, which is what the API takes. Where the Releases cannot be listed (the
 * session may not, the read is on its way or failed, or there is none) the field says so in
 * its place.
 */
export const FeatureStageReleaseField = withForm({
  ...featureStageFormOpts,
  render: function FeatureStageReleaseFieldRender({ form }) {
    const { t } = useTranslation();
    const { releases, retry, state } = useFeatureReleases();

    if (state !== 'ready') {
      return <ReleaseUnavailable onRetry={retry} state={state} />;
    }

    // "None" has a text of its own: in French it agrees with "release", which is feminine.
    const none = t('Pages.Features.Stage.Form.Placeholders.release');

    return (
      <form.AppField name="releaseSlug">
        {(field) => (
          <field.ComboboxField
            clearLabel={none}
            clearable
            description={t('Pages.Features.Stage.Form.Descriptions.release')}
            getOptionLabel={(release: FeatureReleaseChoice) => release.version}
            getOptionValue={(release: FeatureReleaseChoice) => release.slug}
            label={t('Pages.Features.Stage.Form.Labels.release')}
            options={[...releases]}
            placeholder={none}
            searchPlaceholder={t(
              'Pages.Features.Stage.Release.searchPlaceholder',
            )}
          />
        )}
      </form.AppField>
    );
  },
});
