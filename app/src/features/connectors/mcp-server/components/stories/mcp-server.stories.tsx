import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { StorybookRouter } from '@/test-fixtures/storybook-router';
import { McpServerDetail } from '../mcp-server-detail';

const meta = {
  title: 'Features/Connectors/McpServer',
  component: McpServerDetail,
  parameters: { layout: 'fullscreen' },
  tags: ['autodocs'],
} satisfies Meta<typeof McpServerDetail>;

export default meta;
type Story = StoryObj<typeof McpServerDetail>;

/** The page as the deployment configures it: Storybook names no server, so it says none is hosted. */
export const Detail: Story = {
  render: () => (
    <StorybookRouter>
      <div className="min-h-screen p-6">
        <McpServerDetail />
      </div>
    </StorybookRouter>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('heading', { level: 1, name: 'MCP server' }),
    ).toBeVisible();
    await expect(
      canvas.getByRole('link', { name: /Read the documentation/ }),
    ).toBeVisible();
  },
};
