import type { QueryClient } from '@tanstack/react-query';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { delay, HttpResponse } from 'msw';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { handleListFeatureLinkedReleases } from '@/api-client/msw.gen';
import { grantedScopesQueryKey } from '@/lib/granted-scopes';
import { StorybookRouter } from '@/test-fixtures/storybook-router';
import { FeatureReleasesCard } from '../links/feature-releases-card';
import {
  failedReleaseLinks,
  failedReleases,
  LIVE_RELEASE_LINKS,
  LONG_VERSION_LINK,
  releaseCardHandlers,
} from './feature-releases-card-data';
import { expectLongNameToWrap } from './links-card-assertions';

const meta = {
  title: 'Features/FeatureCatalog/FeatureReleasesCard',
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
} satisfies Meta;

export default meta;
type Story = StoryObj;

const WRITER = ['read:features', 'write:features', 'read:releases'];
const READER = ['read:features', 'read:releases'];
const WRITER_WITHOUT_RELEASES = ['read:features', 'write:features'];

// What the page does for the card: it holds whether the switch of the ended links is on.
function CardOfAPage() {
  const [showEnded, setShowEnded] = useState(false);

  return (
    <FeatureReleasesCard
      featureSlug="bulk-import"
      onShowEndedChange={setShowEnded}
      showEnded={showEnded}
    />
  );
}

const renderCard = (scopes: readonly string[] | null = WRITER) => (
  <StorybookRouter
    initialEntries={['/catalog/features/bulk-import']}
    seed={(client: QueryClient) =>
      client.setQueryData(grantedScopesQueryKey, scopes)
    }
  >
    <CardOfAPage />
  </StorybookRouter>
);

const rowOf = (canvas: ReturnType<typeof within>, version: string) =>
  canvas.getByText(version, { exact: true }).closest('tr') as HTMLElement;

// A skeleton stands where the rows will be while the links are read.
export const Loading: Story = {
  parameters: {
    msw: {
      handlers: [
        handleListFeatureLinkedReleases(async () => {
          await delay('infinite');

          return HttpResponse.json([]);
        }),
        ...releaseCardHandlers(),
      ],
    },
  },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('status', {
        name: 'Loading the releases',
      }),
    ).toBeVisible();
  },
};

// The links could not be read: the API's words, and a way to ask again. The rest of the page is not
// the card's to break.
export const FailedLinks: Story = {
  parameters: {
    msw: { handlers: [failedReleaseLinks(), ...releaseCardHandlers()] },
  },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(
      await canvas.findByText('The linked releases could not be read'),
    ).toBeVisible();
    await expect(canvas.getByText('The links could not be read.')).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Retry' })).toBeVisible();
  },
};

// No Release linked, read by a session that may not link: it is told so, and nothing is offered.
export const EmptyForAReader: Story = {
  parameters: { msw: { handlers: releaseCardHandlers({ links: [] }) } },
  render: () => renderCard(READER),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(
      await canvas.findByTestId('feature-releases-empty'),
    ).toBeVisible();
    await expect(
      canvas.getByText('No release is linked to this feature.'),
    ).toBeVisible();
    await expect(
      canvas.queryByRole('link', { name: 'Link a release' }),
    ).toBeNull();
  },
};

// The same for a session that may link: the empty state invites it, and so does the header.
export const EmptyForAWriter: Story = {
  parameters: { msw: { handlers: releaseCardHandlers({ links: [] }) } },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(
      await canvas.findByTestId('feature-releases-empty'),
    ).toBeVisible();
    await waitFor(() =>
      expect(
        canvas.getAllByRole('link', { name: 'Link a release' }),
      ).toHaveLength(2),
    );
  },
};

