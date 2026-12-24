import type { Meta, StoryObj } from '@storybook/react-vite';
import { HttpResponse, delay, http } from 'msw';
import { Suspense, useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { handleGetFeature } from '@/api-client/msw.gen';
import { StorybookRouter } from '@/test-fixtures/storybook-router';
import type { FeatureDetailSearch } from '../../schemas';
import { FeatureDetailPage } from '../detail/feature-detail-page';
import {
  EVERY_ROW,
  featureHandlers,
  LONG_HISTORY,
  LONG_NAME,
  NOTHING_OPTIONAL,
  unavailable,
} from './feature-story-data';

const meta = {
  title: 'Features/FeatureCatalog/Page',
  parameters: { layout: 'fullscreen' },
  tags: ['autodocs'],
} satisfies Meta;

export default meta;
type Story = StoryObj;

// What the route does for the page: it holds what the address would.
function PageOfARoute({ slug }: { slug: string }) {
  const [search, setSearch] = useState<FeatureDetailSearch>({});

  return (
    <FeatureDetailPage
      featureSlug={slug}
      onSearchChange={(change) =>
        setSearch((previous) => ({ ...previous, ...change }))
      }
      search={search}
    />
  );
}

// The page takes the height of its content, so that nothing of it scrolls inside the story.
const renderPage = (slug: string) => (
  <StorybookRouter initialEntries={[`/catalog/features/${slug}`]}>
    <div className="min-h-screen">
      <Suspense fallback={null}>
        <PageOfARoute slug={slug} />
      </Suspense>
    </div>
  </StorybookRouter>
);

const entriesOf = (canvas: ReturnType<typeof within>) =>
  within(canvas.getByRole('list', { name: 'Timeline' })).getAllByRole('listitem');

// What a refusal of the history does: the first read, then each next one, once, until the
// story is rendered again.
const refusals = { next: true, first: true };

// Every kind of row in the timeline, newest first: a Release linked then deleted and one linked then
// unlinked, an entitlement linked and unlinked, a flag linked with a role and without one, a role
// changed from a role to another, from none and to none, a flag unlinked and one deleted, then a
// CARRIED entry that names no Release as its date and its author, a target removed, changed,
// brought forward and postponed, a move with a Release that was deleted and one with a Release
// that exists and a note, and the creation.
export const EveryKindOfRow: Story = {
  parameters: { msw: { handlers: featureHandlers(EVERY_ROW) } },
  render: () => renderPage('single-sign-on'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await waitFor(() => expect(entriesOf(canvas)).toHaveLength(24));
    const kinds = entriesOf(canvas).map((entry) => entry.getAttribute('data-change') ?? entry.getAttribute('data-kind'));
    await expect(kinds).toEqual([
      'releaseLink',
      'releaseLink',
      'releaseLink',
      'releaseLink',
      'entitlementLink',
      'entitlementLink',
      'flagLink',
      'flagLink',
      'flagLink',
      'flagLink',
      'flagLink',
      'flagLink',
      'flagLink',
      'other',
      'removed',
      'changed',
      'moved',
      'broughtForward',
      'postponed',
      'moved',
      'postponed',
      'moved',
      'set',
      'created',
    ]);
    // What happened to each link, and the role it concerns, in words: the newest first.
    await expect(
      entriesOf(canvas)
        .slice(0, 13)
        .map((entry) => entry.querySelector('p')?.textContent),
    ).toEqual([
      'Release v1.2.0 deleted while linked',
      'Unlinked from release v1.4.0',
      'Linked to release v1.2.0',
      'Linked to release v1.4.0',
      'Unlinked from entitlement SSO seats',
      'Linked to entitlement SSO seats',
      'Unlinked from feature flag SSO banner',
      'Feature flag New login deleted while linked (role: Kill switch)',
      'Role Rollout removed from feature flag SSO banner',
      'Role Rollout given to feature flag SSO banner',
      'Linked to feature flag SSO banner',
      'Role on feature flag New login changed from Gating to Kill switch',
      'Linked to feature flag New login as Gating',
    ]);
    // An object that exists is named by a link to its page, one that was deleted in plain text:
    // a deleted Release and a deleted flag lead nowhere.
    const links = entriesOf(canvas)
      .slice(0, 13)
      .map((entry) =>
        within(entry).queryByRole('link')?.getAttribute('href') ?? null,
      );
    await expect(links).toEqual([
      null,
      '/releases/release-1-4-0',
      null,
      '/releases/release-1-4-0',
      '/catalog/entitlements/sso-seats',
      '/catalog/entitlements/sso-seats',
      '/feature-flags/sso-banner',
      null,
      '/feature-flags/sso-banner',
      '/feature-flags/sso-banner',
      '/feature-flags/sso-banner',
      '/feature-flags/new-login',
      '/feature-flags/new-login',
    ]);
    // The Releases the two moves of stage came with read the same way.
    const [deletedMove, releasedMove] = entriesOf(canvas).filter((entry) =>
      entry.textContent?.includes('with release'),
    );
    await expect(
      within(releasedMove!).getByRole('link', { name: 'v1.4.0' }),
    ).toHaveAttribute('href', '/releases/release-1-4-0');
    await expect(within(deletedMove!).getByText('v1.2.0')).toBeVisible();
    await expect(canvas.queryByRole('link', { name: 'v1.2.0' })).toBeNull();
  },
};

// Nothing optional: dashes for the description, no tags, no target, and one entry.
export const NothingOptional: Story = {
  parameters: { msw: { handlers: featureHandlers(NOTHING_OPTIONAL) } },
  render: () => renderPage('scheduled-reports'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(await canvas.findByText('No tags')).toBeVisible();
    await expect(canvas.getByText('No target')).toBeVisible();
    await waitFor(() => expect(entriesOf(canvas)).toHaveLength(1));
  },
};

// A name of ninety-seven characters, twenty tags and a description held to two lines in the header,
// and two people: Grace created it, Ada made the last change.
export const LongNameAndTags: Story = {
  parameters: { msw: { handlers: featureHandlers(LONG_NAME) } },
  render: () => renderPage('role-based-access-control'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(
      await canvas.findByRole('heading', { level: 1, name: /^Role-based access control/ }),
    ).toBeVisible();
    await expect(canvas.getByText('workspaces')).toBeVisible();
    await expect(canvas.getByText('Created by').parentElement).toHaveTextContent('Grace Hopper');
    await expect(canvas.getByText('Updated by').parentElement).toHaveTextContent('Ada Lovelace');
    await waitFor(() => expect(entriesOf(canvas)).toHaveLength(4));
  },
};

// A history of 125 entries, fifty at a time: "Load more" reads the next page and keeps the entries read.
export const HistoryThatPages: Story = {
  parameters: { msw: { handlers: featureHandlers(LONG_HISTORY) } },
  render: () => renderPage('report-builder'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => expect(entriesOf(canvas)).toHaveLength(50));

    await userEvent.click(canvas.getByRole('button', { name: 'Load more' }));

    await waitFor(() => expect(entriesOf(canvas)).toHaveLength(100));
    await expect(canvas.getByRole('button', { name: 'Load more' })).toBeVisible();
  },
};

