import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { formatNumber } from '@/lib/format-date';
import {
  formatConfigValue,
  type MatrixCellValue,
} from '../../utils/license-matrix-cells.utils';
import type { MatrixNote } from '../../utils/license-matrix-notes.utils';

/**
 * What a cell says, as text: what the cell shows to a screen reader and what
 * the CSV export writes. A soft limit says how far usage may run past it; a
 * limit with no such mark is a hard one.
 */
export function useMatrixCellLabel() {
  const { t } = useTranslation();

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
          return t('Pages.Licenses.Matrix.Cell.combined');
        case 'toDecide':
          return t('Pages.Licenses.Matrix.Cell.toDecide');
      }
    },
    [t],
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