// Each Release by its version and its slug, with the date it was linked, and the button that unlinks.
export const LinkedReleases: Story = {
  parameters: { msw: { handlers: releaseCardHandlers() } },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await canvas.findByText('v1.6.0');
    const cells = within(rowOf(canvas, 'v1.6.0'))
      .getAllByRole('cell')
      .map((cell) => cell.innerText.replace(/\s+/g, ' ').trim());
    await expect(cells).toEqual([
      'v1.6.0 release-1-6-0',
      'Mar 26, 2026',
      'Unlink',
    ]);
    await expect(canvas.getByRole('link', { name: 'v1.6.0' })).toHaveAttribute(
      'href',
      '/releases/release-1-6-0',
    );
  },
};

// A session that may read a Feature and not write one has no action.
export const ReadOnly: Story = {
  parameters: { msw: { handlers: releaseCardHandlers() } },
  render: () => renderCard(READER),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await canvas.findByText('v1.6.0');
    await expect(canvas.queryByRole('button', { name: /^Unlink/ })).toBeNull();
    await expect(
      canvas.queryByRole('link', { name: 'Link a release' }),
    ).toBeNull();
    await expect(
      within(rowOf(canvas, 'v1.6.0')).getAllByRole('cell'),
    ).toHaveLength(2);
  },
};

// The switch adds the links that ended after the live ones, muted: no action, and no link to a
// Release that was deleted.
export const EndedLinksShown: Story = {
  parameters: { msw: { handlers: releaseCardHandlers() } },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await canvas.findByText('v1.6.0');
    await expect(canvas.queryByText('v1.2.0')).toBeNull();
    await userEvent.click(
      canvas.getByRole('switch', { name: 'Show ended links' }),
    );

    await canvas.findByText('v1.2.0');
    const gone = rowOf(canvas, 'v1.2.0');
    await expect(within(gone).queryByRole('link')).toBeNull();
    await expect(gone).toHaveTextContent('Release deleted Feb 27, 2026');
    await expect(rowOf(canvas, 'v1.3.0')).toHaveTextContent(
      'Unlinked Mar 5, 2026',
    );
    await expect(
      within(rowOf(canvas, 'v1.3.0')).queryByRole('button'),
    ).toBeNull();
  },
};

// A session that may write the Feature and not read releases: one muted sentence in place of the
// button that links, and the rows still there to unlink.
export const CannotReadReleases: Story = {
  parameters: { msw: { handlers: releaseCardHandlers() } },
  render: () => renderCard(WRITER_WITHOUT_RELEASES),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await canvas.findByText('v1.6.0');
    await expect(
      canvas.getByText(
        'Linking a release needs the right to read releases, which your session does not have.',
      ),
    ).toBeVisible();
    await expect(
      canvas.queryByRole('link', { name: 'Link a release' }),
    ).toBeNull();
    await expect(
      canvas.getByRole('button', { name: 'Unlink v1.6.0' }),
    ).toBeVisible();
  },
};

// The Releases of the organization cannot be read: the card stays as it is, and says so with a way to ask again.
export const ReleasesFailed: Story = {
  parameters: {
    msw: {
      handlers: [failedReleases(), ...releaseCardHandlers().slice(0, 1)],
    },
  },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await canvas.findByText('v1.6.0');
    await expect(
      await canvas.findByText(
        'The releases could not be read, so none can be linked for now.',
      ),
    ).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Retry' })).toBeVisible();
  },
};

// A version that has to wrap in its cell instead of widening the table.
export const LongVersion: Story = {
  parameters: {
    msw: {
      handlers: releaseCardHandlers({
        links: [LONG_VERSION_LINK, ...LIVE_RELEASE_LINKS],
      }),
    },
  },
  // The card is narrower than the version, but wide enough for the other columns: only a version
  // that wraps keeps the table inside it.
  render: () => <div className="w-[640px] max-w-full">{renderCard()}</div>,
  play: async ({ canvasElement }) => {
    await expectLongNameToWrap(canvasElement, {
      longName: /^v2027\.01\.0-a-release-whose-version-is-so-long/,
      shortName: 'v1.6.0',
    });
  },
};
