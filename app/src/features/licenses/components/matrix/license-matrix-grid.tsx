import { Plus } from 'lucide-react';
import { memo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  type LicenseWithPrices,
  useLicensesWithPrices,
} from '@/domains/billing';
import { MatrixGrid } from '@/functionals/matrix-grid';
import type { MatrixAddonIndex } from '../../hooks/use-license-matrix';
import type { MatrixColumn } from '../../utils/license-matrix-columns.utils';
import type {
  MatrixCellContext,
  MatrixRowGroup,
} from '../../utils/license-matrix-rows.utils';
import { countToDecide } from '../../utils/license-matrix-notes.utils';
import { LicenseMatrixColumnHead } from './license-matrix-column-head';
import { useLicenseMatrixEditing } from './license-matrix-editing-context';
import { LicenseMatrixGroup, matrixColumnKey } from './license-matrix-group';

type LicenseMatrixGridProps = {
  addons: MatrixAddonIndex | undefined;
  columns: MatrixColumn[];
  /** What the cells are read from: the grants and the notes as loaded, and the catalogue. */
  context: MatrixCellContext;
  /** What the body says when no row is left to show. */
  emptyMessage: string;
  groups: MatrixRowGroup[];
  /** Opens the dialog of a new licence; absent for a session that may not create one. */
  onNewLicense?: () => void;
  onPickVersion: (familyKey: string, versionSlug: string) => void;
  onToggleAllVersions: (familyKey: string) => void;
};

/** "+" at the right of the head: a new licence, as a new column. */
function NewLicenseCell({ onNewLicense }: { onNewLicense: () => void }) {
  const { t } = useTranslation();
  // Held while a save runs, as the rest of the grid is.
  const { locked } = useLicenseMatrixEditing();
  const label = t('Pages.Licenses.Matrix.NewLicense.open');

  return (
    <MatrixGrid.Cell className="w-12 px-2 py-2.5 align-top">
      <Button
        aria-label={label}
        className="size-7"
        disabled={locked}
        onClick={onNewLicense}
        size="icon"
        title={label}
        type="button"
        variant="outline"
      >
        <Plus aria-hidden="true" className="size-4" />
      </Button>
    </MatrixGrid.Cell>
  );
}

/**
 * The matrix: one column per licence version shown, one row per entitlement,
 * grouped by entitlement group. A group folds, and its heading says how many
 * of its rows each column includes.
 *
 * Drawn again only when what it is given changes: an edit draws the cell that
 * reads it from the buffer, not the grid (`LicenseMatrix` hands it stable
 * props, and reads no count of the buffer).
 */
export const LicenseMatrixGrid = memo(function LicenseMatrixGrid(
  props: LicenseMatrixGridProps,
) {
  const { t } = useTranslation();
  const { addons, columns, context } = props;
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const { data: priced } = useLicensesWithPrices();

  function toggle(key: string) {
    setFolded((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  function renderHead(column: MatrixColumn) {
    return (
      <MatrixGrid.ColumnHead key={matrixColumnKey(column)}>
        <LicenseMatrixColumnHead
          column={column}
          onPickVersion={props.onPickVersion}
          onToggleAllVersions={props.onToggleAllVersions}
          toDecide={countToDecide(context.notes.get(matrixColumnKey(column)))}
          priced={priced?.find(
            (item: LicenseWithPrices) => item.id === column.license.id,
          )}
        />
      </MatrixGrid.ColumnHead>
    );
  }

  function renderGroup(group: MatrixRowGroup) {
    return (
      <LicenseMatrixGroup
        addons={addons}
        columns={columns}
        context={context}
        group={group}
        key={group.key}
        onToggle={toggle}
        open={!folded.has(group.key)}
        trailingCell={Boolean(props.onNewLicense)}
      />
    );
  }

  // The "+" is a column of its own: every row has a cell under it, so the
  // table stays regular for a screen reader and the rows reach the edge.
  return (
    <MatrixGrid
      aria-label={t('Pages.Licenses.Matrix.region')}
      className="max-h-full"
      columns={columns.length + (props.onNewLicense ? 2 : 1)}
    >
      <MatrixGrid.Head>
        <MatrixGrid.Row>
          <MatrixGrid.Corner>
            <span className="font-medium text-foreground">
              {t('Pages.Licenses.Matrix.corner')}
            </span>
          </MatrixGrid.Corner>
          {columns.map(renderHead)}
          {props.onNewLicense ? (
            <NewLicenseCell onNewLicense={props.onNewLicense} />
          ) : null}
        </MatrixGrid.Row>
      </MatrixGrid.Head>
      <MatrixGrid.Body>
        {props.groups.length === 0 || columns.length === 0 ? (
          <MatrixGrid.Empty>{props.emptyMessage}</MatrixGrid.Empty>
        ) : (
          props.groups.map(renderGroup)
        )}
      </MatrixGrid.Body>
    </MatrixGrid>
  );
});
