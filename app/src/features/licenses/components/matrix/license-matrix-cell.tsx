import { Check, MessageSquareText, Minus } from 'lucide-react';
import { memo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, badgeVariants } from '@/components/ui/badge';
import { formatNumber } from '@/lib/format-date';
import { cn } from '@/lib/utils';
import type { MatrixAddonGrant } from '../../queries';
import {
  formatConfigValue,
  matrixCellKey,
  type MatrixCellValue,
} from '../../utils/license-matrix-cells.utils';
import type { MatrixNote } from '../../utils/license-matrix-notes.utils';
import { useComputedSumFormat } from '../../hooks/use-computed-sum-format';
import { useMatrixCellLabel } from './use-matrix-cell-label';

/** What a cell changed and not saved was, which it says. */
export type MatrixCellChange = {
  /** What the cell read as loaded, its mark included. */
  before: MatrixCellValue;
  /** In a published column: the value goes to a new draft. */
  newDraft: boolean;
  /** Its note's text changed. */
  noteChanged: boolean;
};

type LicenseMatrixCellProps = {
  /** Published add-ons of the column's family that grant the row; absent where unreadable. */
  addons: MatrixAddonGrant[] | undefined;
  /** The value shown, "to decide" included: the unsaved one when the cell is edited. */
  cell: MatrixCellValue;
  /** The cell's unsaved change, which marks it and says what it was. */
  change?: MatrixCellChange;
  /** The note shown: the unsaved one when it is changed. */
  note?: MatrixNote;
  /**
   * A combined total that reads an unsaved edit of a source: what is saved.
   * The cell is no edit: a lighter mark than one, and a word in its name.
   */
  savedTotal?: MatrixCellValue;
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

/**
 * The mark of a combined total that reads unsaved edits of its sources: a
 * ring where an edited cell has a dot, and no tint, since it is no edit.
 */
function FollowsUnsavedMark() {
  return (
    <span
      aria-hidden="true"
      className="absolute top-1.5 right-1.5 size-1.5 rounded-full border border-primary"
      data-slot="follows-unsaved-mark"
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

/** The mark of a cell that has a note: its text is in the cell's name and tooltip. */
function NoteMark() {
  return (
    <MessageSquareText
      aria-hidden="true"
      className="absolute right-1.5 bottom-1.5 size-3 text-muted-foreground"
      data-slot="note-mark"
    />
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

/** A combined entitlement's total, in its unit: computed, drawn as a limit is. */
function CombinedValue({
  cell,
}: {
  cell: Extract<MatrixCellValue, { kind: 'combined' }>;
}) {
  const { t } = useTranslation();
  const format = useComputedSumFormat();
  const { sum } = cell;
  if (!sum) {
    return (
      <Minus aria-hidden="true" className="size-4 text-muted-foreground" />
    );
  }
  if (sum.limit.unlimited) {
    return <span>{t('Pages.Licenses.Matrix.Cell.unlimited')}</span>;
  }

  return (
    <span className="flex items-baseline gap-1.5">
      <span className="tabular-nums">{format.amount(sum.limit)}</span>
      {sum.unit ? (
        <span className="text-xs text-muted-foreground">{sum.unit}</span>
      ) : null}
    </span>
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
      return <CombinedValue cell={cell} />;
    case 'toDecide':
      return (
        <ToDecideBadge>
          {t('Pages.Licenses.Matrix.Cell.toDecide')}
        </ToDecideBadge>
      );
  }
}

/**
 * "To decide", drawn as a badge: in a cell and in the head's count, one look.
 * A span, since the cell is often inside a button.
 */
export function ToDecideBadge({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        badgeVariants({ variant: 'outline' }),
        'border-transparent bg-warning-subtle text-warning-subtle-foreground',
        className,
      )}
    >
      {children}
    </span>
  );
}

/**
 * What a combined cell says: its total, computed from its sources, and the
 * parts of it, or that the version grants none of them.
 */
function combinedText(
  cell: Extract<MatrixCellValue, { kind: 'combined' }>,
  label: (cell: MatrixCellValue) => string,
  format: ReturnType<typeof useComputedSumFormat>,
  t: ReturnType<typeof useTranslation>['t'],
) {
  return cell.sum
    ? t('Pages.Licenses.Matrix.Cell.computed', {
        parts: format.parts(cell.sum.parts),
        total: label(cell),
      })
    : t('Pages.Licenses.Matrix.Cell.computedNone');
}

/** What the cell says, as text: its value, what it was, its note. */
function useCellText(
  cell: MatrixCellValue,
  note: MatrixNote | undefined,
  change: MatrixCellChange | undefined,
  savedTotal: MatrixCellValue | undefined,
) {
  const { t } = useTranslation();
  const label = useMatrixCellLabel();
  const format = useComputedSumFormat();
  const before =
    change && matrixCellKey(change.before) !== matrixCellKey(cell)
      ? change.before
      : undefined;
  const changedKey = change?.newDraft
    ? 'Pages.Licenses.Matrix.Cell.changedNewDraft'
    : 'Pages.Licenses.Matrix.Cell.changed';
  const value = before
    ? t(changedKey, { before: label(before), value: label(cell) })
    : label(cell);
  const parts = [
    cell.kind === 'combined' ? combinedText(cell, label, format, t) : value,
  ];
  if (savedTotal) {
    parts.push(
      t('Pages.Licenses.Matrix.Cell.followsUnsaved', {
        saved: label(savedTotal),
      }),
    );
  }
  if (note?.note) {
    parts.push(t('Pages.Licenses.Matrix.Cell.note', { note: note.note }));
  }
  if (change?.noteChanged) {
    parts.push(t('Pages.Licenses.Matrix.Cell.noteChanged'));
  }
  return parts.join(' ');
}

/**
 * What one version includes of one entitlement. The value is drawn, and said
 * in words to a screen reader; a cell the version does not grant says when an
 * add-on of its family does, a cell to decide reads so, and a combined
 * entitlement's cell its total, which it says is computed from its sources,
 * with the parts. A cell with a
 * note has a discreet mark, and says the note in its name and its tooltip. A
 * cell changed and not saved is marked, and says what it was and, in a
 * published column, that the change goes to a new draft. A combined total
 * that reads an unsaved edit of a source has a lighter mark of its own, and
 * says so with its saved total; it is no change. Spans only, so that an
 * editor's button can hold it.
 */
export const LicenseMatrixCell = memo(function LicenseMatrixCell({
  addons,
  cell,
  change,
  note,
  savedTotal,
}: LicenseMatrixCellProps) {
  const sold = cell.kind === 'notIncluded' && addons && addons.length > 0;
  const text = useCellText(cell, note, change, savedTotal);

  return (
    <span
      className={cn(
        'relative flex min-h-11 flex-col justify-center gap-1 px-3 py-2',
        change && 'bg-primary/5',
      )}
      title={text}
    >
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="flex items-center gap-1.5">
        <CellValue cell={cell} />
        <PerResource cell={cell} />
      </span>
      {sold ? <AddonBadge addons={addons} /> : null}
      {change ? <UnsavedMark /> : null}
      {savedTotal && !change ? <FollowsUnsavedMark /> : null}
      {note?.note ? <NoteMark /> : null}
    </span>
  );
});
