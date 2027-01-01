import type { QueryClient } from '@tanstack/react-query';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { delay, HttpResponse } from 'msw';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { handleListFeatureLinkedFlags } from '@/api-client/msw.gen';
import { grantedScopesQueryKey } from '@/lib/granted-scopes';
import { StorybookRouter } from '@/test-fixtures/storybook-router';
import { FeatureFlagsCard } from '../links/feature-flags-card';
import {
  failedFlags,
  failedLinks,
  flagCardHandlers,
  LIVE_LINKS,
  LONG_NAME_LINK,
} from './feature-flags-card-data';
import { expectLongNameToWrap } from './links-card-assertions';

const meta = {
  title: 'Features/FeatureCatalog/FlagsCard',
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
} satisfies Meta;

export default meta;
type Story = StoryObj;

const WRITER = ['read:features', 'write:features', 'read:feature_flags'];
const READER = ['read:features', 'read:feature_flags'];
const WRITER_WITHOUT_FLAGS = ['read:features', 'write:features'];

// What the page does for the card: it holds whether the switch of the ended links is on.
function CardOfAPage() {
  const [showEnded, setShowEnded] = useState(false);

  return (
    <FeatureFlagsCard
      featureSlug="new-checkout"
      onShowEndedChange={setShowEnded}
      showEnded={showEnded}
    />
  );
}

const renderCard = (scopes: readonly string[] | null = WRITER) => (
  <StorybookRouter
    initialEntries={['/catalog/features/new-checkout']}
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
        handleListFeatureLinkedFlags(async () => {
          await delay('infinite');

          return HttpResponse.json([]);
        }),
        ...flagCardHandlers(),
      ],
    },
  },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('status', {
        name: 'Loading the feature flags',
      }),
    ).toBeVisible();
  },
};

// The links could not be read: the API's words, and a way to ask again. The rest of the page is not
// the card's to break.
export const FailedLinks: Story = {
  parameters: { msw: { handlers: [failedLinks(), ...flagCardHandlers()] } },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(
      await canvas.findByText('The linked feature flags could not be read'),
    ).toBeVisible();
    await expect(canvas.getByText('The links could not be read.')).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Retry' })).toBeVisible();
  },
};

// A Feature linked to no flag, read by a session that may not link: it is told so, and nothing is offered.
export const EmptyForAReader: Story = {
  parameters: { msw: { handlers: flagCardHandlers({ links: [] }) } },
  render: () => renderCard(READER),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(await canvas.findByTestId('feature-flags-empty')).toBeVisible();
    await expect(canvas.getByText('This feature is linked to no feature flag.')).toBeVisible();
    await expect(canvas.queryByRole('link', { name: 'Link a flag' })).toBeNull();
  },
};

// The same for a session that may link: the empty state invites it, and so does the header.
export const EmptyForAWriter: Story = {
  parameters: { msw: { handlers: flagCardHandlers({ links: [] }) } },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(await canvas.findByTestId('feature-flags-empty')).toBeVisible();
    await waitFor(() =>
      expect(canvas.getAllByRole('link', { name: 'Link a flag' })).toHaveLength(2),
    );
  },
};

// Each role and none, the type of each flag and the beta stage of the flags that name one: a stage of the
// console's own, and one of the organization's, shown as written. A flag with none has a dash.
export const EveryRole: Story = {
  parameters: { msw: { handlers: flagCardHandlers() } },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await canvas.findByText('Checkout gate');
    const cells = (name: string) =>
      within(rowOf(canvas, name))
        .getAllByRole('cell')
        .map((cell) => cell.innerText.replace(/\s+/g, ' ').trim());
    await waitFor(() => expect(cells('Checkout rollout')[3]).toBe('Public beta'));
    await expect(cells('Checkout gate')).toEqual([
      'Checkout gate checkout-gate',
      'Boolean',
      'Gating',
      '—',
      'Mar 3, 2026',
      'Unlink',
    ]);
    await expect(cells('Checkout banner').slice(1, 4)).toEqual(['Object (JSON)', 'None', 'limited_preview']);
    await expect(cells('Checkout experiment').slice(1, 4)).toEqual(['Number', 'A/B test', 'Private beta']);
    await expect(cells('Checkout kill switch')[2]).toBe('Kill switch');
  },
};

