import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vite-plus/test';
import { useFilterBuilder } from '@/functionals/filters';
import { FilterTableLayout } from '..';

// The gap between the toolbar and what is under it belongs to the layout, and is the same
// for every page: the parts carry it, and a page never writes it.

function Layout({
  stacked,
  contentClassName,
  trailing,
}: {
  contentClassName?: string;
  stacked?: boolean;
  trailing?: ReactNode;
}) {
  const controller = useFilterBuilder({
    data: [{ name: 'a' }],
    fields: [
      {
        accessor: (row: { name: string }) => row.name,
        id: 'name',
        label: 'Name',
        type: 'text',
      },
    ],
    pinnedFilterIds: ['name'],
  });

  return (
    <FilterTableLayout controller={controller} stacked={stacked}>
      <FilterTableLayout.Toolbar>
        <FilterTableLayout.ToolbarRow>
          <FilterTableLayout.Search filterId="name" trailing={trailing} />
        </FilterTableLayout.ToolbarRow>
      </FilterTableLayout.Toolbar>
      <FilterTableLayout.Controls>
        <p>controls</p>
      </FilterTableLayout.Controls>
      <FilterTableLayout.Content className={contentClassName}>
        <p>content</p>
      </FilterTableLayout.Content>
    </FilterTableLayout>
  );
}

const part = (container: HTMLElement, slot: string) =>
  container.querySelector(`[data-slot="${slot}"]`) as HTMLElement;

describe('FilterTableLayout spacing', () => {
  it('puts one gap, 16 px, between the toolbar and the content, and none of 24', () => {
    const { container } = render(<Layout />);

    const content = part(container, 'filter-table-content');
    expect(content).toHaveClass('mt-4');
    expect(content).not.toHaveClass('mt-6');
  });

  it('keeps what a page adds besides the gap, and the gap with it', () => {
    const { container } = render(<Layout contentClassName="overflow-auto pr-1" />);

    expect(part(container, 'filter-table-content')).toHaveClass(
      'mt-4',
      'overflow-auto',
      'pr-1',
    );
  });

  it('stacks the blocks under the toolbar with the same gap between them and from the toolbar', () => {
    const { container } = render(<Layout />);

    expect(part(container, 'filter-table-controls')).toHaveClass(
      'mt-4',
      'gap-4',
      'flex-col',
    );
  });

  it('is 24 px under the page header, and 16 px under blocks of the page when it is stacked', () => {
    const { container, rerender } = render(<Layout />);
    expect(part(container, 'filter-table-layout')).toHaveClass('pt-6');

    rerender(<Layout stacked />);

    expect(part(container, 'filter-table-layout')).toHaveClass('pt-4');
    expect(part(container, 'filter-table-layout')).not.toHaveClass('pt-6');
  });

  it('gives a control the place after the search on the toolbar line, and no line of its own', () => {
    const { container } = render(<Layout trailing={<button type="button">period</button>} />);

    const toolbar = part(container, 'filter-table-toolbar');
    const search = toolbar.querySelector('input') as HTMLElement;
    const control = screen.getByRole('button', { name: 'period' });
    // In the same group as the search, after it, inside the one row of the toolbar.
    expect(control.parentElement?.contains(search)).toBe(true);
    expect(
      search.compareDocumentPosition(control) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(toolbar.children).toHaveLength(1);
  });
});
