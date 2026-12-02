import { useTranslation } from 'react-i18next';
import type { Feature } from '@/api-client';
import {
  FeatureStageBadge,
  FeatureTargetLabel,
} from '@/domains/feature-catalog';
import { DetailCard } from '@/functionals/detail-card';
import { formatDate } from '@/lib/detail';
import { EMPTY_VALUE, EMPTY_VALUE_CLASS_NAME } from '../shared/empty-value';

type FeatureLifecycleCardProps = {
  feature: Feature;
};

/**
 * Where a Feature stands: the stage it is at and since when, and the stage and period its
 * target aims at, or that it has none. The target is drawn as it was set: nothing says it is
 * late or reached.
 */
export function FeatureLifecycleCard({ feature }: FeatureLifecycleCardProps) {
  const { i18n, t } = useTranslation();
  const locale = i18n.resolvedLanguage ?? 'en-US';

  return (
    <DetailCard>
      <DetailCard.Header>
        <DetailCard.Title>
          {t('Pages.Features.Detail.Lifecycle.title')}
        </DetailCard.Title>
        <DetailCard.Description>
          {t('Pages.Features.Detail.Lifecycle.description')}
        </DetailCard.Description>
      </DetailCard.Header>
      <DetailCard.Content>
        <DetailCard.Rows>
          <DetailCard.Row
            label={t('Pages.Features.Detail.Lifecycle.Fields.stage')}
            value={
              feature.stage ? (
                <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1">
                  <FeatureStageBadge stage={feature.stage} />
                  <span className="text-xs font-normal text-muted-foreground">
                    {t('Pages.Features.Detail.Lifecycle.since', {
                      date: formatDate(feature.stageSince, locale),
                    })}
                  </span>
                </div>
              ) : (
                EMPTY_VALUE
              )
            }
            valueClassName={feature.stage ? undefined : EMPTY_VALUE_CLASS_NAME}
          />
          <DetailCard.Row
            label={t('Pages.Features.Detail.Lifecycle.Fields.target')}
            value={
              <FeatureTargetLabel
                className="justify-end"
                target={feature.target}
              />
            }
          />
        </DetailCard.Rows>
      </DetailCard.Content>
    </DetailCard>
  );
}
