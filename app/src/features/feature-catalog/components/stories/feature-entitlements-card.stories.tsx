import type { QueryClient } from '@tanstack/react-query';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { delay, HttpResponse } from 'msw';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { handleListFeatureLinkedEntitlements } from '@/api-client/msw.gen';
import { grantedScopesQueryKey } from '@/lib/granted-scopes';
import { StorybookRouter } from '@/test-fixtures/storybook-router';
import { FeatureEntitlementsCard } from '../links/feature-entitlements-card';
import {
  entitlementCardHandlers,
  failedEntitlementLinks,
  failedEntitlements,
  LIVE_LINKS,
  LONG_NAME_LINK,
} from './feature-entitlements-card-data';
import { expectLongNameToWrap } from './links-card-assertions';

const meta = {
  title: 'Features/FeatureCatalog/EntitlementsCard',
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
} satisfies Meta;

export default meta;
type Story = StoryObj;

const WRITER = ['read:features', 'write:features', 'read:entitlements'];
const READER = ['read:features', 'read:entitlements'];
const WRITER_WITHOUT_ENTITLEMENTS = ['read:features', 'write:features'];

// What the page does for the card: it holds whether the switch of the ended links is on.
function CardOfAPage() {
  const [showEnded, setShowEnded] = useState(false);

  return (
    <FeatureEntitlementsCard
      featureSlug="team-workspaces"
      onShowEndedChange={setShowEnded}
      showEnded={showEnded}
    />
  );
}

const renderCard = (scopes: readonly string[] | null = WRITER) => (
  <StorybookRouter
    initialEntries={['/catalog/features/team-workspaces']}
    seed={(client: QueryClient) =>
      client.setQueryData(grantedScopesQueryKey, scopes)
    }
  >
    <CardOfAPage />
  </StorybookRouter>
);

const rowOf = (canvas: ReturnType<typeof within>, name: string) =>
  canvas.getByText(name, { exact: true }).closest('tr') as HTMLElement;

// A skeleton stands where the rows will be while the links are read.
export const Loading: Story = {
  parameters: {
    msw: {
      handlers: [
        handleListFeatureLinkedEntitlements(async () => {
          await delay('infinite');

          return HttpResponse.json([]);
        }),
        ...entitlementCardHandlers(),
      ],
    },
  },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('status', {
        name: 'Loading the entitlements',
      }),
    ).toBeVisible();
  },
};

// The links could not be read: the API's words, and a way to ask again. The rest of the page is not
// the card's to break.
export const FailedLinks: Story = {
  parameters: {
    msw: { handlers: [failedEntitlementLinks(), ...entitlementCardHandlers()] },
  },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(
      await canvas.findByText('The linked entitlements could not be read'),
    ).toBeVisible();
    await expect(canvas.getByText('The links could not be read.')).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Retry' })).toBeVisible();
  },
};

// A Feature linked to no entitlement, read by a session that may not link: it is told so, and nothing is offered.
export const EmptyForAReader: Story = {
  parameters: { msw: { handlers: entitlementCardHandlers({ links: [] }) } },
  render: () => renderCard(READER),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(
      await canvas.findByTestId('feature-entitlements-empty'),
    ).toBeVisible();
    await expect(
      canvas.getByText('This feature is linked to no entitlement.'),
    ).toBeVisible();
    await expect(
      canvas.queryByRole('link', { name: 'Link an entitlement' }),
    ).toBeNull();
  },
};

// The same for a session that may link: the empty state invites it, and so does the header.
export const EmptyForAWriter: Story = {
  parameters: { msw: { handlers: entitlementCardHandlers({ links: [] }) } },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(
      await canvas.findByTestId('feature-entitlements-empty'),
    ).toBeVisible();
    await waitFor(() =>
      expect(
        canvas.getAllByRole('link', { name: 'Link an entitlement' }),
      ).toHaveLength(2),
    );
  },
};

