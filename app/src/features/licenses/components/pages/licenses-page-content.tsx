import { useSuspenseQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { List, Table2 } from 'lucide-react';
import { type ReactNode, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Skeleton } from '@/components/ui/skeleton';
import { GradientButton } from '@/components/gradient-button';
import { ViewSwitch } from '@/components/view-switch';
import { useCanPerform } from '@/domains/billing';
import { Page } from '@/functionals/page';
import { FilterTableLayout } from '@/functionals/table';
import { dataModelIcons } from '@/lib/data-model-icons';
import {
  licenseFamiliesQueryOptions,
  licensesWithInstancesQueryOptions,
} from '../../queries';
import type { LicensesPageSearch } from '../../schemas/license-matrix-search.schema';
import { LicenseList } from '../license-list';
import { LicenseMatrix } from '../matrix';

function LicensesListView({ actions }: { actions: ReactNode }) {
  const { data: licenses } = useSuspenseQuery(
    licensesWithInstancesQueryOptions,
  );
  const { data: families } = useSuspenseQuery(licenseFamiliesQueryOptions);

  return (
    <LicenseList
      families={families?.items ?? []}
      licenses={licenses ?? []}
      actions={actions}
    />
  );
}

// While the matrix loads the actions are already where the matrix's toolbar will have them.
function MatrixSkeleton({ actions }: { actions: ReactNode }) {
  return (
    <div className="flex flex-col pt-6">
      <div className="flex items-center justify-end gap-2">{actions}</div>
      <FilterTableLayout.Content>
        <Skeleton className="h-96 w-full rounded-xl" />
      </FilterTableLayout.Content>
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
 * The page's actions, the switch of the views then "New License", are at the
 * right end of the toolbar of each view, drawn into it, so that they sit at the same
 * place whichever view is shown, and the switch takes the focus back when it is
 * drawn again. The matrix's export is on their left.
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
  const mayCreate = useCanPerform('license.create');
  // The actions of the page, the same in both views: the switch, then the button that
  // creates a licence, so that both sit where they are when the view changes.
  const actions = (
    <>
      <div className="shrink-0" data-tour="license-view-switch">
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
      </div>
      {mayCreate ? (
        <GradientButton
          label={t('Pages.Licenses.Mutation.titleNew')}
          to="/catalog/licenses/new"
        />
      ) : null}
    </>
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
          <Suspense fallback={<MatrixSkeleton actions={actions} />}>
            <LicenseMatrix actions={actions} search={search} />
          </Suspense>
        ) : (
          <LicensesListView actions={actions} />
        )}
      </div>
    </Page>
  );
}
