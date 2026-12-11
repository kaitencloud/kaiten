import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { LayoutGrid, List, Table2 } from 'lucide-react';
import { useState } from 'react';
import { ViewSwitch } from '../view-switch';

const meta = {
  title: 'Components/ViewSwitch',
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
} satisfies Meta;

export default meta;
type Story = StoryObj;

const VIEWS = [
  { icon: Table2, id: 'table', label: 'Table' },
  { icon: List, id: 'list', label: 'List' },
] as const;

function Switch({ initial }: { initial: 'table' | 'list' }) {
  const [value, setValue] = useState<'table' | 'list'>(initial);

  return (
    <ViewSwitch label="Flags view" onChange={setValue} value={value} views={VIEWS} />
  );
}

export const TableOrList: Story = {
  render: () => <Switch initial="table" />,
  parameters: {
    docs: {
      description: {
        story:
          'The views of one list, chosen in the toolbar left of the primary button: one pressed, an icon and a word each. The sections of an area are tabs, not this.',
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(canvas.getByRole('button', { name: 'Table' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(canvas.getByRole('button', { name: 'List' }));
    await expect(canvas.getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'true');
    await expect(canvas.getByRole('button', { name: 'Table' })).toHaveAttribute('aria-pressed', 'false');
  },
};

export const ThreeViews: Story = {
  render: () => {
    function Three() {
      const [value, setValue] = useState('grid');

      return (
        <ViewSwitch
          label="Catalog view"
          onChange={setValue}
          value={value}
          views={[
            { icon: LayoutGrid, id: 'grid', label: 'Grid' },
            { icon: Table2, id: 'table', label: 'Table' },
            { icon: List, id: 'list', label: 'List' },
          ]}
        />
      );
    }

    return <Three />;
  },
};
