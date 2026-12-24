import { GradientButton } from '@/components/gradient-button';
import {
  InstanceBillingCell,
  type InstancesBilling,
  useCanPerform,
} from '@/domains/billing';
import {
  InstanceLifecycleStageBadge,
  InstanceStatusBadge,
} from '@/domains/customer-management';
import { formatDate } from '@/lib/format-date';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { GetInstancesWithRelationsQuery } from '@/api-client/graphql/graphql';
import { type ColumnDef, TableCard } from '@/functionals/table';
import { dataModelIcons } from '@/lib/data-model-icons';
import { capitalizeFromUpperCase } from '@/lib/utils';

type InstanceRow = GetInstancesWithRelationsQuery['instances']['items'][number];

type CustomerInstancesCardProps = {
  /** The subscription of each instance, where billing is on and the session may read it: adds the Billing column. */
  billing?: InstancesBilling;
  customerSlug: string;
  instances: InstanceRow[];
};

export const CustomerInstancesCard = ({
  billing,
  customerSlug,
  instances,
}: CustomerInstancesCardProps) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const router = useRouter();
  const mayCreate = useCanPerform('instances.create');
  const InstanceIcon = dataModelIcons.instance;

  const getInstancePath = (instance: InstanceRow) =>
    router.buildLocation({
      to: '/customers/instances/$instanceSlug',
      params: { instanceSlug: instance.slug },
    }).pathname;

  const columns = useMemo<ColumnDef<InstanceRow>[]>(() => {
    const billingColumn: ColumnDef<InstanceRow> = {
      id: 'billing',
      header: t('Pages.Customers.Detail.instances.columns.billing'),
      cell: ({ row }) =>
        billing ? (
          <InstanceBillingCell
            billing={billing}
            instanceSlug={row.original.slug}
          />
        ) : null,
    };

    return [
      {
        accessorKey: 'name',
        header: t('Pages.Customers.Detail.instances.columns.name'),
        cell: ({ row }) => (
          <span className="font-medium">{row.original.name}</span>
        ),
      },
      {
        accessorKey: 'license',
        header: t('Pages.Customers.Detail.instances.columns.license'),
        cell: ({ row }) => row.original.license?.name ?? '—',
      },
      {
        accessorKey: 'type',
        header: t('Pages.Customers.Detail.instances.columns.type'),
        cell: ({ row }) =>
          row.original.license?.type
            ? t(
                `Pages.Licenses.Mutation.Form.Types.${capitalizeFromUpperCase(row.original.license.type)}`,
              )
            : '—',
      },
      // The same badges as the instances list: this card is where a
      // customer's instances are looked at first.
      {
        accessorKey: 'status',
        header: t('Pages.Customers.Detail.instances.columns.status'),
        cell: ({ row }) => <InstanceStatusBadge status={row.original.status} />,
      },
      {
        accessorKey: 'lifecycleStage',
        header: t('Pages.Customers.Detail.instances.columns.lifecycle'),
        cell: ({ row }) => (
          <InstanceLifecycleStageBadge stage={row.original.lifecycleStage} />
        ),
      },
      // The state of the subscription, where billing is on and the session may
      // read it: the same badge as the list of instances.
      ...(billing?.available ? [billingColumn] : []),
      {
        accessorKey: 'startLicenseDate',
        header: t('Pages.Customers.Detail.instances.columns.start'),
        cell: ({ row }) => (
          <span className="text-muted-foreground">
            {formatDate(row.original.startLicenseDate)}
          </span>
        ),
      },
      {
        accessorKey: 'endLicenseDate',
        header: t('Pages.Customers.Detail.instances.columns.end'),
        cell: ({ row }) => (
          <span className="text-muted-foreground">
            {formatDate(row.original.endLicenseDate)}
          </span>
        ),
      },
    ];
  }, [billing, t]);

  return (
    <TableCard>
      <TableCard.Header className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <TableCard.HeaderLeading>
          <TableCard.HeaderIcon>
            <InstanceIcon />
          </TableCard.HeaderIcon>
          <TableCard.HeaderHeading>
            <TableCard.HeaderTitle>
              {t('Pages.Customers.Detail.instances.title')}
            </TableCard.HeaderTitle>
            <TableCard.HeaderSubtitle>
              {t('Pages.Customers.Detail.instances.description')}
            </TableCard.HeaderSubtitle>
          </TableCard.HeaderHeading>
        </TableCard.HeaderLeading>

        {/* A session that may not write instances is offered no way to make one. */}
        <TableCard.HeaderActions>
          {mayCreate ? (
            <div data-tour="new-instance">
              <GradientButton
                label={t('Pages.Customers.Instances.Mutation.titleNew')}
                onClick={() => {
                  navigate({
                    to: '/customers/$customerSlug/instances/new',
                    params: { customerSlug },
                  });
                }}
              />
            </div>
          ) : null}
        </TableCard.HeaderActions>
      </TableCard.Header>
      <TableCard.Table
        columns={columns}
        data={instances}
        variant="simple"
        getPath={getInstancePath}
        emptyMessage={t('Pages.Customers.Detail.instances.empty')}
      />
    </TableCard>
  );
};
