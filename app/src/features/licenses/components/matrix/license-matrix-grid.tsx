import { useState } from 'react';
import { useTranslation } from 'react-i18next';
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
import { LicenseMatrixColumnHead } from './license-matrix-column-head';
import { LicenseMatrixGroup, matrixColumnKey } from './license-matrix-group';

type LicenseMatrixGridProps = {
  addons: MatrixAddonIndex | undefined;
  columns: MatrixColumn[];
  /** What the body says when no row is left to show. */
  emptyMessage: string;
  grants: MatrixGrantIndex;
  groups: MatrixRowGroup[];
  onPickVersion: (familyKey: string, versionSlug: string) => void;
  onToggleAllVersions: (familyKey: string) => void;
};

/**
 * The matrix: one column per licence version shown, one row per entitlement,
 * grouped by entitlement group. A group folds, and its heading says how many
 * of its rows each column includes.
 */
export function LicenseMatrixGrid(props: LicenseMatrixGridProps) {
  const { t } = useTranslation();
  const { addons, columns, grants } = props;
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
        onToggle={toggle}
        open={!folded.has(group.key)}
      />
    );
  }

  return (
    <MatrixGrid
      aria-label={t('Pages.Licenses.Matrix.region')}
      className="max-h-full"
      columns={columns.length + 1}
    >
      <MatrixGrid.Head>
        <MatrixGrid.Row>
          <MatrixGrid.Corner>
            <span className="font-medium text-foreground">
              {t('Pages.Licenses.Matrix.corner')}
            </span>
          </MatrixGrid.Corner>
          {columns.map(renderHead)}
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
