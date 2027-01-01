import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { FeatureEntitlementLink } from '@/api-client';
import { UnlinkLinkButton } from '@/domains/feature-catalog';
import {
  type ColumnDef,
  createActionsColumn,
  DataTable,
} from '@/functionals/table';
import type { EntitlementLinkRow } from '../../utils/feature-entitlement-links';
import {
  EntitlementCell,
  EntitlementTypeCell,
} from './feature-entitlement-link-cells';
import { FIRST_COLUMN_META } from './shared/first-column';
import { LinkedCell } from './shared/linked-cell';

type FeatureEntitlementLinksTableProps = {
  /** The session may write a Feature: live links can be unlinked. */
  mayWrite: boolean;
  onUnlink: (link: FeatureEntitlementLink) => void;
  rows: EntitlementLinkRow[];
};

// A link that ended is history: it reads muted.
const endedRowClassName = (row: EntitlementLinkRow) =>
  row.live ? undefined : 'text-muted-foreground';

const rowIdOf = (row: EntitlementLinkRow) => row.link.id;

/**
 * The links of a Feature to its entitlements, the live ones first and then, when they are asked
 * for, the ones that ended, muted and with nothing to do to them. The column of actions is there
 * for a session that may write a Feature only.
 */
export function FeatureEntitlementLinksTable({
  mayWrite,
  onUnlink,
  rows,
}: FeatureEntitlementLinksTableProps) {
  const { t } = useTranslation();
  const columns = useMemo<ColumnDef<EntitlementLinkRow>[]>(
    () => [
      {
        cell: ({ row }) => <EntitlementCell row={row.original} />,
        enableSorting: false,
        header: t(
          'Pages.Features.Detail.Links.Entitlements.Columns.entitlement',
        ),
        id: 'entitlement',
        meta: FIRST_COLUMN_META,
      },
      {
        cell: ({ row }) => <EntitlementTypeCell row={row.original} />,
        enableSorting: false,
        header: t('Pages.Features.Detail.Links.Entitlements.Columns.type'),
        id: 'type',
      },
      {
        cell: ({ row }) => (
          <LinkedCell kind="entitlement" link={row.original.link} />
        ),
        enableSorting: false,
        header: t('Pages.Features.Detail.Links.Entitlements.Columns.linked'),
        id: 'linked',
      },
      ...(mayWrite
        ? [
            createActionsColumn<EntitlementLinkRow>((row) =>
              row.live ? (
                <UnlinkLinkButton
                  ariaLabel={t(
                    'Pages.Features.Detail.Links.Entitlements.Actions.unlinkAria',
                    { name: row.link.entitlement.name },
                  )}
                  label={t(
                    'Pages.Features.Detail.Links.Entitlements.Actions.unlink',
                  )}
                  onUnlink={() => onUnlink(row.link)}
                />
              ) : null,
            ),
          ]
        : []),
    ],
    [mayWrite, onUnlink, t],
  );

  return (
    <DataTable
      columns={columns}
      data={rows}
      getRowClassName={endedRowClassName}
      getRowId={rowIdOf}
      pagination={false}
      variant="simple"
    />
  );
}
