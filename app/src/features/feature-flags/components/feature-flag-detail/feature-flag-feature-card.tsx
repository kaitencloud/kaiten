import { useTranslation } from 'react-i18next';
import type { FeatureFlag } from '@/api-client';
import { LinkedFeatures } from '@/domains/feature-catalog';
import { DetailCard } from '@/functionals/detail-card';

type FeatureFlagFeatureCardProps = {
  featureFlag: FeatureFlag;
};

/**
 * The Feature the flag serves, by its name and stage. A flag serves one Feature at a time, so
 * there is one at most; the read is read only, for the link is made and ended from the page of the
 * Feature. A session that may not list Features is told so here, and a read that fails stays in
 * this card.
 */
export function FeatureFlagFeatureCard({
  featureFlag,
}: FeatureFlagFeatureCardProps) {
  const { t } = useTranslation();

  if (!featureFlag.slug) {
    return null;
  }

  return (
    <DetailCard>
      <DetailCard.Header>
        <DetailCard.Title>
          {t('Pages.FeatureFlags.Detail.Overview.feature.title')}
        </DetailCard.Title>
        <DetailCard.Description>
          {t('Pages.FeatureFlags.Detail.Overview.feature.description')}
        </DetailCard.Description>
      </DetailCard.Header>
      <DetailCard.Content>
        <LinkedFeatures
          emptyText={t('Pages.FeatureFlags.Detail.Overview.feature.empty')}
          filter={{ flag: featureFlag.slug }}
          needsScopeText={t(
            'Pages.FeatureFlags.Detail.Overview.feature.needsScope',
          )}
        />
      </DetailCard.Content>
    </DetailCard>
  );
}
