import type { Meta, StoryObj } from '@storybook/react-vite';
import type { QueryClient } from '@tanstack/react-query';
import { delay, HttpResponse } from 'msw';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { handleListFeatureLinkedFlags } from '@/api-client/msw.gen';
import { grantedScopesQueryKey } from '@/lib/granted-scopes';
import {
  CHECKOUT,
  failedLinkedFeaturesHandlers,
  LONG_NAME_FEATURE,
  REPORT_EXPORTS,
  linkedFeaturesHandlers,
  linkedFlagHandlers,
  slowLinkedFeaturesHandlers,
} from '@/test-fixtures/linked-features-story-data';
import { buildFeatureFlag } from '@/test-fixtures/storybook-feature-catalog-fixtures';
import { StorybookRouter } from '@/test-fixtures/storybook-router';
import { FeatureFlagFeatureCard } from '../feature-flag-feature-card';

const meta = {
  title: 'Features/FeatureFlags/FeatureFlagFeatureCard',
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
} satisfies Meta;

export default meta;
type Story = StoryObj;

const FLAG = buildFeatureFlag({ name: 'Checkout gate', slug: 'checkout-gate' });

const renderCard = (scopes: readonly string[] | null = null) => (
  <StorybookRouter
    initialEntries={['/feature-flags/checkout-gate']}
    seed={(client: QueryClient) =>
      client.setQueryData(grantedScopesQueryKey, scopes)
    }
  >
    <FeatureFlagFeatureCard featureFlag={FLAG} />
  </StorybookRouter>
);

// A skeleton stands where the Feature will be while it is read.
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

const servedHandlers = (features = [CHECKOUT], role: 'ROLLOUT' | null = 'ROLLOUT') => [
  ...linkedFeaturesHandlers(features),
  ...linkedFlagHandlers(FLAG, role),
];

// The flag serves one Feature: its name, which opens its page, its stage, the role the Feature
// gives the flag, edited where it is shown, and the action that unlinks. Nothing offers a link. The
// window is one where the Overview has one column, which is where the card is as wide as the page.
export const OneFeature: Story = {
  globals: { viewport: { value: 'tablet', isRotated: false } },
  parameters: { msw: { handlers: servedHandlers() } },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    const link = await canvas.findByRole('link', { name: 'New checkout' });
    await expect(link).toHaveAttribute('href', '/catalog/features/new-checkout');
    await expect(within(link.closest('li') as HTMLElement).getByText('Beta')).toBeVisible();
    await expect(
      await canvas.findByRole('button', { description: 'Edit the role of Checkout gate' }),
    ).toHaveTextContent('Rollout');
    const unlink = canvas.getByRole('button', { name: 'Unlink from New checkout' });
    await expect(unlink).toBeVisible();
    await expect(canvas.queryByRole('link', { name: 'Link to a feature' })).toBeNull();

    // One group, in a card as wide as the page where the Overview has one column: the role is on the
    // line of the stage, and "Unlink" on the line of the name, close to it.
    const row = link.closest('li') as HTMLElement;
    const stage = (row.querySelector('[data-stage]') as HTMLElement).getBoundingClientRect();
    const role = canvas
      .getByRole('button', { description: 'Edit the role of Checkout gate' })
      .getBoundingClientRect();
    await expect(role.top).toBeLessThan(stage.bottom);
    await expect(role.bottom).toBeGreaterThan(stage.top);
    const name = link.getBoundingClientRect();
    const action = unlink.getBoundingClientRect();
    await expect(action.top + action.height / 2).toBeGreaterThan(name.top);
    await expect(action.top + action.height / 2).toBeLessThan(name.bottom);
    await expect(action.right - name.left).toBeLessThan(480);
  },
};

// A session that may read and not write: the role is text, and there is no action.
export const OneFeatureForAReader: Story = {
  parameters: { msw: { handlers: servedHandlers() } },
  render: () => renderCard(['read:features', 'read:feature_flags']),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(await canvas.findByText('Rollout')).toBeVisible();
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

// The role is read from the links of the Feature: a skeleton stands in its place meanwhile.
export const RoleLoading: Story = {
  parameters: {
    msw: {
      handlers: [
        ...linkedFeaturesHandlers([CHECKOUT]),
        handleListFeatureLinkedFlags(async () => {
          await delay('infinite');

          return HttpResponse.json([]);
        }),
      ],
    },
  },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('status', { name: 'Loading the role' }),
    ).toBeVisible();
  },
};

