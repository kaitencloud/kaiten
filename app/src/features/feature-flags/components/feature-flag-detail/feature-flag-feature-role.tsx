import { useTranslation } from 'react-i18next';
import type { Feature } from '@/api-client';
import { Skeleton } from '@/components/ui/skeleton';
import {
  FeatureFlagRoleField,
  ReadProblem,
  useFlagLinkOfFeature,
} from '@/domains/feature-catalog';
import { DetailCard } from '@/functionals/detail-card';

type FeatureFlagFeatureRoleProps = {
  feature: Feature;
  flagId: string;
  /** The session may not write a Feature: the role is text. */
  readOnly: boolean;
};

/**
 * The role the Feature gives the flag, edited where it is shown, beside the stage of the Feature.
 * The role is not on the Feature: it is read from the Feature's links, with the states of that read
 * in the place of the value, and a read that failed on a line of its own.
 */
export function FeatureFlagFeatureRole({
  feature,
  flagId,
  readOnly,
}: FeatureFlagFeatureRoleProps) {
  const { t } = useTranslation();
  const { error, link, retry, state } = useFlagLinkOfFeature(feature.slug, {
    id: flagId,
  });

  if (state === 'failed') {
    return (
      <div className="basis-full">
        <ReadProblem
          error={error}
          onRetry={retry}
          testId="flag-link-role-problem"
          titleKey="Pages.FeatureFlags.Detail.Overview.feature.roleProblem"
        />
      </div>
    );
  }
  if (state === 'ready' && !link) {
    return null;
  }

  return (
    <DetailCard.Row
      // The value follows its label: the role is read with the stage, not at the end of the card.
      className="justify-start gap-2"
      label={t('Features.FeatureCatalog.roleField.label')}
      value={
        link ? (
          <FeatureFlagRoleField
            featureName={feature.name}
            featureSlug={feature.slug}
            link={link}
            readOnly={readOnly}
          />
        ) : (
          <Skeleton
            aria-busy="true"
            aria-label={t(
              'Pages.FeatureFlags.Detail.Overview.feature.roleLoading',
            )}
            className="h-5 w-24"
            role="status"
          />
        )
      }
    />
  );
}
