import { useSuspenseQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { List, Table2 } from 'lucide-react';
import { type ReactNode, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Skeleton } from '@/components/ui/skeleton';
import { ViewSwitch } from '@/components/view-switch';
import { Page } from '@/functionals/page';
import { dataModelIcons } from '@/lib/data-model-icons';
import {
  licenseFamiliesQueryOptions,
  licensesWithInstancesQueryOptions,
} from '../../queries';
import type { LicensesPageSearch } from '../../schemas/license-matrix-search.schema';
import { LicenseList } from '../license-list';
import { LicenseMatrix } from '../matrix';

function LicensesListView({ viewSwitch }: { viewSwitch: ReactNode }) {
  const { data: licenses } = useSuspenseQuery(
    licensesWithInstancesQueryOptions,
  );
  const { data: families } = useSuspenseQuery(licenseFamiliesQueryOptions);

  return (
    <LicenseList
      families={families?.items ?? []}
      licenses={licenses ?? []}
      viewSwitch={viewSwitch}
    />
  );
}

// While the matrix loads the switch is already where the matrix's toolbar will have it.
function MatrixSkeleton({ viewSwitch }: { viewSwitch: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 pt-6">
      <div className="flex items-center justify-end">{viewSwitch}</div>
      <Skeleton className="h-96 w-full rounded-xl" />
    </div>
  );
}

/**
 * The Licenses page: the list of the families and their versions, or the
 * matrix that compares them, two views of the same licences chosen with the
 * switch of the views. The view is the search's `view`, so the path of a
 * version (`/catalog/licenses/$licenseSlug`) stays free; the list is the page
 * without it.
 *
 * The switch is the first thing of the right end of the toolbar of each view,
 * left of its last button: "New License" in the list, the export in the matrix.
 * It is the page's, drawn into each view's toolbar, so it is on the same line
 * whichever view is shown and takes the focus back when it is drawn again.
 */
export function LicensesPageContent({
  search = {},
}: {
  search?: LicensesPageSearch;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const LicenseIcon = dataModelIcons.license;
  const view = search.view === 'matrix' ? 'matrix' : 'list';
  const viewSwitch = (
    <ViewSwitch
      label={t('Pages.Licenses.Views.label')}
      onChange={(next) =>
        void navigate({
          search: next === 'matrix' ? { view: 'matrix' } : {},
          to: '/catalog/licenses',
        })
      }
      value={view}
      views={[
        { icon: List, id: 'list', label: t('Pages.Licenses.Views.list') },
        {
          icon: Table2,
          id: 'matrix',
          label: t('Pages.Licenses.Views.matrix'),
        },
      ]}
    />
  );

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
      <div className="flex-1 min-h-0">
        {view === 'matrix' ? (
          <Suspense fallback={<MatrixSkeleton viewSwitch={viewSwitch} />}>
            <LicenseMatrix search={search} viewSwitch={viewSwitch} />
          </Suspense>
        ) : (
          <LicensesListView viewSwitch={viewSwitch} />
        )}
      </div>
    </Page>
  );
}
