import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { FeatureReleaseLink } from '@/api-client';
import { UnlinkLinkButton } from '@/domains/feature-catalog';
import {
  type ColumnDef,
  createActionsColumn,
  DataTable,
} from '@/functionals/table';
import type { ReleaseLinkRow } from '../../utils/feature-release-links';
import { ReleaseCell } from './feature-release-link-cells';
import { FIRST_COLUMN_META } from './shared/first-column';
import { LinkedCell } from './shared/linked-cell';

type FeatureReleaseLinksTableProps = {
  /** The session may write a Feature: live links can be unlinked. */
  mayWrite: boolean;
  onUnlink: (link: FeatureReleaseLink) => void;
  rows: ReleaseLinkRow[];
};

// A link that ended is history: it reads muted.
const endedRowClassName = (row: ReleaseLinkRow) =>
  row.live ? undefined : 'text-muted-foreground';

const rowIdOf = (row: ReleaseLinkRow) => row.link.id;

/**
 * The links of a Feature to Releases, the live ones first and then, when they are asked for, the
 * ones that ended, muted and with nothing to do to them. The column of actions is there for a
 * session that may write a Feature only.
 */
export function FeatureReleaseLinksTable({
  mayWrite,
  onUnlink,
  rows,
}: FeatureReleaseLinksTableProps) {
  const { t } = useTranslation();
  const columns = useMemo<ColumnDef<ReleaseLinkRow>[]>(
    () => [
      {
        cell: ({ row }) => <ReleaseCell row={row.original} />,
        enableSorting: false,
        header: t('Pages.Features.Detail.Links.Releases.Columns.release'),
        id: 'release',
        meta: FIRST_COLUMN_META,
      },
      {
        cell: ({ row }) => (
          <LinkedCell kind="release" link={row.original.link} />
        ),
        enableSorting: false,
        header: t('Pages.Features.Detail.Links.Releases.Columns.linked'),
        id: 'linked',
      },
      ...(mayWrite
        ? [
            createActionsColumn<ReleaseLinkRow>((row) =>
              row.live ? (
                <UnlinkLinkButton
                  ariaLabel={t(
                    'Pages.Features.Detail.Links.Releases.Actions.unlinkAria',
                    { name: row.link.release.version },
                  )}
                  label={t(
                    'Pages.Features.Detail.Links.Releases.Actions.unlink',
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
