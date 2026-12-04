import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vite-plus/test';
import { MatrixGrid } from '../matrix-grid';

const COLUMNS = ['Starter', 'Growth'];
const ROWS = ['Seats', 'Webhooks'];

function Grid({
  count = false,
  onToggle = () => undefined,
  open = true,
  rows = ROWS,
}: {
  count?: boolean;
  onToggle?: () => void;
  open?: boolean;
  rows?: string[];
}) {
  return (
    <MatrixGrid aria-label="Plans" columns={COLUMNS.length + 1}>
      <MatrixGrid.Head>
        <MatrixGrid.Row>
          <MatrixGrid.Corner>Feature</MatrixGrid.Corner>
          {COLUMNS.map((column) => (
            <MatrixGrid.ColumnHead
              description="Opened from a link"
              key={column}
              marked={column === 'Growth'}
            >
              {column}
            </MatrixGrid.ColumnHead>
          ))}
        </MatrixGrid.Row>
      </MatrixGrid.Head>
      <MatrixGrid.Body>
        {rows.length === 0 ? (
          <MatrixGrid.Empty>Nothing to show</MatrixGrid.Empty>
        ) : null}
        {rows.length > 0 ? (
          <MatrixGrid.Row>
            <MatrixGrid.GroupToggle
              onToggle={onToggle}
              open={open}
              span={count ? 'column' : 'row'}
            >
              Quotas
            </MatrixGrid.GroupToggle>
            {count
              ? COLUMNS.map((column) => (
                  <MatrixGrid.GroupCell key={column}>2 of 2</MatrixGrid.GroupCell>
                ))
              : null}
          </MatrixGrid.Row>
        ) : null}
        {open
          ? rows.map((row) => (
              <MatrixGrid.Row key={row}>
                <MatrixGrid.RowHead>{row}</MatrixGrid.RowHead>
                {COLUMNS.map((column) => (
                  <MatrixGrid.Cell key={column}>
                    {row} on {column}
                  </MatrixGrid.Cell>
                ))}
              </MatrixGrid.Row>
            ))
          : null}
      </MatrixGrid.Body>
    </MatrixGrid>
  );
}

describe('MatrixGrid', () => {
  it('reads as a table: a cell is announced with its row and its column', () => {
    render(<Grid />);

    const table = screen.getByRole('table', { name: 'Plans' });
    expect(within(table).getAllByRole('columnheader')).toHaveLength(3);
    // A group heading is a row heading too, for the rows under it.
    expect(within(table).getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['Quotas', ...ROWS]);
    expect(screen.getByRole('cell', { name: 'Webhooks on Growth' })).toBeInTheDocument();
  });

  it('keeps the first column and the head in place while the grid scrolls in its frame', () => {
    render(<Grid />);

    expect(screen.getByRole('columnheader', { name: 'Feature' })).toHaveClass('sticky', 'left-0', 'z-40');
    expect(screen.getByRole('rowheader', { name: 'Seats' })).toHaveClass('sticky', 'left-0', 'z-10');
    expect(screen.getByRole('table').closest('thead, table')?.querySelector('thead')).toHaveClass('sticky', 'top-0');
    expect(screen.getByRole('table').parentElement).toHaveClass('overflow-auto');
  });

  it('marks a column and says why to a screen reader, and only that one', () => {
    render(<Grid />);

    expect(screen.getByRole('columnheader', { name: 'Growth' })).toHaveAttribute('aria-description', 'Opened from a link');
    expect(screen.getByRole('columnheader', { name: 'Starter' })).not.toHaveAttribute('aria-description');
  });

  it('folds a group from its heading, which spans the whole row by default', async () => {
    function Harness() {
      const [open, setOpen] = useState(true);

      return <Grid onToggle={() => setOpen((current) => !current)} open={open} />;
    }
    render(<Harness />);

    const toggle = screen.getByRole('button', { name: 'Quotas' });
    expect(toggle.closest('th')).toHaveAttribute('colspan', '3');
    await userEvent.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('rowheader', { name: 'Seats' })).toBeNull();
  });

  it('holds the first column only when the group heading has a cell per column', async () => {
    const onToggle = vi.fn();
    render(<Grid count onToggle={onToggle} />);

    const toggle = screen.getByRole('button', { name: 'Quotas' });
    expect(toggle.closest('th')).not.toHaveAttribute('colspan');
    expect(screen.getAllByRole('cell', { name: '2 of 2' })).toHaveLength(2);
    await userEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledOnce();
  });

  it('says so across every column when there is no row', () => {
    render(<Grid rows={[]} />);

    expect(screen.getByRole('cell', { name: 'Nothing to show' })).toHaveAttribute('colspan', '3');
  });
});
