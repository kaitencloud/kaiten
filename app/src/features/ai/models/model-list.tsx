import { Link } from '@tanstack/react-router';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Model } from '@/api-client';
import { GradientButton } from '@/components/gradient-button';
import { Button } from '@/components/ui/button';
import { useAiAccess, useAiNavigationContext } from '@/domains/ai-credits';
import {
  type FilterFieldDefinition,
  useFilterBuilder,
} from '@/functionals/filters';
import {
  type ColumnDef,
  createActionsColumn,
  DataTable,
  dataTableSortableHeader,
  FilterTableLayout,
} from '@/functionals/table';
import { ModelStatusToggle } from '../model-status-toggle';
import type { ModelStatusFilter } from '../pricing/rate-card-model';
import {
  ModelActions,
  ModelIdentity,
  ModelProvider,
  ModelRulesCount,
  ModelStatus,
  ModelVendorCost,
} from './model-cells';
import { ModelRemovalDialog } from './model-removal-dialog';

const FILTER_IDS = {
  modality: 'modality',
  search: 'query',
  status: 'status',
  vendor: 'vendor',
} as const;

// In the order of a model's life, not of the words.
const MODEL_STATUSES: readonly Model['status'][] = [
  'ACTIVE',
  'DEPRECATED',
  'ARCHIVED',
];

type ModelListProps = {
  models: readonly Model[];
  /** How many rules name a model; undefined where the rules are not read. */
  rulesOf: (model: Model) => number | undefined;
};