export const RoleFailed: Story = {
  parameters: {
    msw: {
      handlers: [
        ...linkedFeaturesHandlers([CHECKOUT]),
        handleListFeatureLinkedFlags(() =>
          HttpResponse.json(
            { code: 'UNAVAILABLE', detail: 'The links are down.', status: 503 },
            { status: 503 },
          ),
        ),
      ],
    },
  },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(await canvas.findByText('The role could not be read')).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Unlink from New checkout' })).toBeVisible();
  },
};

// In the row of a card on a phone, the title of the problem wraps rather than being cut.
export const RoleFailedOnAPhone: Story = {
  parameters: RoleFailed.parameters,
  render: () => <div style={{ maxWidth: 343 }}>{renderCard()}</div>,
  play: async ({ canvasElement }) => {
    const title = await within(canvasElement).findByText('The role could not be read');
    const line = Number.parseFloat(getComputedStyle(title).lineHeight);

    await expect(title.clientHeight).toBeGreaterThan(line * 1.5);
    await expect(title.scrollHeight).toBeLessThanOrEqual(title.clientHeight);
  },
};

// Unlinking is asked for, and confirmed in a dialog that says what stays.
export const Unlinking: Story = {
  parameters: { msw: { handlers: servedHandlers() } },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    await userEvent.click(
      await within(canvasElement).findByRole('button', { name: 'Unlink from New checkout' }),
    );

    const body = within(canvasElement.ownerDocument.body);
    const confirmation = await body.findByRole('alertdialog', { name: 'Unlink from New checkout?' });
    // The dialog fades in.
    await waitFor(() => expect(confirmation).toBeVisible());
  },
};

// The API never answers several for a flag; if it did, none would be hidden.
export const SeveralFeatures: Story = {
  parameters: {
    msw: { handlers: linkedFeaturesHandlers([CHECKOUT, REPORT_EXPORTS]) },
  },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await canvas.findByRole('link', { name: 'New checkout' });
    await expect(canvas.getByRole('link', { name: 'Report exports' })).toBeVisible();
  },
};

// A flag that serves no Feature says so, in a muted sentence, and offers to link one.
export const NoFeature: Story = {
  parameters: { msw: { handlers: linkedFeaturesHandlers([]) } },
  render: () => renderCard(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(await canvas.findByText('This flag releases no feature.')).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'Link to a feature' })).toHaveAttribute(
      'href',
      '/feature-flags/checkout-gate/link-feature',
    );
  },
};

export const NoFeatureForAReader: Story = {
  parameters: { msw: { handlers: linkedFeaturesHandlers([]) } },
  render: () => renderCard(['read:features']),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await canvas.findByText('This flag releases no feature.');
    await expect(canvas.queryByRole('link')).toBeNull();
  },
};

// The read failed: the API's words and a way to ask again, inside the card.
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

// A session that holds the scopes of flags and not of Features is told so, and nothing is asked.
export const SessionWithoutFeatures: Story = {
  parameters: { msw: { handlers: linkedFeaturesHandlers([CHECKOUT]) } },
  render: () => renderCard(['read:feature_flags']),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(
      await canvas.findByText(
        'Showing the feature of this flag needs the read:features scope, which your session does not hold.',
      ),
    ).toBeVisible();
    await expect(canvas.queryByRole('link')).toBeNull();
  },
};

// A long name wraps inside its row, with its stage under it, within the card.
export const LongFeatureName: Story = {
  parameters: { msw: { handlers: servedHandlers([LONG_NAME_FEATURE], null) } },
  render: () => (
    <div style={{ maxWidth: 360 }}>{renderCard()}</div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const card = canvasElement.querySelector<HTMLElement>('[data-slot="card"]');
    const link = await canvas.findByRole('link', { name: /A feature whose name/ });
    const row = link.closest('li') as HTMLElement;

    await expect(link.scrollWidth).toBeLessThanOrEqual(link.clientWidth);
    await expect(row.getBoundingClientRect().right).toBeLessThanOrEqual(
      (card as HTMLElement).getBoundingClientRect().right,
    );
    await expect(
      row.querySelector('[data-stage]')?.getBoundingClientRect().right,
    ).toBeLessThanOrEqual((card as HTMLElement).getBoundingClientRect().right);
  },
};
