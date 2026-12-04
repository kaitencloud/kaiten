import { Check, Minus } from 'lucide-react';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { formatNumber } from '@/lib/format-date';
import type { MatrixAddonGrant } from '../../queries';
import {
  formatConfigValue,
  type MatrixCellValue,
} from '../../utils/license-matrix-cells.utils';
import { useMatrixCellLabel } from './use-matrix-cell-label';

type LicenseMatrixCellProps = {
  /** Published add-ons of the column's family that grant the row; absent where unreadable. */
  addons: MatrixAddonGrant[] | undefined;
  cell: MatrixCellValue;
};

function PerResource({ cell }: { cell: MatrixCellValue }) {
  const { t } = useTranslation();
  if (!('perResource' in cell) || !cell.perResource) return null;

  return (
    <span className="text-xs text-muted-foreground">
      {t('Pages.Licenses.Matrix.Cell.perResourceShort')}
    </span>
  );
}

function AddonBadge({ addons }: { addons: MatrixAddonGrant[] }) {
  const { t } = useTranslation();
  const [first] = addons;

  return (
    <Badge className="max-w-full truncate" variant="outline">
      {addons.length === 1 && first
        ? t('Pages.Licenses.Matrix.Cell.addonNamed', { name: first.addonName })
        : t('Pages.Licenses.Matrix.Cell.addon')}
    </Badge>
  );
}

function CellValue({ cell }: { cell: MatrixCellValue }) {
  const { t } = useTranslation();

  switch (cell.kind) {
    case 'notIncluded':
      return (
        <Minus aria-hidden="true" className="size-4 text-muted-foreground" />
      );
    case 'included':
      return (
        <Check
          aria-hidden="true"
          className="size-4 text-success-subtle-foreground"
        />
      );
    case 'unlimited':
      return <span>{t('Pages.Licenses.Matrix.Cell.unlimited')}</span>;
    case 'limit':
      return (
        <span className="flex items-baseline gap-1.5">
          <span className="tabular-nums">{formatNumber(cell.limit)}</span>
          {cell.overagePercent > 0 ? (
            <span className="text-xs text-muted-foreground">
              {t('Pages.Licenses.Matrix.Cell.softShort', {
                percent: cell.overagePercent,
              })}
            </span>
          ) : null}
        </span>
      );
    case 'config':
      return (
        <code className="block truncate font-mono text-xs">
          {formatConfigValue(cell.value)}
        </code>
      );
    case 'combined':
      return (
        <span className="text-xs text-muted-foreground">
          {t('Pages.Licenses.Matrix.Cell.combined')}
        </span>
      );
  }
}

/**
 * What one version includes of one entitlement. The value is drawn, and said
 * in words to a screen reader; a cell the version does not grant says when an
 * add-on of its family does.
 */
export const LicenseMatrixCell = memo(function LicenseMatrixCell({
  addons,
  cell,
}: LicenseMatrixCellProps) {
  const label = useMatrixCellLabel();
  const sold = cell.kind === 'notIncluded' && addons && addons.length > 0;

  return (
    <div
      className="flex min-h-11 flex-col justify-center gap-1 px-3 py-2"
      title={label(cell)}
    >
      <span className="sr-only">{label(cell)}</span>
      <span aria-hidden="true" className="flex items-center gap-1.5">
        <CellValue cell={cell} />
        <PerResource cell={cell} />
      </span>
      {sold ? <AddonBadge addons={addons} /> : null}
    </div>
  );
});
