import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, screen, userEvent, waitFor, within } from 'storybook/test';
import type { Feature } from '@/api-client';
import { StorybookRouter } from '@/test-fixtures/storybook-router';
import { FeatureDeleteAction } from '../actions/feature-delete-action';
import { LIST_FEATURES } from './feature-story-data';

const SAVED_VIEWS = LIST_FEATURES.find(
  ({ slug }) => slug === 'saved-views',
) as Feature;

const meta = {
  title: 'Features/FeatureCatalog/Delete',
  parameters: { layout: 'fullscreen' },
  tags: ['autodocs'],
} satisfies Meta;

export default meta;
type Story = StoryObj;

// The dialog zooms in: an element of it is visible once the animation has begun to show it.
const seen = (element: HTMLElement) =>
  waitFor(() => expect(element).toBeVisible());

// The confirmation that comes before a delete says what goes with the Feature: its history,
// and that its slug becomes free.
export const ConfirmationFromThePage: Story = {
  render: () => (
    <StorybookRouter>
      <div className="flex justify-end p-6">
        <FeatureDeleteAction appearance="page" feature={SAVED_VIEWS} />
      </div>
    </StorybookRouter>
  ),
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: 'Delete' }),
    );

    const dialog = await screen.findByRole('alertdialog');
    await seen(
      within(dialog).getByRole('heading', { name: 'Delete Saved views?' }),
    );
    await seen(
      within(dialog).getByText(
        'This feature never left Planned, so it can be deleted. Its history is deleted with it, and its slug becomes free for another feature. This cannot be undone.',
      ),
    );
    await seen(within(dialog).getByRole('button', { name: 'Cancel' }));
    await seen(within(dialog).getByRole('button', { name: 'Delete' }));
  },
};

// The same confirmation from the icon of a row, named by the Feature it deletes.
export const ConfirmationFromARow: Story = {
  render: () => (
    <StorybookRouter>
      <div className="flex justify-end p-6">
        <FeatureDeleteAction appearance="row" feature={SAVED_VIEWS} />
      </div>
    </StorybookRouter>
  ),
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: 'Delete Saved views' }),
    );

    await seen(
      within(await screen.findByRole('alertdialog')).getByRole('heading', {
        name: 'Delete Saved views?',
      }),
    );
  },
};
