import { useTranslation } from 'react-i18next';
import type { ComponentProps } from 'react';
import { Page } from '@/functionals/page';
import { dataModelIcons } from '@/lib/data-model-icons';
import { FeatureFlagList } from './feature-flag-list';

type FeatureFlagsPageContentProps = ComponentProps<typeof FeatureFlagList>;

export function FeatureFlagsPageContent(props: FeatureFlagsPageContentProps) {
  const { t } = useTranslation();
  const FeatureFlagIcon = dataModelIcons.featureFlag;
  return (
    <Page className="h-full min-h-0 overflow-hidden">
      <Page.Header>
        <Page.Leading>
          <Page.Icon>
            <FeatureFlagIcon className="size-8 text-primary-subtle-foreground" />
          </Page.Icon>
          <Page.Heading>
            <Page.Title>{t('Pages.FeatureFlags.title')}</Page.Title>
            <Page.Subtitle>{t('Pages.FeatureFlags.subtitle')}</Page.Subtitle>
          </Page.Heading>
        </Page.Leading>
      </Page.Header>
      <div className="flex-1 min-h-0">
        <FeatureFlagList {...props} />
      </div>
    </Page>
  );
}
