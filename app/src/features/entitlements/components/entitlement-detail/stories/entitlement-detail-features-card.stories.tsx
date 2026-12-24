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
import { buildEntitlement } from '@/test-fixtures/storybook-feature-catalog-fixtures';
import { StorybookRouter } from '@/test-fixtures/storybook-router';
import { EntitlementDetailFeaturesCard } from '../entitlement-detail-features-card';

const meta = {
  title: 'Features/Entitlements/EntitlementDetailFeaturesCard',
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
} satisfies Meta;

export default meta;
type Story = StoryObj;

const ENTITLEMENT = buildEntitlement({ name: 'Seats', slug: 'seats' });

// The names of the Features listed: the card also holds the link that offers another.
const listedLinks = (canvas: ReturnType<typeof within>) =>
  within(canvas.getByTestId('linked-features')).getAllByRole('link');

/**
 * "Unlink" is on the row of its Feature: its middle is on the first line of the name, it is after
 * the longest of its lines, and it ends before the row below it starts.
 */
const expectUnlinkOnRowOf = async (link: HTMLElement) => {
  const row = link.closest('li') as HTMLElement;
  // The link is a box around all its lines: its text has a rectangle for each.
  const text = document.createRange();
  text.selectNodeContents(link);
  const name = text.getClientRects()[0] as DOMRect;
  const unlink = within(row)
    .getByRole('button', { name: /^Unlink from / })
    .getBoundingClientRect();
  const middle = unlink.top + unlink.height / 2;

  await expect(middle).toBeGreaterThan(name.top);
  await expect(middle).toBeLessThan(name.bottom);
  await expect(unlink.left).toBeGreaterThan(link.getBoundingClientRect().right);
  const next = row.nextElementSibling;
  if (next) {
    await expect(unlink.bottom).toBeLessThanOrEqual(
      next.getBoundingClientRect().top,
    );
  }
};

// The card takes the third column of the overview, beside the long General card.
const renderCard = (
  scopes: readonly string[] | null = null,
  combined = false,
  maxWidth = 420,
) => (
  <StorybookRouter
    initialEntries={['/catalog/entitlements/seats']}
    seed={(client: QueryClient) =>
      client.setQueryData(grantedScopesQueryKey, scopes)
    }
  >
    <div style={{ maxWidth }}>
      <EntitlementDetailFeaturesCard
        combined={combined}
        entitlement={ENTITLEMENT}
      />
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

export const OneFeature: Story = {
  parameters: { msw: { handlers: linkedFeaturesHandlers([REPORT_EXPORTS]) } },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    const link = await canvas.findByRole('link', { name: 'Report exports' });
    await expect(link).toHaveAttribute('href', '/catalog/features/report-exports');
    await expect(
      within(link.closest('li') as HTMLElement).getByText('Generally available'),
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Unlink from Report exports' }),
    ).toBeVisible();
    await expect(
      canvas.getByRole('link', { name: 'Link to a feature' }),
    ).toHaveAttribute('href', '/catalog/entitlements/seats/link-feature');
  },
};

// Each Feature with the stage it is at.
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

    await canvas.findByRole('link', { name: 'New checkout' });
    await expect(listedLinks(canvas)).toHaveLength(4);
    await expect(canvas.getByText('Deprecated')).toBeVisible();
  },
};

// Five show, as the licenses do, and the rest on demand.
export const MoreThanFive: Story = {
  parameters: { msw: { handlers: linkedFeaturesHandlers(MANY_FEATURES) } },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await canvas.findByRole('link', { name: 'New checkout' });
    await expect(listedLinks(canvas)).toHaveLength(5);
    await userEvent.click(canvas.getByRole('button', { name: 'Show 3 more features' }));
    await expect(listedLinks(canvas)).toHaveLength(8);
    for (const link of listedLinks(canvas)) {
      await expectUnlinkOnRowOf(link);
    }
  },
};

export const NoFeature: Story = {
  parameters: { msw: { handlers: linkedFeaturesHandlers([]) } },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(
      await canvas.findByText('No feature is linked to this entitlement yet.'),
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
  render: () => renderCard(['read:features', 'read:entitlements']),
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

// Below the width where the overview has columns, the card is as wide as the page: "Unlink" is at the
// end of the row, as what a license grants is in the card above.
export const WideCard: Story = {
  parameters: {
    msw: { handlers: linkedFeaturesHandlers([CHECKOUT, REPORT_EXPORTS]) },
  },
  render: () => renderCard(null, false, 960),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole('link', { name: 'New checkout' });

    const list = canvas.getByTestId('linked-features').getBoundingClientRect();
    await expect(list.width).toBeGreaterThan(600);
    for (const unlink of canvas.getAllByRole('button', { name: /^Unlink from / })) {
      await expect(unlink.getBoundingClientRect().right).toBeCloseTo(list.right, 0);
    }
  },
};

// A combined entitlement is never granted, so nothing is linked to it and nothing is asked.
export const Combined: Story = {
  parameters: { msw: { handlers: linkedFeaturesHandlers([CHECKOUT]) } },
  render: () => renderCard(null, true),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(
      await canvas.findByText(/A combined entitlement is never granted/),
    ).toBeVisible();
    await expect(canvas.queryByRole('link')).toBeNull();
    await expect(canvas.queryByRole('button')).toBeNull();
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
    await expect(canvas.getByText('Features are down.')).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Retry' })).toBeVisible();
  },
};

// A session that holds the scope of entitlements and not of Features is told so, and nothing is asked.
export const SessionWithoutFeatures: Story = {
  parameters: { msw: { handlers: linkedFeaturesHandlers([CHECKOUT]) } },
  render: () => renderCard(['read:entitlements']),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(
      await canvas.findByText(
        'Showing the features of this entitlement needs the read:features scope, which your session does not hold.',
      ),
    ).toBeVisible();
    await expect(canvas.queryByRole('link')).toBeNull();
  },
};

// A long name wraps inside its row, with its stage under it, within the card.
export const LongFeatureName: Story = {
  parameters: { msw: { handlers: linkedFeaturesHandlers([LONG_NAME_FEATURE]) } },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const card = canvasElement.querySelector<HTMLElement>(
      '[data-slot="card"]',
    ) as HTMLElement;
    const link = await canvas.findByRole('link', { name: /A feature whose name/ });
    const row = link.closest('li') as HTMLElement;

    await expectUnlinkOnRowOf(link);
    await expect(link.scrollWidth).toBeLessThanOrEqual(link.clientWidth);
    await expect(row.getBoundingClientRect().right).toBeLessThanOrEqual(
      card.getBoundingClientRect().right,
    );
    await expect(
      row.querySelector('[data-stage]')?.getBoundingClientRect().right,
    ).toBeLessThanOrEqual(card.getBoundingClientRect().right);
    // The link that offers another, and the unlink of this one, stay within the card too.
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