// One of each type, with the date each was linked, and the button that unlinks.
export const EveryType: Story = {
  parameters: { msw: { handlers: entitlementCardHandlers() } },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await canvas.findByText('Seats');
    const cells = (name: string) =>
      within(rowOf(canvas, name))
        .getAllByRole('cell')
        .map((cell) => cell.innerText.replace(/\s+/g, ' ').trim());
    await expect(cells('Seats')).toEqual([
      'Seats seats',
      'Number',
      'Mar 3, 2026',
      'Unlink',
    ]);
    await expect(cells('Single sign-on')[1]).toBe('Boolean');
    await expect(cells('Audit retention')[1]).toBe('Config');
    await expect(cells('AI credits')[1]).toBe('AI Credit');
  },
};

// A session that may read a Feature and not write one has no action.
export const ReadOnly: Story = {
  parameters: { msw: { handlers: entitlementCardHandlers() } },
  render: () => renderCard(READER),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await canvas.findByText('Seats');
    await expect(canvas.queryByRole('button', { name: /^Unlink/ })).toBeNull();
    await expect(
      canvas.queryByRole('link', { name: 'Link an entitlement' }),
    ).toBeNull();
    await expect(within(rowOf(canvas, 'Seats')).getAllByRole('cell')).toHaveLength(3);
  },
};

// The switch adds the links that ended after the live ones, muted: no action, and no link to an
// entitlement that is gone.
export const EndedLinksShown: Story = {
  parameters: { msw: { handlers: entitlementCardHandlers() } },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await canvas.findByText('Seats');
    await expect(canvas.queryByText('Import quota')).toBeNull();
    await userEvent.click(canvas.getByRole('switch', { name: 'Show ended links' }));

    await canvas.findByText('Import quota');
    const gone = rowOf(canvas, 'Import quota');
    await expect(within(gone).queryByRole('link')).toBeNull();
    await expect(gone).toHaveTextContent('Entitlement deleted Feb 25, 2026');
    await expect(rowOf(canvas, 'Import rows')).toHaveTextContent(
      'Unlinked Feb 20, 2026',
    );
    await expect(
      within(rowOf(canvas, 'Import rows')).queryByRole('button'),
    ).toBeNull();
  },
};

// A session that may write the Feature and not read entitlements: one muted sentence in place of the
// button that links, and the rows still there to unlink.
export const CannotReadEntitlements: Story = {
  parameters: { msw: { handlers: entitlementCardHandlers() } },
  render: () => renderCard(WRITER_WITHOUT_ENTITLEMENTS),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await canvas.findByText('Seats');
    await expect(
      canvas.getByText(
        'Linking an entitlement needs the right to read entitlements, which your session does not have.',
      ),
    ).toBeVisible();
    await expect(
      canvas.queryByRole('link', { name: 'Link an entitlement' }),
    ).toBeNull();
    await expect(canvas.getByRole('button', { name: 'Unlink Seats' })).toBeVisible();
  },
};

// The entitlements of the organization cannot be read: the card stays as it is, and says so with a way to ask again.
export const EntitlementsFailed: Story = {
  parameters: {
    msw: {
      handlers: [failedEntitlements(), ...entitlementCardHandlers().slice(0, 1)],
    },
  },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await canvas.findByText('Seats');
    await expect(
      await canvas.findByText(
        'The entitlements could not be read, so none can be linked for now.',
      ),
    ).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Retry' })).toBeVisible();
  },
};

// A name that has to wrap in its cell instead of widening the table.
export const LongEntitlementName: Story = {
  parameters: {
    msw: {
      handlers: entitlementCardHandlers({ links: [LONG_NAME_LINK, ...LIVE_LINKS] }),
    },
  },
  // The card is narrower than the name, but wide enough for the other columns: only a name that
  // wraps keeps the table inside it.
  render: () => <div className="w-[640px] max-w-full">{renderCard()}</div>,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expectLongNameToWrap(canvasElement, {
      longName: /^An entitlement whose name is so long/,
      shortName: 'Seats',
    });
    await expect(canvas.getAllByRole('row').length).toBeGreaterThan(4);
  },
};
