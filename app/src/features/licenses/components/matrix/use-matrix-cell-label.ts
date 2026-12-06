import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { formatNumber } from '@/lib/format-date';
import {
  formatConfigValue,
  type MatrixCellValue,
} from '../../utils/license-matrix-cells.utils';
import type { MatrixNote } from '../../utils/license-matrix-notes.utils';
import { useComputedSumFormat } from '../entitlements/use-computed-sum-format';

/**
 * What a cell says, as text: what the cell shows to a screen reader and what
 * the CSV export writes. A soft limit says how far usage may run past it; a
 * limit with no such mark is a hard one. A combined entitlement says its total
 * as the computed entitlements card does, or not included where the version
 * grants none of its sources.
 */
export function useMatrixCellLabel() {
  const { t } = useTranslation();
  const format = useComputedSumFormat();

  return useCallback(
    (cell: MatrixCellValue): string => {
      const perResource = (text: string) =>
        'perResource' in cell && cell.perResource
          ? t('Pages.Licenses.Matrix.Cell.perResource', { value: text })
          : text;

      switch (cell.kind) {
        case 'notIncluded':
          return t('Pages.Licenses.Matrix.Cell.notIncluded');
        case 'included':
          return t('Pages.Licenses.Matrix.Cell.included');
        case 'unlimited':
          return perResource(t('Pages.Licenses.Matrix.Cell.unlimited'));
        case 'limit':
          return perResource(
            cell.overagePercent > 0
              ? t('Pages.Licenses.Matrix.Cell.softLimit', {
                  limit: formatNumber(cell.limit),
                  percent: cell.overagePercent,
                })
              : formatNumber(cell.limit),
          );
        case 'config':
          return formatConfigValue(cell.value);
        case 'combined':
          return cell.sum
            ? format.total(cell.sum.limit, cell.sum.unit)
            : t('Pages.Licenses.Matrix.Cell.notIncluded');
        case 'toDecide':
          return t('Pages.Licenses.Matrix.Cell.toDecide');
      }
    },
    [format, t],
  );
}

/** What a note says, as text: its text, and "to decide" when it is marked, or that there is none. */
export function useMatrixNoteLabel() {
  const { t } = useTranslation();

  return useCallback(
    (note: MatrixNote): string => {
      const parts = [
        ...(note.toDecide ? [t('Pages.Licenses.Matrix.Cell.toDecide')] : []),
        ...(note.note
          ? [t('Pages.Licenses.Matrix.Cell.quoted', { note: note.note })]
          : []),
      ];
      return parts.length > 0
        ? parts.join(' · ')
        : t('Pages.Licenses.Matrix.Cell.noNote');
    },
    [t],
  );
}
