import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useTranslation } from 'react-i18next';
import { formatDetailDateTime } from '@/lib/detail';
import { useSaveFeatureFlagFields } from '../../hooks/use-save-feature-flag-fields';
import { useFeatureFlagDetailContext } from './context';
import { FeatureFlagBetaCard } from './feature-flag-beta-card';
import { FeatureFlagFeatureCard } from './feature-flag-feature-card';
import { FeatureFlagGeneralCard } from './feature-flag-general-card';
import {
  DistributionBars,
  getDefaultVariantTypeLabel,
  InfoRow,
  toPrettyJson,
} from './shared';

export function FeatureFlagDetailOverviewTab() {
  const { t } = useTranslation();
  const { defaultDistributionTotal, featureFlag, locale } =
    useFeatureFlagDetailContext();
  // The configure page holds the variants, the default strategy and the
  // targeting rules; what the flag is, its status and its beta stage are
  // edited here, in place.
  const onSaveFields = useSaveFeatureFlagFields(featureFlag);

  return (
    // The third column spans the two rows beside it, for it is often longer than the general card:
    // the cards under that one follow it without a hole, and the second row takes what is left.
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-3 xl:grid-rows-[auto_1fr]">
      <FeatureFlagGeneralCard onSaveFields={onSaveFields} />
      <div className="grid grid-cols-1 gap-4 xl:row-span-2">
        <FeatureFlagFeatureCard featureFlag={featureFlag} />
        <FeatureFlagBetaCard
          featureFlag={featureFlag}
          onSaveFields={onSaveFields}
        />
      </div>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2 xl:col-span-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">
              {t('Pages.FeatureFlags.Detail.Overview.defaultVariant.title')}
            </CardTitle>
            <CardDescription>
              {t(
                'Pages.FeatureFlags.Detail.Overview.defaultVariant.description',
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center gap-2">
              <Badge variant="outline">
                {getDefaultVariantTypeLabel(
                  featureFlag.default_variant.type,
                  t,
                )}
              </Badge>
              {defaultDistributionTotal !== null ? (
                <Badge
                  variant={
                    defaultDistributionTotal === 100 ? 'success' : 'destructive'
                  }
                >
                  {t(
                    'Pages.FeatureFlags.Detail.Overview.defaultVariant.total',
                    {
                      count: defaultDistributionTotal,
                    },
                  )}
                </Badge>
              ) : null}
            </div>

            {featureFlag.default_variant.type === 'basic' ? (
              <div className="rounded-md border p-3 text-sm">
                {t(
                  'Pages.FeatureFlags.Detail.Overview.defaultVariant.basicValue',
                  {
                    variant: featureFlag.default_variant.value,
                  },
                )}
              </div>
            ) : null}

            {featureFlag.default_variant.type === 'rollout_date' ? (
              <div className="grid gap-3 md:grid-cols-2">
                <InfoRow
                  label={t(
                    'Pages.FeatureFlags.Detail.Overview.defaultVariant.start',
                  )}
                  value={`${formatDetailDateTime(featureFlag.default_variant.start.date, locale)} (${featureFlag.default_variant.start.percentage}%)`}
                />
                <InfoRow
                  label={t(
                    'Pages.FeatureFlags.Detail.Overview.defaultVariant.end',
                  )}
                  value={`${formatDetailDateTime(featureFlag.default_variant.end.date, locale)} (${featureFlag.default_variant.end.percentage}%)`}
                />
              </div>
            ) : null}

            {featureFlag.default_variant.type === 'rollout_percentage' ? (
              <DistributionBars
                distribution={featureFlag.default_variant.distribution}
              />
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg">
              {t('Pages.FeatureFlags.Detail.Overview.metadata.title')}
            </CardTitle>
            <CardDescription>
              {t('Pages.FeatureFlags.Detail.Overview.metadata.description')}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {Object.keys(featureFlag.metadata).length > 0 ? (
              <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">
                {toPrettyJson(featureFlag.metadata)}
              </pre>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t('Pages.FeatureFlags.Detail.Overview.metadata.empty')}
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