// The first page of the history refused: the card says why, in the API's words, with a Retry,
// and the details and the lifecycle stay.
export const FailedHistory: Story = {
  beforeEach: () => {
    refusals.first = true;
  },
  parameters: {
    msw: {
      handlers: featureHandlers(EVERY_ROW, {
        refuse: (cursor) => {
          if (cursor === null && refusals.first) {
            refusals.first = false;

            return unavailable('The history could not be read right now.');
          }

          return undefined;
        },
      }),
    },
  },
  render: () => renderPage('single-sign-on'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    const error = await canvas.findByTestId('feature-timeline-error');
    await expect(error).toHaveTextContent('The history could not be read right now.');
    await expect(canvas.getByText('Lifecycle')).toBeVisible();

    await userEvent.click(within(error).getByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(entriesOf(canvas)).toHaveLength(24));
  },
};

// The next page refused: the entries read stay, the refusal shows under them and "Load more" asks again.
export const FailedNextPage: Story = {
  beforeEach: () => {
    refusals.next = true;
  },
  parameters: {
    msw: {
      handlers: featureHandlers(LONG_HISTORY, {
        refuse: (cursor) => {
          if (cursor !== null && refusals.next) {
            refusals.next = false;

            return unavailable('The next entries could not be read right now.');
          }

          return undefined;
        },
      }),
    },
  },
  render: () => renderPage('report-builder'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => expect(entriesOf(canvas)).toHaveLength(50));

    await userEvent.click(canvas.getByRole('button', { name: 'Load more' }));

    await expect(
      await canvas.findByText('The next entries could not be read right now.'),
    ).toBeVisible();
    await expect(entriesOf(canvas)).toHaveLength(50);

    await userEvent.click(canvas.getByRole('button', { name: 'Load more' }));

    await waitFor(() => expect(entriesOf(canvas)).toHaveLength(100));
  },
};

// Rows to be while the first page of the history is on the way; the rest of the page is there.
export const LoadingHistory: Story = {
  parameters: {
    msw: {
      handlers: [
        handleGetFeature({ body: EVERY_ROW.feature }),
        http.get('*/api/features/:featureSlug/history', async () => {
          await delay('infinite');

          return HttpResponse.json({ hasMore: false, items: [] });
        }),
      ],
    },
  },
  render: () => renderPage('single-sign-on'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(
      await canvas.findByRole('status', { name: 'Loading the timeline' }),
    ).toBeVisible();
    await expect(
      await canvas.findByRole('heading', { level: 1, name: 'Single sign-on' }),
    ).toBeVisible();
  },
};

export const EmptyHistory: Story = {
  parameters: {
    msw: {
      handlers: featureHandlers({ feature: NOTHING_OPTIONAL.feature, history: [] }),
    },
  },
  render: () => renderPage('scheduled-reports'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(await canvas.findByTestId('feature-timeline-empty')).toHaveTextContent(
      'Nothing recorded yet',
    );
  },
};
