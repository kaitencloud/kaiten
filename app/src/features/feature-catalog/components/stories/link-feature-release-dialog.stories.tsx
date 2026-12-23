import type { QueryClient } from '@tanstack/react-query';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { grantedScopesQueryKey } from '@/lib/granted-scopes';
import { StorybookRouter } from '@/test-fixtures/storybook-router';
import { LinkFeatureReleaseDialog } from '../links/link-feature-release-dialog';
import {
  failedReleases,
  LIVE_RELEASE_LINKS,
  releaseCardHandlers,
  STORY_RELEASES,
} from './feature-releases-card-data';

const meta = {
  title: 'Features/FeatureCatalog/LinkReleaseDialog',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj;

const WRITER = ['read:features', 'write:features', 'read:releases'];

const renderDialog = () => (
  <StorybookRouter
    initialEntries={['/catalog/features/bulk-import/link-release']}
    seed={(client: QueryClient) =>
      client.setQueryData(grantedScopesQueryKey, WRITER)
    }
  >
    <LinkFeatureReleaseDialog
      featureSlug="bulk-import"
      onOpenChange={() => {}}
      open
    />
  </StorybookRouter>
);

// The dialog is drawn outside the canvas of the story.
const dialogOf = (canvasElement: HTMLElement) =>
  within(canvasElement.ownerDocument.body).findByRole('dialog', {
    name: 'Link a release',
  });

// The Releases the Feature is not linked to, the newest first, searched by their version.
export const Releases: Story = {
  parameters: { msw: { handlers: releaseCardHandlers() } },
  render: renderDialog,
  play: async ({ canvasElement }) => {
    const dialog = within(await dialogOf(canvasElement));
    const page = within(canvasElement.ownerDocument.body);
    const picker = await dialog.findByRole('button', { name: /^Release / });
    await waitFor(() => expect(picker).toHaveFocus());

    await userEvent.click(picker);

    const options = await page.findAllByRole('option');
    await expect(options.map((option) => option.textContent)).toEqual([
      STORY_RELEASES[0]!.version,
      'v1.5.0-rc1',
      'v1.3.0',
    ]);
  },
};

// Every Release is linked already: the dialog says so, with no picker and nothing to send.
export const NothingLeft: Story = {
  parameters: {
    msw: {
      handlers: releaseCardHandlers({
        releases: STORY_RELEASES.filter((release) =>
          LIVE_RELEASE_LINKS.some((link) => link.release.id === release.id),
        ),
      }),
    },
  },
  render: renderDialog,
  play: async ({ canvasElement }) => {
    const dialog = within(await dialogOf(canvasElement));

    const notice = await dialog.findByText(
      'No release is left to link to this feature.',
    );
    // The dialog fades in.
    await waitFor(() => expect(notice).toBeVisible());
    await expect(dialog.queryByRole('button', { name: 'Link' })).toBeNull();
  },
};

// The Releases cannot be read: the API's words, with a way to ask again.
export const ReleasesFailed: Story = {
  parameters: {
    msw: {
      handlers: [failedReleases(), ...releaseCardHandlers().slice(0, 1)],
    },
  },
  render: renderDialog,
  play: async ({ canvasElement }) => {
    const dialog = within(await dialogOf(canvasElement));

    const problem = await dialog.findByText('The releases could not be read.');
    // The dialog fades in.
    await waitFor(() => expect(problem).toBeVisible());
    await expect(dialog.getByRole('button', { name: 'Retry' })).toBeVisible();
  },
};
