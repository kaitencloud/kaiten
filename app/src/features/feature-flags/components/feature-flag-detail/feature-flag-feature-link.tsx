import { useTranslation } from 'react-i18next';
import type { Feature } from '@/api-client';
import { Skeleton } from '@/components/ui/skeleton';
import {
  FeatureFlagRoleField,
  ReadProblem,
  UnlinkLinkButton,
  useFlagLinkOfFeature,
} from '@/domains/feature-catalog';
import { DetailCard } from '@/functionals/detail-card';

type FeatureFlagFeatureLinkProps = {
  feature: Feature;
  flagId: string;
  onUnlink: (feature: Feature) => void;
  /** The session may not write a Feature: the role is text, and there is no action. */
  readOnly: boolean;
};

// The role is not on the Feature: it is read from the Feature's links, with the states of that
// read in the place of the value.
function FlagLinkRole({
  feature,
  flagId,
  readOnly,
}: Omit<FeatureFlagFeatureLinkProps, 'onUnlink'>) {
  const { t } = useTranslation();
  const { error, link, retry, state } = useFlagLinkOfFeature(feature.slug, {
    id: flagId,
  });

  if (state === 'failed') {
    return (
      <ReadProblem
        error={error}
        onRetry={retry}
        testId="flag-link-role-problem"
        titleKey="Pages.FeatureFlags.Detail.Overview.feature.roleProblem"
      />
    );
  }
  if (state === 'ready' && !link) {
    return null;
  }

  return (
    <DetailCard.Row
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

/**
 * What the page of a flag does to the link to the Feature it serves: the role, edited where it is
 * shown, and the action that asks to end the link.
 */
export function FeatureFlagFeatureLink({
  feature,
  flagId,
  onUnlink,
  readOnly,
}: FeatureFlagFeatureLinkProps) {
  const { t } = useTranslation();

  return (
    <>
      <FlagLinkRole feature={feature} flagId={flagId} readOnly={readOnly} />
      {readOnly ? null : (
        <UnlinkLinkButton
          ariaLabel={t(
            'Pages.FeatureFlags.Detail.Overview.feature.unlinkAria',
            { name: feature.name },
          )}
          label={t('Pages.FeatureFlags.Detail.Overview.feature.unlink')}
          onUnlink={() => onUnlink(feature)}
        />
      )}
    </>
  );
}
