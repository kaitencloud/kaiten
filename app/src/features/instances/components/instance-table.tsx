import { useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { type ReactNode, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { GradientButton } from '@/components/gradient-button';
import {
  type InstancesBilling,
  useActionAccess,
  useCanPerform,
} from '@/domains/billing';
import {
  type InstanceSignals,
  matchesSignal,
  type SignalKey,
} from '@/domains/instance-signals';
import { metadataFieldsActiveQueryOptions } from '@/domains/metadata-fields';
import {
  type FilterFieldDefinition,
  useFilterBuilder,
} from '@/functionals/filters';
import {
  buildFiltersFromSchema,
  type MetadataFieldDescriptor,
} from '@/functionals/metadata-fields';
import { DataTable, FilterTableLayout } from '@/functionals/table';
import {
  getInstanceStatusFilterOptions,
  getLifecycleStageLabel,
} from '@/domains/customer-management';
import { signalFilterFields } from './instance-signals/signal-filters';
import {
  createColumns,
  extraMetadataKeys,
  type InstanceRow,
  instanceMetadataAccessor,
} from './instance-table-columns';

type InstancesTableProps = {
  /** The signal the counts above the list narrowed it to, if any. */
  activeSignal?: SignalKey;
  /** The subscription of each instance, where billing is on and the session may read it: adds the Billing column. */
  billing?: InstancesBilling;
  instances: InstanceRow[];
  /** The period the standing is read over, on the toolbar's line after the search, Filter and Columns. */
  period?: ReactNode;
  /**
   * The dates and the standing of each instance: adds the end of the term, then,
   * where billing and the dashboard summary can be read, the dates of the
   * subscription, the standing and the last activity. Without it the list keeps
   * the columns it had.
   */
  signals?: InstanceSignals;
};

// One array stands for "no field declared", while the list loads and once it
// has loaded empty: a second empty array would rebuild the columns and the
// filters, and close a metadata dialog opened in the meantime.
const NO_METADATA_FIELDS: MetadataFieldDescriptor[] = [];

export const InstancesTable = ({
  activeSignal,
  billing,
  instances,
  period,
  signals,
}: InstancesTableProps) => {
  const { t } = useTranslation();
  const mayCreate = useCanPerform('instances.create');
  const deploy = useActionAccess('instance.update');
  const deletion = useActionAccess('instances.delete');
  // The column of actions is there until the token says the session may do none of them:
  // drawn once the scopes are known it would rebuild the columns under whatever is open.
  const withActions = deploy.isPending || deploy.allowed || deletion.allowed;
  const router = useRouter();

  // Soft-fetch the active MetadataField list. As on the DZ page, a
  // missing or 403'd response is treated as "no schema declared" so the
  // table falls back to its pre-schema raw-JSON view rather than
  // breaking the page entirely.
  const { data: metadataFieldsData } = useQuery(
    metadataFieldsActiveQueryOptions('INSTANCE'),
  );
  const metadataFields = useMemo<MetadataFieldDescriptor[]>(
    () =>
      metadataFieldsData?.length ? metadataFieldsData : NO_METADATA_FIELDS,
    [metadataFieldsData],
  );

  // Only surface the "Extra metadata" column when at least one instance
  // carries metadata not covered by an active field — i.e. a sign the schema
  // is incomplete. A fully-declared table stays clean.
  const showExtraMetadata = useMemo(
    () =>
      instances.some(
        (instance) =>
          extraMetadataKeys(instanceMetadataAccessor(instance), metadataFields)
            .length > 0,
      ),
    [instances, metadataFields],
  );

  const columns = useMemo(
    () =>
      createColumns(
        t,
        metadataFields,
        showExtraMetadata,
        billing,
        withActions,
        signals,
      ),
    [t, metadataFields, showExtraMetadata, billing, withActions, signals],
  );

  const customerOptions = useMemo(() => {
    return [...new Set(instances.map((instance) => instance.customer.name))]
      .sort()
      .map((name) => ({
        label: name,
        value: name,
      }));
  }, [instances]);

  const licenseOptions = useMemo(() => {
    return [...new Set(instances.map((instance) => instance.license.name))]
      .sort()
      .map((name) => ({
        label: name,
        value: name,
      }));
  }, [instances]);
  const statusOptions = useMemo(() => getInstanceStatusFilterOptions(t), [t]);

  // Lifecycle stage is free-form, so the filter options come from the values
  // actually present in the data (defaults get translated labels, custom
  // values are shown verbatim).
  const lifecycleStageOptions = useMemo(() => {
    return [
      ...new Set(
        instances
          .map((instance) => instance.lifecycleStage)
          .filter((stage): stage is string => Boolean(stage)),
      ),
    ]
      .sort()
      .map((stage) => ({
        label: getLifecycleStageLabel(t, stage),
        value: stage,
      }));
  }, [instances, t]);

  const filterFields = useMemo<FilterFieldDefinition<InstanceRow>[]>(
    () => [
      {
        id: 'name',
        label: t('Pages.Customers.Instances.Table.Columns.name', 'Name'),
        type: 'text',
        accessor: (instance) => instance.name,
        placeholder: t('Pages.Customers.Instances.Table.Columns.name', 'Name'),
      },
      {
        id: 'description',
        label: t(
          'Pages.Customers.Instances.Table.Columns.description',
          'Description',
        ),
        type: 'text',
        accessor: (instance) => instance.description ?? '',
      },
      {
        id: 'customer',
        label: t(
          'Pages.Customers.Instances.Table.Columns.customer',
          'Customer',
        ),
        type: 'enum',
        accessor: (instance) => instance.customer.name,
        options: customerOptions,
      },
      {
        id: 'license',
        label: t('Pages.Customers.Instances.Table.Columns.license', 'License'),
        type: 'enum',
        accessor: (instance) => instance.license.name,
        options: licenseOptions,
      },
      {
        id: 'status',
        label: t('Pages.Customers.Instances.Table.Columns.status', 'Status'),
        type: 'enum',
        accessor: (instance) => instance.status,
        options: statusOptions,
      },
      {
        id: 'lifecycleStage',
        label: t(
          'Pages.Customers.Instances.Table.Columns.lifecycleStage',
          'Lifecycle',
        ),
        type: 'enum',
        accessor: (instance) => instance.lifecycleStage ?? '',
        options: lifecycleStageOptions,
      },
      ...(signals ? signalFilterFields(t, signals) : []),
      ...buildFiltersFromSchema<InstanceRow>(
        metadataFields,
        instanceMetadataAccessor,
      ),
    ],
    [
      signals,
      customerOptions,
      licenseOptions,
      metadataFields,
      statusOptions,
      lifecycleStageOptions,
      t,
    ],
  );

  const filterController = useFilterBuilder({
    data: instances,
    fields: filterFields,
    pinnedFilterIds: ['name'],
    debounceMs: 200,
    resetOnDataChange: true,
  });

  // The counts narrow the rows the filters left, through the predicate that counts
  // them. One whose read is missing narrows nothing.
  const rows = useMemo(
    () =>
      signals && activeSignal && signals.keys.includes(activeSignal)
        ? filterController.filteredData.filter((instance) =>
            matchesSignal(signals.rowOf(instance), activeSignal),
          )
        : filterController.filteredData,
    [activeSignal, filterController.filteredData, signals],
  );

  const getInstancePath = (instance: InstanceRow) =>
    router.buildLocation({
      to: '/customers/instances/$instanceSlug',
      params: { instanceSlug: instance.slug },
    }).pathname;

  return (
    <FilterTableLayout
      columnChooser="instances"
      controller={filterController}
      stacked
    >
      <FilterTableLayout.Toolbar>
        <FilterTableLayout.ToolbarRow>
          <FilterTableLayout.Search filterId="name" trailing={period} />
          <FilterTableLayout.Actions>
            {mayCreate ? (
              <GradientButton
                to="/customers/instances/new"
                label={t('Pages.Customers.Instances.Mutation.titleNew')}
              />
            ) : null}
          </FilterTableLayout.Actions>
        </FilterTableLayout.ToolbarRow>
        <FilterTableLayout.Filters />
      </FilterTableLayout.Toolbar>

      <FilterTableLayout.Content>
        <DataTable
          className="h-full"
          columns={columns}
          data={rows}
          getPath={getInstancePath}
          bodyScrollable
        />
      </FilterTableLayout.Content>
    </FilterTableLayout>
  );
};
