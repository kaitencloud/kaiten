import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { FeatureFlagLink } from '@/api-client';
import {
  type ColumnDef,
  createActionsColumn,
  DataTable,
} from '@/functionals/table';
import type { FlagLinkRow } from '../../utils/feature-flag-links';
import {
  FlagBetaStageCell,
  FlagCell,
  FlagLinkedCell,
  FlagTypeCell,
} from './feature-flag-link-cells';
import { FeatureFlagRoleField, FlagRoleText } from './feature-flag-role-field';
import { UnlinkFeatureFlagButton } from './feature-flag-unlink-button';

type FeatureFlagLinksTableProps = {
  featureSlug: string;
  /** The session may write a Feature: roles are edited in place and live links can be unlinked. */
  mayWrite: boolean;
  onUnlink: (link: FeatureFlagLink) => void;
  rows: FlagLinkRow[];
};

// A link that ended is history: it reads muted.
const endedRowClassName = (row: FlagLinkRow) =>
  row.live ? undefined : 'text-muted-foreground';

const rowIdOf = (row: FlagLinkRow) => row.link.id;

/**
 * The links of a Feature to its flags, the live ones first and then, when they are asked for, the
 * ones that ended, muted and with nothing to do to them. The role of a live link is edited in
 * its cell by a session that may write; the column of actions is there for that session only.
 */
export function FeatureFlagLinksTable({
  featureSlug,
  mayWrite,
  onUnlink,
  rows,
}: FeatureFlagLinksTableProps) {
  const { t } = useTranslation();
  const columns = useMemo<ColumnDef<FlagLinkRow>[]>(
    () => [
      {
        cell: ({ row }) => <FlagCell row={row.original} />,
        enableSorting: false,
        header: t('Pages.Features.Detail.Links.Flags.Columns.flag'),
        id: 'flag',
      },
      {
        cell: ({ row }) => <FlagTypeCell row={row.original} />,
        enableSorting: false,
        header: t('Pages.Features.Detail.Links.Flags.Columns.type'),
        id: 'type',
      },
      {
        cell: ({ row }) =>
          row.original.live ? (
            <FeatureFlagRoleField
              featureSlug={featureSlug}
              link={row.original.link}
              readOnly={!mayWrite}
            />
          ) : (
            <FlagRoleText role={row.original.link.role} />
          ),
        enableSorting: false,
        header: t('Pages.Features.Detail.Links.Flags.Columns.role'),
        id: 'role',
      },
      {
        cell: ({ row }) => <FlagBetaStageCell row={row.original} />,
        enableSorting: false,
        header: t('Pages.Features.Detail.Links.Flags.Columns.betaStage'),
        id: 'betaStage',
      },
      {
        cell: ({ row }) => <FlagLinkedCell row={row.original} />,
        enableSorting: false,
        header: t('Pages.Features.Detail.Links.Flags.Columns.linked'),
        id: 'linked',
      },
      ...(mayWrite
        ? [
            createActionsColumn<FlagLinkRow>((row) =>
              row.live ? (
                <UnlinkFeatureFlagButton link={row.link} onUnlink={onUnlink} />
              ) : null,
            ),
          ]
        : []),
    ],
    [featureSlug, mayWrite, onUnlink, t],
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
