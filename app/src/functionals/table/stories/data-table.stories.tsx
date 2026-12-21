import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { useFilterBuilder } from '@/functionals/filters';
import {
  DataTable,
  DataTableRowExpander,
  dataTableSortableHeader,
  FilterTableLayout,
} from '..';
import { resetColumnVisibilityForTests } from '@/lib/column-choice-store';
import type { ColumnDef } from '../types/data-table.types';

const meta = {
  title: 'Functionals/DataTable',
  component: DataTable,
  parameters: {
    layout: 'padded',
  },
  tags: ['autodocs'],
} satisfies Meta<typeof DataTable>;

export default meta;
type Story = StoryObj<typeof DataTable>;

type User = {
  id: number;
  name: string;
  email: string;
  role: string;
};

const users: User[] = [
  { id: 1, name: 'John Doe', email: 'john@example.com', role: 'Admin' },
  { id: 2, name: 'Jane Smith', email: 'jane@example.com', role: 'User' },
  { id: 3, name: 'Bob Johnson', email: 'bob@example.com', role: 'User' },
  { id: 4, name: 'Alice Brown', email: 'alice@example.com', role: 'Admin' },
  { id: 5, name: 'Charlie Wilson', email: 'charlie@example.com', role: 'User' },
];

const paginatedUsers: User[] = Array.from({ length: 50 }, (_, index) => {
  const id = index + 1;
  const role = id % 3 === 0 ? 'Editor' : id % 2 === 0 ? 'Admin' : 'User';

  return {
    id,
    name: `User ${id}`,
    email: `user-${id}@example.com`,
    role,
  };
});

const columns: ColumnDef<User>[] = [
  {
    accessorKey: 'id',
    header: 'ID',
  },
  {
    accessorKey: 'name',
    header: 'Name',
  },
  {
    accessorKey: 'email',
    header: 'Email',
  },
  {
    accessorKey: 'role',
    header: 'Role',
  },
];

const sortableColumns: ColumnDef<User>[] = [
  {
    accessorKey: 'id',
    header: dataTableSortableHeader('ID'),
  },
  {
    accessorKey: 'name',
    header: dataTableSortableHeader('Name'),
  },
  {
    accessorKey: 'email',
    header: dataTableSortableHeader('Email'),
  },
  {
    accessorKey: 'role',
    header: dataTableSortableHeader('Role'),
  },
];

const columnsWithMeta: ColumnDef<User>[] = [
  {
    accessorKey: 'name',
    header: 'Name',
    meta: {
      headerClassName: 'w-[25%] whitespace-normal',
      cellClassName: 'whitespace-normal',
    },
  },
  {
    accessorKey: 'email',
    header: 'Email payload',
    meta: {
      headerClassName: 'w-[55%] whitespace-normal',
      cellClassName: 'whitespace-normal break-all',
    },
  },
  {
    accessorKey: 'role',
    header: 'Role',
    meta: {
      headerClassName: 'w-[20%] whitespace-normal',
      cellClassName: 'whitespace-normal',
    },
  },
];

export const Default: Story = {
  render: () => <DataTable<User> columns={columns} data={users} />,
};

export const Empty: Story = {
  render: () => <DataTable<User> columns={columns} data={[]} />,
};

type Service = {
  id: string;
  name: string;
  version: string;
  versions?: Service[];
};

const services: Service[] = [
  {
    id: 'api',
    name: 'API',
    version: '2026.8.0',
    versions: [
      { id: 'api-2026-8-0', name: 'API', version: '2026.8.0' },
      { id: 'api-2026-7-0', name: 'API', version: '2026.7.0' },
    ],
  },
  { id: 'kitchen-display', name: 'Kitchen Display', version: '1.2.0' },
  {
    id: 'web-app',
    name: 'Web App',
    version: '2026.8.0',
    versions: [
      { id: 'web-app-2026-8-0', name: 'Web App', version: '2026.8.0' },
      { id: 'web-app-2026-7-0', name: 'Web App', version: '2026.7.0' },
    ],
  },
];

const serviceColumns: ColumnDef<Service>[] = [
  {
    accessorKey: 'name',
    header: 'Name',
    cell: ({ row }) =>
      row.depth > 0 ? (
        <span className="ps-8 text-muted-foreground">{row.original.name}</span>
      ) : (
        <div className="flex items-start gap-2">
          <DataTableRowExpander
            row={row}
            label={`Versions of ${row.original.name}`}
          />
          <span>{row.original.name}</span>
        </div>
      ),
  },
  {
    accessorKey: 'version',
    header: 'Version',
  },
];

