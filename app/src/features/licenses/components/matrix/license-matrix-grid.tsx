import { Plus } from 'lucide-react';
import { useState } from 'react';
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
  MatrixGrantIndex,
  MatrixRowGroup,
} from '../../utils/license-matrix-rows.utils';
import {
  countToDecide,
  type MatrixNoteIndex,
} from '../../utils/license-matrix-notes.utils';
import { LicenseMatrixColumnHead } from './license-matrix-column-head';
import { LicenseMatrixGroup, matrixColumnKey } from './license-matrix-group';

type LicenseMatrixGridProps = {
  addons: MatrixAddonIndex | undefined;
  columns: MatrixColumn[];
  /** What the body says when no row is left to show. */
  emptyMessage: string;
  grants: MatrixGrantIndex;
  groups: MatrixRowGroup[];
  /** The notes of every version's cells, as loaded. */
  notes: MatrixNoteIndex;
  /** Opens the dialog of a new licence; absent for a session that may not create one. */
  onNewLicense?: () => void;
  onPickVersion: (familyKey: string, versionSlug: string) => void;
  onToggleAllVersions: (familyKey: string) => void;
};

/** "+" at the right of the head: a new licence, as a new column. */
function NewLicenseCell({ onNewLicense }: { onNewLicense: () => void }) {
  const { t } = useTranslation();
  const label = t('Pages.Licenses.Matrix.NewLicense.open');

  return (
    <MatrixGrid.Cell className="w-12 px-2 py-2.5 align-top">
      <Button
        aria-label={label}
        className="size-7"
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
 */
export function LicenseMatrixGrid(props: LicenseMatrixGridProps) {
  const { t } = useTranslation();
  const { addons, columns, grants, notes } = props;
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
          toDecide={countToDecide(notes.get(matrixColumnKey(column)))}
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
        grants={grants}
        group={group}
        key={group.key}
        notes={notes}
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
}
