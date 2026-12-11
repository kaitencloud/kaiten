import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { useState } from 'react';
import { SegmentedControl } from '../segmented-control';

const meta = {
  title: 'Components/SegmentedControl',
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
} satisfies Meta;

export default meta;
type Story = StoryObj;

function Status() {
  const [value, setValue] = useState<'active' | 'all'>('all');

  return (
    <SegmentedControl
      label="Model status"
      onChange={setValue}
      options={[
        { label: 'All statuses', value: 'all' },
        { label: 'Hide archived', value: 'active' },
      ]}
      value={value}
    />
  );
}

export const OnAToolbarLine: Story = {
  render: () => <Status />,
  parameters: {
    docs: {
      description: {
        story:
          'One choice among a few, at the height of the controls of a toolbar (the search field, the Filter button), with the same corners.',
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await userEvent.click(canvas.getByRole('button', { name: 'Hide archived' }));
    await expect(canvas.getByRole('button', { name: 'Hide archived' })).toHaveAttribute('aria-pressed', 'true');
  },
};

export const WithATooltipPerOption: Story = {
  render: () => {
    function Periods() {
      const [value, setValue] = useState<'30d' | '7d'>('30d');

      return (
        <SegmentedControl
          label="Period"
          onChange={setValue}
          options={[
            { description: 'Reports and reads over the last 7 days', label: '7 days', value: '7d' },
            { description: 'Reports and reads from Sep 8, 2026', label: '30 days', value: '30d' },
          ]}
          value={value}
        />
      );
    }

    return <Periods />;
  },
};
