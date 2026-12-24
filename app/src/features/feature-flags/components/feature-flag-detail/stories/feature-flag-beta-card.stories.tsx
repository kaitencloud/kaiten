import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor, within } from 'storybook/test';
import { buildFeatureFlag } from '@/test-fixtures/storybook-feature-catalog-fixtures';
import { StorybookRouter } from '@/test-fixtures/storybook-router';
import { FeatureFlagBetaCard } from '../feature-flag-beta-card';

const meta = {
  title: 'Features/FeatureFlags/FeatureFlagBetaCard',
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
} satisfies Meta;

export default meta;
type Story = StoryObj;

// The third column of the Overview, on the narrowest screen that has columns.
const COLUMN = 346;

const renderCard = (metadata: Record<string, unknown>) => (
  <StorybookRouter>
    <div style={{ maxWidth: COLUMN }}>
      <FeatureFlagBetaCard
        featureFlag={{ ...buildFeatureFlag({ name: 'Checkout gate', slug: 'checkout-gate' }), metadata }}
        onSaveFields={async () => {}}
      />
    </div>
  </StorybookRouter>
);

/** Each value is within the card, and the pencil before it does not cover the label of its row. */
const expectRowsWithinCard = async (canvasElement: HTMLElement) => {
  const card = canvasElement.querySelector('[data-slot="card"]') as HTMLElement;
  const { paddingRight } = getComputedStyle(
    card.querySelector('[data-slot="card-content"]') as HTMLElement,
  );
  const edge =
    card.getBoundingClientRect().right - Number.parseFloat(paddingRight);

  for (const value of within(card).getAllByRole('button')) {
    const row = value.closest('.group\\/detail-row') as HTMLElement;
    const label = (row.firstElementChild as HTMLElement).getBoundingClientRect();
    const pencil = (value.querySelector('svg') as SVGElement).getBoundingClientRect();

    // The text itself, which a box that does not wrap could let out.
    const text = document.createRange();
    text.selectNodeContents(value.querySelector('span') as HTMLElement);
    await expect(text.getBoundingClientRect().right).toBeLessThanOrEqual(edge + 1);
    await expect(pencil.left).toBeGreaterThanOrEqual(label.right);
  }
};

export const NotABeta: Story = {
  render: () => renderCard({}),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(await canvas.findByText('Not a beta')).toBeVisible();
    await expect(canvas.getAllByRole('button')).toHaveLength(1);
  },
};

// At a stage customers may see, the copy shown to them: a long title wraps, as the description does.
export const PublicBeta: Story = {
  render: () =>
    renderCard({
      description:
        'Pay in one page instead of four. Your saved cards, addresses and vouchers are there from the start.',
      stage: 'public_beta',
      title: 'A faster checkout, on a single page, with your saved cards',
    }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await waitFor(() => expect(canvas.getAllByRole('button')).toHaveLength(3));
    await expectRowsWithinCard(canvasElement);
  },
};

// A stage of the organization's own is shown as it is written, however long.
export const StageOfItsOwn: Story = {
  render: () => renderCard({ stage: 'limited_preview_for_the_design_partners' }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await canvas.findByRole('button', { name: 'limited_preview_for_the_design_partners' });
    await expectRowsWithinCard(canvasElement);
  },
};
