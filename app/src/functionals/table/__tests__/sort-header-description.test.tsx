import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vite-plus/test';
import { DataTable, dataTableSortableHeader, type ColumnDef } from '..';
import { columnLabelOf } from '../logic/column-chooser';

describe('sortable header descriptions', () => {
  it('keeps the chooser label and describes the sorting button before hover', () => {
    const column: ColumnDef<{ evaluations: number }> = { accessorKey: 'evaluations', header: dataTableSortableHeader('Evaluations', 'Counts are floors, not exact totals.') };
    expect(columnLabelOf(column)).toBe('Evaluations');
    render(<DataTable columns={[column]} data={[{ evaluations: 10 }]} pagination={false} />);
    const button = within(screen.getByRole('columnheader')).getByRole('button');
    expect(button).toHaveAccessibleDescription('Counts are floors, not exact totals.');
    expect(button).toHaveTextContent('Evaluations');
  });
});
