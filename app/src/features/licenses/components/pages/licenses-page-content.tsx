import { useSuspenseQuery } from '@tanstack/react-query';
import { Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Skeleton } from '@/components/ui/skeleton';
import { Page } from '@/functionals/page';
import { RouteTabs } from '@/functionals/route-tabs';
import { dataModelIcons } from '@/lib/data-model-icons';
import {
  licenseFamiliesQueryOptions,
  licensesWithInstancesQueryOptions,
} from '../../queries';
import type { LicensesPageSearch } from '../../schemas/license-matrix-search.schema';
import { LicenseList } from '../license-list';
import { LicenseMatrix } from '../matrix';

function LicensesListView() {
  const { data: licenses } = useSuspenseQuery(
    licensesWithInstancesQueryOptions,
  );
  const { data: families } = useSuspenseQuery(licenseFamiliesQueryOptions);

  return (
    <LicenseList families={families?.items ?? []} licenses={licenses ?? []} />
  );
}

function MatrixSkeleton() {
  return <Skeleton className="mt-6 h-96 w-full rounded-xl" />;
}

/**
 * The Licenses page: the list of the families and their versions, or the
 * matrix that compares them, one tab each. The tab is the search's `view`, so
 * the path of a version (`/catalog/licenses/$licenseSlug`) stays free.
 */
export function LicensesPageContent({
  search = {},
}: {
  search?: LicensesPageSearch;
}) {
  const { t } = useTranslation();
  const LicenseIcon = dataModelIcons.license;
  const tabs = [
    {
      id: 'list',
      label: t('Pages.Licenses.Matrix.Tabs.list'),
      to: '/catalog/licenses',
    },
    {
      id: 'matrix',
      label: t('Pages.Licenses.Matrix.Tabs.matrix'),
      search: { view: 'matrix' },
      to: '/catalog/licenses',
    },
  ];

  return (
    <Page className="h-full min-h-0 overflow-hidden">
      <Page.Header>
        <Page.Leading>
          <Page.Icon>
            <LicenseIcon className="size-8 text-primary-subtle-foreground" />
          </Page.Icon>
          <Page.Heading>
            <Page.Title>{t('Pages.Licenses.title')}</Page.Title>
            <Page.Subtitle>{t('Pages.Licenses.subtitle')}</Page.Subtitle>
          </Page.Heading>
        </Page.Leading>
      </Page.Header>
      <RouteTabs tabs={tabs} />
      <div className="flex-1 min-h-0">
        {search.view === 'matrix' ? (
          <Suspense fallback={<MatrixSkeleton />}>
            <LicenseMatrix search={search} />
          </Suspense>
        ) : (
          <LicensesListView />
        )}
      </div>
    </Page>
  );
}
