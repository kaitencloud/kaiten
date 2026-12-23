import type { Meta, StoryObj } from '@storybook/react-vite';
import type { QueryClient } from '@tanstack/react-query';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { grantedScopesQueryKey } from '@/lib/granted-scopes';
import {
  CHECKOUT,
  failedLinkedFeaturesHandlers,
  LEGACY_IMPORTER,
  LONG_NAME_FEATURE,
  linkedFeaturesHandlers,
  MANY_FEATURES,
  REPORT_EXPORTS,
  slowLinkedFeaturesHandlers,
  TEAM_WORKSPACES,
} from '@/test-fixtures/linked-features-story-data';
import { StorybookRouter } from '@/test-fixtures/storybook-router';
import { ReleaseDetailFeaturesCard } from '../release-detail/release-detail-features-card';

const meta = {
  title: 'Features/Releases/ReleaseDetailFeaturesCard',
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
} satisfies Meta;

export default meta;
type Story = StoryObj;

// The card takes one column of the overview, beside the components of the release.
const renderCard = (scopes: readonly string[] | null = null) => (
  <StorybookRouter
    initialEntries={['/releases/release-1-4-0']}
    seed={(client: QueryClient) =>
      client.setQueryData(grantedScopesQueryKey, scopes)
    }
  >
    <div style={{ maxWidth: 420 }}>
      <ReleaseDetailFeaturesCard releaseSlug="release-1-4-0" />
    </div>
  </StorybookRouter>
);

export const Loading: Story = {
  parameters: { msw: { handlers: slowLinkedFeaturesHandlers() } },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('status', {
        name: 'Loading the linked features',
      }),
    ).toBeVisible();
  },
};

// Each Feature with the stage it is at, the unlink of each, and the link that offers another.
export const SeveralFeatures: Story = {
  parameters: {
    msw: {
      handlers: linkedFeaturesHandlers([
        CHECKOUT,
        REPORT_EXPORTS,
        TEAM_WORKSPACES,
        LEGACY_IMPORTER,
      ]),
    },
  },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(
      await canvas.findByRole('link', { name: 'New checkout' }),
    ).toHaveAttribute('href', '/catalog/features/new-checkout');
    await expect(canvas.getByText('Deprecated')).toBeVisible();
    await expect(
      canvas.getAllByRole('button', { name: /^Unlink from / }),
    ).toHaveLength(4);
    await expect(
      canvas.getByRole('link', { name: 'Link to a feature' }),
    ).toHaveAttribute('href', '/releases/release-1-4-0/link-feature');
  },
};

export const MoreThanFive: Story = {
  parameters: { msw: { handlers: linkedFeaturesHandlers(MANY_FEATURES) } },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await userEvent.click(
      await canvas.findByRole('button', { name: 'Show 3 more features' }),
    );
    await expect(canvas.getAllByTestId('linked-feature')).toHaveLength(8);
  },
};

export const NoFeature: Story = {
  parameters: { msw: { handlers: linkedFeaturesHandlers([]) } },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(
      await canvas.findByText('No feature is linked to this release yet.'),
    ).toBeVisible();
    await expect(
      canvas.getByRole('link', { name: 'Link to a feature' }),
    ).toBeVisible();
  },
};

// A session that may read the Features and not write them: the list, and nothing to do with it.
export const Reader: Story = {
  parameters: {
    msw: { handlers: linkedFeaturesHandlers([CHECKOUT, REPORT_EXPORTS]) },
  },
  render: () => renderCard(['read:features', 'read:releases']),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await canvas.findByRole('link', { name: 'New checkout' });
    await expect(canvas.queryByRole('button')).toBeNull();
    await expect(
      canvas.queryByRole('link', { name: 'Link to a feature' }),
    ).toBeNull();
  },
};

export const UnlinkConfirmation: Story = {
  parameters: {
    msw: { handlers: linkedFeaturesHandlers([CHECKOUT, REPORT_EXPORTS]) },
  },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    await userEvent.click(
      await within(canvasElement).findByRole('button', {
        name: 'Unlink from New checkout',
      }),
    );
    const confirmation = await within(
      canvasElement.ownerDocument.body,
    ).findByRole('alertdialog', { name: 'Unlink from New checkout?' });
    await waitFor(() => expect(confirmation).toBeVisible());
  },
};

export const Failed: Story = {
  parameters: { msw: { handlers: failedLinkedFeaturesHandlers() } },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(
      await canvas.findByText('The linked features could not be read'),
    ).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Retry' })).toBeVisible();
  },
};

// A session that holds the scope of releases and not of Features is told so, and nothing is asked.
export const SessionWithoutFeatures: Story = {
  parameters: { msw: { handlers: linkedFeaturesHandlers([CHECKOUT]) } },
  render: () => renderCard(['read:releases']),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(
      await canvas.findByText(
        'Showing the features of this release needs the read:features scope, which your session does not hold.',
      ),
    ).toBeVisible();
    await expect(canvas.queryByRole('link')).toBeNull();
  },
};

// A long name wraps inside its row, and what the card offers stays within it.
export const LongFeatureName: Story = {
  parameters: { msw: { handlers: linkedFeaturesHandlers([LONG_NAME_FEATURE]) } },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const link = await canvas.findByRole('link', {
      name: /A feature whose name/,
    });
    const card = link.closest('[data-slot="card"]') as HTMLElement;

    await expect(link.scrollWidth).toBeLessThanOrEqual(link.clientWidth);
    for (const control of [
      canvas.getByRole('link', { name: 'Link to a feature' }),
      canvas.getByRole('button', { name: /^Unlink from A feature/ }),
    ]) {
      await expect(control.getBoundingClientRect().right).toBeLessThanOrEqual(
        card.getBoundingClientRect().right,
      );
    }
  },
};
