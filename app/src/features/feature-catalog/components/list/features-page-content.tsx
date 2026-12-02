import { useSuspenseQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Page } from '@/functionals/page';
import { dataModelIcons } from '@/lib/data-model-icons';
import { featuresQueryOptions } from '../../queries';
import { FeatureList } from './feature-list';

type FeaturesPageContentProps = {
  /** What the route draws over the page, such as a dialog. */
  children?: ReactNode;
};

/**
 * The page of the Features: every Feature of the organization, to search, to filter, to sort
 * and to open. The route loads the list, like the other list pages load theirs, and the list
 * filters, sorts and pages it.
 */
export function FeaturesPageContent({ children }: FeaturesPageContentProps) {
  const { t } = useTranslation();
  const { data } = useSuspenseQuery(featuresQueryOptions);
  const FeatureIcon = dataModelIcons.feature;

  return (
    <Page className="h-full min-h-0 overflow-hidden">
      <Page.Header>
        <Page.Leading>
          <Page.Icon>
            <FeatureIcon className="size-8 text-primary-subtle-foreground" />
          </Page.Icon>
          <Page.Heading>
            <Page.Title>{t('Pages.Features.title')}</Page.Title>
            <Page.Subtitle>{t('Pages.Features.subtitle')}</Page.Subtitle>
          </Page.Heading>
        </Page.Leading>
      </Page.Header>
      <div className="min-h-0 flex-1">
        <FeatureList features={data.items} />
      </div>
      {children}
    </Page>
  );
}
