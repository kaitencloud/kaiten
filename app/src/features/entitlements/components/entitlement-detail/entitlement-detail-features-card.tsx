import { useTranslation } from 'react-i18next';
import type { Entitlement } from '@/api-client';
import { LinkedFeatures } from '@/domains/feature-catalog';
import { DetailCard } from '@/functionals/detail-card';

// The Features that show before "Show n more", as the licenses above them.
const PREVIEW_SIZE = 5;

type EntitlementDetailFeaturesCardProps = {
  /** A combined entitlement is never granted, so no Feature is linked to it and none is asked for. */
  combined?: boolean;
  entitlement: Entitlement;
};

/**
 * The Features linked to the entitlement, each by its name and stage: what a customer who is granted
 * it has. It is read only, for a link is made and ended from the page of the Feature. A session that
 * may not list Features is told so here, and a read that fails stays in this card.
 */
export function EntitlementDetailFeaturesCard({
  combined = false,
  entitlement,
}: EntitlementDetailFeaturesCardProps) {
  const { t } = useTranslation();

  if (!entitlement.slug) {
    return null;
  }

  return (
    <DetailCard>
      <DetailCard.Header>
        <DetailCard.Title>
          {t('Pages.Entitlements.Detail.Overview.features.title')}
        </DetailCard.Title>
        <DetailCard.Description>
          {t('Pages.Entitlements.Detail.Overview.features.description')}
        </DetailCard.Description>
      </DetailCard.Header>
      <DetailCard.Content>
        {combined ? (
          <p className="text-sm text-muted-foreground">
            {t('Pages.Entitlements.Detail.Overview.features.emptyCombined')}
          </p>
        ) : (
          <LinkedFeatures
            emptyText={t('Pages.Entitlements.Detail.Overview.features.empty')}
            filter={{ entitlement: entitlement.slug }}
            needsScopeText={t(
              'Pages.Entitlements.Detail.Overview.features.needsScope',
            )}
            previewSize={PREVIEW_SIZE}
          />
        )}
      </DetailCard.Content>
    </DetailCard>
  );
}
