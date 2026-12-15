import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { Feature } from '@/api-client';
import {
  FeatureStageBadge,
  FeatureTargetLabel,
} from '@/domains/feature-catalog';
import {
  type ColumnDef,
  createActionsColumn,
  dataTableSortableHeader,
} from '@/functionals/table';
import { formatDate } from '@/lib/detail';
import { useFeatureWriteAccess } from '../../hooks/use-feature-write-access';
import {
  compareTargetPeriods,
  featureStageSortKey,
  featureTags,
  featureTargetSortKey,
} from '../../utils/feature-list';
import { EMPTY_VALUE, EMPTY_VALUE_CLASS_NAME } from '../shared/empty-value';
import { FeatureTags } from '../shared/feature-tags';
import { FeatureRowActions } from './feature-row-actions';

// How many tags a row draws before "+n" names the rest.
const TAGS_SHOWN = 2;

// A long name wraps inside the column instead of widening the table past the window, and so
// does a slug, which has no spaces: it breaks at its hyphens and, past them, wherever it must.
function NameCell({ feature }: { feature: Feature }) {
  return (
    <div className="max-w-sm min-w-0 whitespace-normal">
      <p className="font-medium wrap-anywhere">{feature.name}</p>
      <p className="font-mono text-xs wrap-break-word text-muted-foreground">
        {feature.slug}
      </p>
    </div>
  );
}

function TagsCell({ feature }: { feature: Feature }) {
  const tags = featureTags(feature);

  return tags.length > 0 ? (
    <FeatureTags limit={TAGS_SHOWN} tags={tags} />
  ) : (
    <span className={EMPTY_VALUE_CLASS_NAME}>{EMPTY_VALUE}</span>
  );
}

function DateCell({ locale, value }: { locale: string; value: string }) {
  return (
    <span className="text-sm whitespace-nowrap">
      {formatDate(value, locale)}
    </span>
  );
}

type FeaturesColumnsOptions = {
  /** Opens the dialog of a change of stage for the Feature of a row. */
  onChangeStage: (feature: Feature) => void;
};

/**
 * The columns of the list of Features: the name with its slug under it, the stage, the
 * target, the tags, since when the Feature is at its stage and when it was created. The
 * stages sort by lifecycle and the targets by the end of their period, each starting from the
 * first stage or the nearest period, a Feature with no target last in either direction. The
 * dates start from the latest. A session that may write a Feature has the actions of a row
 * after them.
 */
export function useFeaturesColumns({
  onChangeStage,
}: FeaturesColumnsOptions): ColumnDef<Feature>[] {
  const { i18n, t } = useTranslation();
  const locale = i18n.resolvedLanguage ?? 'en-US';
  const access = useFeatureWriteAccess();
  // There until the token says the session may not write a Feature: drawn once the scopes
  // are known, the column would rebuild the table under whatever is open.
  const withActions = access.isPending || access.allowed;

  return useMemo<ColumnDef<Feature>[]>(
    () => [
      {
        accessorFn: (feature) => feature.name,
        cell: ({ row }) => <NameCell feature={row.original} />,
        header: dataTableSortableHeader(t('Pages.Features.List.Columns.name')),
        id: 'name',
      },
      {
        accessorFn: featureStageSortKey,
        cell: ({ row }) => <FeatureStageBadge stage={row.original.stage} />,
        header: dataTableSortableHeader(t('Pages.Features.List.Columns.stage')),
        id: 'stage',
        sortDescFirst: false,
        sortUndefined: 'last',
      },
      {
        accessorFn: featureTargetSortKey,
        cell: ({ row }) => <FeatureTargetLabel target={row.original.target} />,
        header: dataTableSortableHeader(
          t('Pages.Features.List.Columns.target'),
        ),
        id: 'target',
        sortFn: (rowA, rowB) =>
          compareTargetPeriods(
            rowA.getValue<string>('target'),
            rowB.getValue<string>('target'),
          ),
        sortDescFirst: false,
        sortUndefined: 'last',
      },
      {
        accessorFn: (feature) => featureTags(feature).join(' '),
        cell: ({ row }) => <TagsCell feature={row.original} />,
        enableSorting: false,
        header: t('Pages.Features.List.Columns.tags'),
        id: 'tags',
      },
      {
        accessorFn: (feature) => Date.parse(feature.stageSince),
        cell: ({ row }) => (
          <DateCell locale={locale} value={row.original.stageSince} />
        ),
        header: dataTableSortableHeader(t('Pages.Features.List.Columns.since')),
        id: 'since',
      },
      {
        accessorFn: (feature) => Date.parse(feature.createdAt),
        cell: ({ row }) => (
          <DateCell locale={locale} value={row.original.createdAt} />
        ),
        header: dataTableSortableHeader(
          t('Pages.Features.List.Columns.created'),
        ),
        id: 'created',
      },
      ...(withActions
        ? [
            createActionsColumn<Feature>((feature) => (
              <FeatureRowActions
                feature={feature}
                onChangeStage={onChangeStage}
              />
            )),
          ]
        : []),
    ],
    [locale, onChangeStage, t, withActions],
  );
}