export const WithSubRows: Story = {
  name: 'Interactive / Sub-rows',
  render: () => (
    <DataTable<Service>
      columns={serviceColumns}
      data={services}
      getRowId={(service) => service.id}
      getSubRows={(service) => service.versions}
    />
  ),
  parameters: {
    docs: {
      description: {
        story:
          'A row with children (`getSubRows`) starts collapsed; `DataTableRowExpander` in its first cell shows and hides them. Rows without children keep the toggle\'s room so the names line up.',
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const toggle = canvas.getByRole('button', { name: 'Versions of API' });

    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(canvas.queryByText('2026.7.0')).not.toBeInTheDocument();

    await userEvent.click(toggle);

    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(canvas.getByText('2026.7.0')).toBeInTheDocument();

    await userEvent.click(toggle);

    await expect(canvas.queryByText('2026.7.0')).not.toBeInTheDocument();
  },
};

export const Clickable: Story = {
  render: () => (
    <DataTable<User>
      columns={columns}
      data={users}
      onClickRow={(row) => {
        alert(`Clicked on ${row.original.name}`);
      }}
    />
  ),
};

export const Paginated: Story = {
  render: () => (
    <DataTable<User> columns={columns} data={paginatedUsers} />
  ),
};

export const PaginatedWithPageSizeSelector: Story = {
  render: () => (
    <DataTable<User>
      columns={columns}
      data={paginatedUsers}
      pagination={{ showPageSizeSelector: true }}
    />
  ),
};

export const SimpleVariant: Story = {
  render: () => (
    <DataTable<User>
      columns={columns}
      data={paginatedUsers}
      variant="simple"
    />
  ),
};

export const SimpleVariantWithoutPagination: Story = {
  render: () => (
    <DataTable<User>
      columns={columns}
      data={paginatedUsers}
      variant="simple"
      pagination={false}
    />
  ),
};

export const SimpleVariantFixedTable: Story = {
  render: () => (
    <DataTable<User>
      columns={columnsWithMeta}
      data={paginatedUsers.map((user) => ({
        ...user,
        email: `${user.email}-with-extra-context-${user.id}-for-wrapping`,
      }))}
      variant="simple"
      tableClassName="table-fixed"
    />
  ),
};

export const SimpleVariantStickyFixedBody: Story = {
  render: () => (
    <DataTable<User>
      className="h-[18rem]"
      columns={columns}
      data={paginatedUsers}
      variant="simple"
      bodyScrollable
    />
  ),
};

export const Sortable: Story = {
  render: () => (
    <DataTable<User> columns={sortableColumns} data={users} />
  ),
  parameters: {
    docs: {
      description: {
        story:
          'Each header is rendered through `dataTableSortableHeader`, exposing a button that toggles ascending → descending → unsorted on click. Hover or focus reveals the neutral sort indicator on un-sorted columns.',
      },
    },
  },
};

export const InteractiveSort: Story = {
  name: 'Interactive / Sort by header',
  render: () => (
    <DataTable<User> columns={sortableColumns} data={users} />
  ),
  parameters: {
    docs: {
      description: {
        story:
          'Interactive flow: clicking the Name header sorts ascending (Alice first), clicking again sorts descending (John first), and a third click clears the sort to restore the original order. Anchors the header click → tri-state cycle behaviour.',
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    const firstDataCell = (): HTMLElement => {
      // Row index 0 is the header row, row index 1 is the first data row.
      const dataRow = canvas.getAllByRole('row')[1];
      if (!dataRow) {
        throw new Error('Expected at least one data row');
      }
      return dataRow;
    };

    // Initial order: rows are rendered in the order of the data array,
    // so John Doe sits at the top.
    await expect(within(firstDataCell()).getByText('John Doe')).toBeInTheDocument();

    const nameHeader = canvas.getByRole('button', { name: /name/i });

    // First click → ascending sort, Alice Brown moves to the top.
    await userEvent.click(nameHeader);
    await expect(
      within(firstDataCell()).getByText('Alice Brown'),
    ).toBeInTheDocument();

    // Second click → descending sort, John Doe is back at the top.
    await userEvent.click(canvas.getByRole('button', { name: /name/i }));
    await expect(
      within(firstDataCell()).getByText('John Doe'),
    ).toBeInTheDocument();

    // Third click → sorting removed (enableSortingRemoval), original order
    // is restored with John Doe still first.
    await userEvent.click(canvas.getByRole('button', { name: /name/i }));
    await expect(
      within(firstDataCell()).getByText('John Doe'),
    ).toBeInTheDocument();
  },
};

export const InteractivePagination: Story = {
  name: 'Interactive / Pagination',
  render: () => (
    <DataTable<User> columns={columns} data={paginatedUsers} />
  ),
  parameters: {
    docs: {
      description: {
        story:
          'Interactive flow: clicking Next advances the page and swaps the visible row range. Serves as a regression anchor for the pagination primitives.',
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(canvas.getByText('User 10')).toBeInTheDocument();
    await expect(canvas.queryByText('User 11')).not.toBeInTheDocument();

    await userEvent.click(canvas.getByRole('button', { name: /next/i }));

    await expect(canvas.getByText('User 11')).toBeInTheDocument();
    await expect(canvas.queryByText('User 10')).not.toBeInTheDocument();

    await userEvent.click(canvas.getByRole('button', { name: /previous/i }));

    await expect(canvas.getByText('User 10')).toBeInTheDocument();
    await expect(canvas.queryByText('User 11')).not.toBeInTheDocument();
  },
};

const userFilterFields = [
  {
    id: 'name',
    label: 'Name',
    type: 'text' as const,
    accessor: (user: User) => user.name,
  },
  {
    id: 'role',
    label: 'Role',
    type: 'text' as const,
    accessor: (user: User) => user.role,
  },
];

function UsersWithColumnChooser({
  tableId = 'storybook-users',
  columns: tableColumns = columns,
}: {
  columns?: ColumnDef<User>[];
  tableId?: string;
}) {
  const controller = useFilterBuilder({
    data: users,
    fields: userFilterFields,
    pinnedFilterIds: ['name'],
  });

  return (
    <FilterTableLayout columnChooser={tableId} controller={controller}>
      <FilterTableLayout.Toolbar>
        <FilterTableLayout.ToolbarRow>
          <FilterTableLayout.Search filterId="name" />
        </FilterTableLayout.ToolbarRow>
        <FilterTableLayout.Filters />
      </FilterTableLayout.Toolbar>
      <FilterTableLayout.Content>
        <DataTable<User>
          columns={tableColumns}
          data={controller.filteredData}
        />
      </FilterTableLayout.Content>
    </FilterTableLayout>
  );
}

const headerTexts = (canvasElement: HTMLElement) =>
  within(canvasElement)
    .getAllByRole('columnheader')
    .map((header: HTMLElement) => header.textContent?.trim());

export const InteractiveColumnChooser: Story = {
  name: 'Interactive / Column chooser',
  // What an earlier story chose is not this story's.
  beforeEach: () => resetColumnVisibilityForTests(),
  render: () => <UsersWithColumnChooser />,
  parameters: {
    docs: {
      description: {
        story:
          '`FilterTableLayout columnChooser` adds the Columns button beside Filter: one checkbox per column that may be hidden (not the name, which carries the row), kept in local storage per organization and table, and Reset.',
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(document.body);

    await expect(headerTexts(canvasElement)).toEqual(['ID', 'Name', 'Email', 'Role']);

    await userEvent.click(canvas.getByRole('button', { name: /^Columns/ }));
    const menu = within(await body.findByRole('menu'));
    await expect(
      menu.getAllByRole('menuitemcheckbox').map((item) => item.textContent),
    ).toEqual(['ID', 'Email', 'Role']);

    await userEvent.click(menu.getByRole('menuitemcheckbox', { name: 'Email' }));
    await userEvent.click(menu.getByRole('menuitemcheckbox', { name: 'ID' }));
    await expect(headerTexts(canvasElement)).toEqual(['Name', 'Role']);
    await expect(
      menu.getByRole('menuitemcheckbox', { name: 'Email' }),
    ).toHaveAttribute('aria-checked', 'false');

    // Reset runs and closes the menu, once its exit animation is over.
    await userEvent.click(menu.getByRole('menuitem', { name: 'Reset' }));
    await waitFor(() => expect(body.queryByRole('menu')).toBeNull());
    await expect(headerTexts(canvasElement)).toEqual([
      'ID',
      'Name',
      'Email',
      'Role',
    ]);
  },
};

const columnsWithEmailHidden: ColumnDef<User>[] = columns.map((column) =>
  'accessorKey' in column && column.accessorKey === 'email'
    ? { ...column, meta: { ...column.meta, hiddenByDefault: true } }
    : column,
);

export const ColumnHiddenByDefault: Story = {
  name: 'Interactive / Column hidden by default',
  beforeEach: () => resetColumnVisibilityForTests(),
  render: () => (
    <UsersWithColumnChooser
      columns={columnsWithEmailHidden}
      tableId="storybook-users-default"
    />
  ),
  parameters: {
    docs: {
      description: {
        story:
          'A column that declares `meta.hiddenByDefault` is hidden until the person shows it from the Columns menu; the button reads as set while the columns differ from their defaults, and Reset hides it again.',
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(document.body);

    await expect(headerTexts(canvasElement)).toEqual(['ID', 'Name', 'Role']);
    await userEvent.click(canvas.getByRole('button', { name: /^Columns/ }));
    const menu = within(await body.findByRole('menu'));
    await expect(
      menu.getByRole('menuitemcheckbox', { name: 'Email' }),
    ).toHaveAttribute('aria-checked', 'false');
    await expect(menu.getByRole('menuitem', { name: 'Reset' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );

    await userEvent.click(menu.getByRole('menuitemcheckbox', { name: 'Email' }));
    await expect(headerTexts(canvasElement)).toEqual(['ID', 'Name', 'Email', 'Role']);

    await userEvent.click(menu.getByRole('menuitem', { name: 'Reset' }));
    await waitFor(() => expect(body.queryByRole('menu')).toBeNull());
    await expect(headerTexts(canvasElement)).toEqual(['ID', 'Name', 'Role']);
  },
};