/** One option per distinct value, in alphabetical order of its label. */
function optionsOf(
  values: readonly string[],
  label: (value: string) => string,
) {
  return [...new Set(values)]
    .map((value) => ({ label: label(value), value }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * The catalogue as a list page like the others: the search and the Filter menu
 * (vendor, modality, status), the status toggle of the rate card, the calls to import
 * or make a model at the end of the row, and the table, sorted and paged in the
 * browser. The search matches the name, the identifier, the vendor and the
 * words shown for the modality and the status.
 */
export function ModelList({ models, rulesOf }: ModelListProps) {
  const { t } = useTranslation();
  const access = useAiAccess();
  const context = useAiNavigationContext();
  const [status, setStatus] = useState<ModelStatusFilter>('all');
  // The model whose deletion is open, by slug: the dialog reads the model
  // from the latest list, so an archive shows at once.
  const [removing, setRemoving] = useState<string | null>(null);
  const openRemoval = useCallback(
    (model: Model) => setRemoving(model.slug),
    [],
  );
  const removed = models.find((model) => model.slug === removing);
  const shown = useMemo(
    () =>
      status === 'all'
        ? [...models]
        : models.filter((model) => model.status !== 'ARCHIVED'),
    [models, status],
  );
  const modalityLabel = useCallback(
    (modality: string) => t(`AI.enums.${modality}`),
    [t],
  );
  const fields = useMemo<FilterFieldDefinition<Model>[]>(
    () => [
      {
        accessor: (model) => [
          model.name,
          model.slug,
          model.vendor,
          t(`AI.enums.${model.modality}`),
          t(`AI.enums.${model.status}`),
        ],
        id: FILTER_IDS.search,
        label: t('AI.Models.search'),
        placeholder: t('AI.Models.searchPlaceholder'),
        type: 'text',
      },
      {
        accessor: (model) => model.vendor,
        id: FILTER_IDS.vendor,
        label: t('AI.vendor'),
        options: optionsOf(
          models.map((model) => model.vendor),
          (vendor) => vendor,
        ),
        type: 'enum',
      },
      {
        accessor: (model) => model.modality,
        id: FILTER_IDS.modality,
        label: t('AI.modality'),
        options: optionsOf(
          models.map((model) => model.modality),
          modalityLabel,
        ),
        type: 'enum',
      },
      {
        accessor: (model) => model.status,
        id: FILTER_IDS.status,
        label: t('AI.status'),
        options: MODEL_STATUSES.map((value) => ({
          label: t(`AI.enums.${value}`),
          value,
        })),
        type: 'enum',
      },
    ],
    [models, modalityLabel, t],
  );
  const controller = useFilterBuilder({
    data: shown,
    debounceMs: 200,
    fields,
    pinnedFilterIds: [FILTER_IDS.search],
    // The search and the filters are values, valid for any set of models: the
    // status toggle and a refetch after an action must not wipe them.
    resetOnDataChange: false,
  });
  // The columns depend on the answer, not on `access`, which is new on every
  // render: new cells would replace the button a person has the focus on.
  const withActions = access.allows('getModel');
  const columns = useMemo<ColumnDef<Model>[]>(
    () => [
      {
        accessorFn: (model) => model.name,
        cell: ({ row }) => <ModelIdentity model={row.original} />,
        header: dataTableSortableHeader(t('AI.name')),
        id: 'name',
        meta: { defaultSort: 'asc' },
      },
      {
        accessorFn: (model) => model.vendor,
        cell: ({ row }) => <ModelProvider model={row.original} />,
        header: dataTableSortableHeader(t('AI.vendor')),
        id: 'vendor',
      },
      {
        accessorFn: (model) => model.status,
        cell: ({ row }) => <ModelStatus model={row.original} />,
        header: dataTableSortableHeader(t('AI.status')),
        id: 'status',
      },
      {
        cell: ({ row }) => <ModelVendorCost model={row.original} />,
        enableSorting: false,
        header: t('AI.Models.vendorCost'),
        id: 'vendorCost',
      },
      {
        accessorFn: (model) => rulesOf(model) ?? -1,
        cell: ({ row }) => (
          <ModelRulesCount count={rulesOf(row.original)} model={row.original} />
        ),
        header: dataTableSortableHeader(t('AI.Models.rules')),
        id: 'rules',
      },
      ...(withActions
        ? [
            createActionsColumn<Model>((model) => (
              <ModelActions model={model} onDelete={openRemoval} />
            )),
          ]
        : []),
    ],
    [openRemoval, rulesOf, t, withActions],
  );
  const mayCreate = access.allows('createModel');
  const mayImport = mayCreate && access.allows('listModels');

  return (
    <FilterTableLayout controller={controller}>
      <FilterTableLayout.Toolbar>
        <FilterTableLayout.ToolbarRow>
          <FilterTableLayout.Search filterId={FILTER_IDS.search}>
            <ModelStatusToggle value={status} onChange={setStatus} />
          </FilterTableLayout.Search>
          {mayCreate ? (
            <FilterTableLayout.Actions className="flex-wrap gap-2 md:flex-nowrap">
              {mayImport ? (
                <Button
                  nativeButton={false}
                  variant="outline"
                  render={<Link to="/ai/models/import" search={context} />}
                >
                  {t('AI.OpenRouter.importTitle')}
                </Button>
              ) : null}
              <GradientButton
                label={t('AI.Models.new')}
                link={{ to: '/ai/models/new', search: context }}
              />
            </FilterTableLayout.Actions>
          ) : null}
        </FilterTableLayout.ToolbarRow>
        <FilterTableLayout.Filters />
      </FilterTableLayout.Toolbar>
      <FilterTableLayout.Content>
        <DataTable
          className="h-full"
          columns={columns}
          data={controller.filteredData}
          emptyMessage={t(
            models.length === 0 ? 'AI.Models.empty' : 'AI.Models.noMatches',
          )}
          getRowId={(model) => model.slug}
          bodyScrollable
        />
      </FilterTableLayout.Content>
      {removed ? (
        <ModelRemovalDialog
          model={removed}
          rulesCount={rulesOf(removed)}
          onClose={() => setRemoving(null)}
        />
      ) : null}
    </FilterTableLayout>
  );
}
