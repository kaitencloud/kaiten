import { Check, Minus } from 'lucide-react';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { formatNumber } from '@/lib/format-date';
import { cn } from '@/lib/utils';
import type { MatrixAddonGrant } from '../../queries';
import type { MatrixEdit } from '../../store';
import {
  formatConfigValue,
  type MatrixCellValue,
} from '../../utils/license-matrix-cells.utils';
import { useMatrixCellLabel } from './use-matrix-cell-label';

type LicenseMatrixCellProps = {
  /** Published add-ons of the column's family that grant the row; absent where unreadable. */
  addons: MatrixAddonGrant[] | undefined;
  /** The value shown: the unsaved one when the cell is edited. */
  cell: MatrixCellValue;
  /** The cell's unsaved change, which marks it and says what it was. */
  edit?: MatrixEdit;
};

/** The mark of a cell changed and not saved. */
function UnsavedMark() {
  return (
    <span
      aria-hidden="true"
      className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-primary"
      data-slot="unsaved-mark"
    />
  );
}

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
 * add-on of its family does. A cell changed and not saved is marked, and says
 * what it was and, in a published column, that the change goes to a new
 * draft. Spans only, so that an editor's button can hold it.
 */
export const LicenseMatrixCell = memo(function LicenseMatrixCell({
  addons,
  cell,
  edit,
}: LicenseMatrixCellProps) {
  const { t } = useTranslation();
  const label = useMatrixCellLabel();
  const sold = cell.kind === 'notIncluded' && addons && addons.length > 0;
  const text = edit
    ? t(
        edit.destination === 'newDraft'
          ? 'Pages.Licenses.Matrix.Cell.changedNewDraft'
          : 'Pages.Licenses.Matrix.Cell.changed',
        { before: label(edit.before), value: label(cell) },
      )
    : label(cell);

  return (
    <span
      className={cn(
        'relative flex min-h-11 flex-col justify-center gap-1 px-3 py-2',
        edit && 'bg-primary/5',
      )}
      title={text}
    >
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="flex items-center gap-1.5">
        <CellValue cell={cell} />
        <PerResource cell={cell} />
      </span>
      {sold ? <AddonBadge addons={addons} /> : null}
      {edit ? <UnsavedMark /> : null}
    </span>
  );
});
