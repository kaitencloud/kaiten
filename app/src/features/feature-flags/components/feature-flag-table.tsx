import { useRouter } from '@tanstack/react-router';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import {
  type ColumnDef,
  DataTable,
  dataTableSortableHeader,
  TableJsonDialog,
} from '@/functionals/table';
import { cn } from '@/lib/utils';
import type { FlagReading } from '../logic/flag-signals';
import { FlagRuleLadder } from './flag-rule-ladder';
import { FlagEvaluationDisplay } from './flag-evaluation-display';
import { FlagSignalBadges } from './flag-signal-badges';
import { VariantsListDisplay } from './variant-display';

type FeatureFlagsTableProps = {
  rows: FlagReading[];
  now: Date;
  evaluationsAvailable: boolean;
  className?: string;
};

export function FeatureFlagsTable({
  rows,
  now,
  evaluationsAvailable,
  className,
}: FeatureFlagsTableProps) {
  const router = useRouter();
  const { t } = useTranslation();
  const columns = useMemo<ColumnDef<FlagReading>[]>(() => {
    const header = (
      name:
        | 'name'
        | 'type'
        | 'enabled'
        | 'variants'
        | 'targetings'
        | 'metadata',
    ) =>
      dataTableSortableHeader<FlagReading>(
        t(`Pages.FeatureFlags.Table.Columns.${name}`),
      );
    const result: ColumnDef<FlagReading>[] = [
      {
        id: 'name',
        accessorFn: (row) => row.flag.name,
        header: header('name'),
        cell: ({ row }) => (
          <div className="space-y-1">
            <p className="font-medium">{row.original.flag.name}</p>
            <p className="font-mono text-xs text-muted-foreground">
              {row.original.flag.slug}
            </p>
          </div>
        ),
      },
      {
        id: 'type',
        accessorFn: (row) => row.flag.type,
        header: header('type'),
        cell: ({ row }) => (
          <Badge variant="outline" className="capitalize">
            {row.original.flag.type}
          </Badge>
        ),
      },
      {
        id: 'enabled',
        accessorFn: (row) => row.flag.enabled,
        header: header('enabled'),
        cell: ({ row }) => (
          <Badge variant={row.original.flag.enabled ? 'success' : 'secondary'}>
            {t(
              `Pages.FeatureFlags.Card.${row.original.flag.enabled ? 'enabled' : 'disabled'}`,
            )}
          </Badge>
        ),
      },
      {
        id: 'variants',
        accessorFn: (row) => row.flag.variants?.length ?? 0,
        header: header('variants'),
        cell: ({ row }) => (
          <VariantsListDisplay
            variants={row.original.flag.variants}
            type={row.original.flag.type}
          />
        ),
      },
      {
        id: 'targetings',
        accessorFn: (row) => row.flag.targetings?.length ?? 0,
        header: header('targetings'),
        cell: ({ row }) => (
          <FlagRuleLadder flag={row.original.flag} now={now} />
        ),
        meta: { cellClassName: 'min-w-64 max-w-sm whitespace-normal' },
      },
      {
        id: 'signals',
        accessorFn: (row) => row.attention,
        header: dataTableSortableHeader<FlagReading>(
          t('Pages.FeatureFlags.Table.Columns.signals'),
        ),
        sortFn: (a, b) => a.original.attention - b.original.attention,
        meta: {
          defaultSort: 'desc',
          cellClassName: 'min-w-44 max-w-64 whitespace-normal',
        },
        cell: ({ row }) => (
          <FlagSignalBadges
            signals={row.original.signals}
            reasons={row.original.reasons}
          />
        ),
      },
    ];
    if (evaluationsAvailable)
      result.push({
        id: 'evaluations',
        accessorFn: (row) => row.evaluation?.count,
        sortUndefined: 'last',
        header: dataTableSortableHeader<FlagReading>(
          t('Pages.FeatureFlags.Attention.evaluations.title'),
          t('Pages.FeatureFlags.Attention.evaluations.floor'),
        ),
        cell: ({ row }) => (
          <FlagEvaluationDisplay evaluation={row.original.evaluation} />
        ),
      });
    result.push({
      id: 'metadata',
      accessorFn: (row) => JSON.stringify(row.flag.metadata),
      header: header('metadata'),
      meta: { hiddenByDefault: true },
      cell: ({ row }) => (
        <TableJsonDialog
          title={t('Pages.FeatureFlags.Table.Dialogs.metadataTitle')}
          description={t(
            'Pages.FeatureFlags.Table.Dialogs.metadataDescription',
          )}
          triggerAriaLabel={t(
            'Pages.FeatureFlags.Table.Dialogs.metadataTrigger',
          )}
          value={row.original.flag.metadata}
        />
      ),
    });
    return result;
  }, [t, now, evaluationsAvailable]);
  const getFeatureFlagPath = ({ flag }: FlagReading) =>
    flag.slug
      ? router.buildLocation({
          to: '/feature-flags/$featureFlagSlug',
          params: { featureFlagSlug: flag.slug },
        }).pathname
      : undefined;
  return (
    <DataTable
      className={cn('h-full', className)}
      columns={columns}
      data={rows}
      getPath={getFeatureFlagPath}
      bodyScrollable
    />
  );
}
