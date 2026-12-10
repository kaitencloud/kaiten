import type { Meta, StoryObj } from '@storybook/react-vite';
import { Fragment, useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import { MatrixGrid } from '../matrix-grid';

type Group = { name: string; rows: { name: string; values: string[] }[] };

const COLUMNS = ['Starter', 'Growth', 'Enterprise'];

const GROUPS: Group[] = [
  {
    name: 'Quotas',
    rows: [
      { name: 'Seats', values: ['3', '25', 'Unlimited'] },
      { name: 'Webhook events', values: ['1,000', '50,000', 'Unlimited'] },
    ],
  },
  {
    name: 'Features',
    rows: [
      { name: 'Single sign-on', values: ['—', 'Included', 'Included'] },
      { name: 'Audit trail', values: ['—', '—', 'Included'] },
    ],
  },
];

function manyGroups(count: number): Group[] {
  return [
    {
      name: 'Everything',
      rows: Array.from({ length: count }, (_, index) => ({
        name: `Row ${index + 1}`,
        values: COLUMNS.map((column) => `${column} ${index + 1}`),
      })),
    },
  ];
}

type HarnessProps = {
  columns?: string[];
  /** A count per column on each group heading, instead of one heading across. */
  counts?: boolean;
  groups?: Group[];
  marked?: string;
};

function GridHarness({
  columns = COLUMNS,
  counts = false,
  groups = GROUPS,
  marked,
}: HarnessProps) {
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());

  function toggle(name: string) {
    setFolded((current) => {
      const next = new Set(current);
      if (!next.delete(name)) next.add(name);

      return next;
    });
  }

  function renderRow(row: Group['rows'][number]) {
    return (
      <MatrixGrid.Row key={row.name}>
        <MatrixGrid.RowHead>{row.name}</MatrixGrid.RowHead>
        {row.values.map((value, index) => (
          <MatrixGrid.Cell className="px-3 py-2" key={columns[index]}>
            {value}
          </MatrixGrid.Cell>
        ))}
      </MatrixGrid.Row>
    );
  }

  function renderGroup(group: Group) {
    const open = !folded.has(group.name);

    return (
      <Fragment key={group.name}>
        <MatrixGrid.Row>
          <MatrixGrid.GroupToggle
            onToggle={() => toggle(group.name)}
            open={open}
            span={counts ? 'column' : 'row'}
          >
            {group.name}
          </MatrixGrid.GroupToggle>
          {counts
            ? columns.map((column, index) => (
                <MatrixGrid.GroupCell key={column}>
                  {group.rows.filter((row) => row.values[index] !== '—').length}{' '}
                  of {group.rows.length}
                </MatrixGrid.GroupCell>
              ))
            : null}
        </MatrixGrid.Row>
        {open ? group.rows.map(renderRow) : null}
      </Fragment>
    );
  }

  return (
    <MatrixGrid aria-label="Plans" columns={columns.length + 1}>
      <MatrixGrid.Head>
        <MatrixGrid.Row>
          <MatrixGrid.Corner>
            <span className="font-medium text-foreground">Capability</span>
          </MatrixGrid.Corner>
          {columns.map((column) => (
            <MatrixGrid.ColumnHead
              description="Opened from a link"
              key={column}
              marked={column === marked}
            >
              <span className="font-semibold">{column}</span>
            </MatrixGrid.ColumnHead>
          ))}
        </MatrixGrid.Row>
      </MatrixGrid.Head>
      <MatrixGrid.Body>
        {groups.length === 0 ? (
          <MatrixGrid.Empty>No capability matches.</MatrixGrid.Empty>
        ) : (
          groups.map(renderGroup)
        )}
      </MatrixGrid.Body>
    </MatrixGrid>
  );
}

const meta = {
  title: 'Functionals/MatrixGrid',
  component: GridHarness,
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
} satisfies Meta<typeof GridHarness>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Rows grouped under headings that span the row, a column marked. */
export const Grouped: Story = {
  args: { marked: 'Growth' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole('columnheader')).toHaveLength(4);
    await expect(
      canvas.getByRole('columnheader', { name: 'Growth' }),
    ).toHaveAttribute('aria-description', 'Opened from a link');

    const quotas = canvas.getByRole('button', { name: 'Quotas' });
    await userEvent.click(quotas);
    await expect(quotas).toHaveAttribute('aria-expanded', 'false');
    await expect(canvas.queryByRole('rowheader', { name: 'Seats' })).toBeNull();
  },
};

/** Group headings that hold the first column, with a count under each column. */
export const CountsPerColumn: Story = {
  args: { counts: true },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getAllByRole('cell', { name: '2 of 2' }),
    ).toHaveLength(4);
  },
};

/** Sixty rows and eight columns: the head and the first column stay in place. */
export const Scrolling: Story = {
  args: (() => {
    const columns = Array.from({ length: 8 }, (_, i) => `Plan ${i + 1}`);

    return {
      columns,
      groups: [
        {
          name: 'Everything',
          rows: manyGroups(60)[0]!.rows.map((row) => ({
            ...row,
            values: columns.map((column) => `${column} · ${row.name}`),
          })),
        },
      ],
    };
  })(),
};

/** No row left to show. */
export const Empty: Story = { args: { groups: [] } };