// A session that may read a Feature and not write one reads the role as text, with a dash for none, and has no action.
export const ReadOnly: Story = {
  parameters: { msw: { handlers: flagCardHandlers() } },
  render: () => renderCard(READER),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await canvas.findByText('Checkout gate');
    await expect(canvas.queryByRole('button', { name: /Edit the role/ })).toBeNull();
    await expect(canvas.queryByRole('button', { name: /^Unlink/ })).toBeNull();
    await expect(canvas.queryByRole('link', { name: 'Link a flag' })).toBeNull();
    await expect(
      within(rowOf(canvas, 'Checkout banner')).getAllByRole('cell')[2],
    ).toHaveTextContent('—');
  },
};

// The switch adds the links that ended after the live ones, muted: the role the link had as text, no action,
// and no link to a flag that is gone.
export const EndedLinksShown: Story = {
  parameters: { msw: { handlers: flagCardHandlers() } },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await canvas.findByText('Checkout gate');
    await expect(canvas.queryByText('Legacy importer')).toBeNull();
    await userEvent.click(canvas.getByRole('switch', { name: 'Show ended links' }));

    await canvas.findByText('Legacy importer');
    const gone = rowOf(canvas, 'Legacy importer');
    await expect(within(gone).queryByRole('link')).toBeNull();
    await expect(gone).toHaveTextContent('Flag deleted Feb 25, 2026');
    await expect(rowOf(canvas, 'Import wizard')).toHaveTextContent('Unlinked Feb 20, 2026');
    await expect(within(rowOf(canvas, 'Import wizard')).queryByRole('button')).toBeNull();
  },
};

// A session that may write the Feature and not read flags: dashes where the beta stage would be, and one muted
// sentence in place of the button that links.
export const CannotReadFlags: Story = {
  parameters: { msw: { handlers: flagCardHandlers() } },
  render: () => renderCard(WRITER_WITHOUT_FLAGS),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await canvas.findByText('Checkout rollout');
    await expect(
      canvas.getByText(
        'Linking a flag needs the right to read feature flags, which your session does not have.',
      ),
    ).toBeVisible();
    await expect(canvas.queryByRole('link', { name: 'Link a flag' })).toBeNull();
    await expect(
      within(rowOf(canvas, 'Checkout rollout')).getAllByRole('cell')[3],
    ).toHaveTextContent('—');
  },
};

// The flags of the organization cannot be read: the card stays as it is, with dashes, and says so with a way to ask again.
export const FlagsFailed: Story = {
  parameters: { msw: { handlers: [failedFlags(), ...flagCardHandlers().slice(0, 1)] } },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await canvas.findByText('Checkout rollout');
    await expect(
      await canvas.findByText('The feature flags could not be read, so none can be linked for now.'),
    ).toBeVisible();
    await expect(
      within(rowOf(canvas, 'Checkout rollout')).getAllByRole('cell')[3],
    ).toHaveTextContent('—');
  },
};

// A name that has to wrap in its cell instead of widening the table.
export const LongFlagName: Story = {
  parameters: {
    msw: { handlers: flagCardHandlers({ links: [LONG_NAME_LINK, ...LIVE_LINKS] }) },
  },
  // The card is narrower than the name, but wide enough for the other columns: only a name that
  // wraps keeps the table inside it.
  render: () => <div className="w-[800px] max-w-full">{renderCard()}</div>,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expectLongNameToWrap(canvasElement, {
      longName: /^A flag whose name is so long/,
      shortName: 'Checkout gate',
    });
    await expect(canvas.getAllByRole('row').length).toBeGreaterThan(5);
  },
};
