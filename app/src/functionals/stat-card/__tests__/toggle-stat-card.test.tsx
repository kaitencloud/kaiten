import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Activity } from 'lucide-react';
import { describe, expect, it, vi } from 'vite-plus/test';
import { StatCard } from '../stat-card';
import { ToggleStatCard } from '../toggle-stat-card';

function renderCard(
  props: Partial<React.ComponentProps<typeof ToggleStatCard>> = {},
) {
  const onPress = vi.fn();
  render(
    <StatCard.Row>
      <ToggleStatCard
        data-testid="card"
        icon={<Activity aria-hidden />}
        label="Terms expired"
        onPress={onPress}
        pressed={false}
        value={2}
        {...props}
      />
    </StatCard.Row>,
  );

  return onPress;
}

describe('ToggleStatCard', () => {
  it('names its button after what it counts and shows the figure', () => {
    renderCard({ helper: 'Within 30 days' });

    expect(
      screen.getByRole('button', { name: '2 Terms expired' }),
    ).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('2')).toBeVisible();
    expect(screen.getByText('Within 30 days')).toBeVisible();
  });

  it('puts the figure in the name of the button, and the helper in its description, and reads the figure once', () => {
    renderCard({ helper: 'Within 30 days' });

    const button = screen.getByRole('button', { name: '2 Terms expired' });
    expect(button).toHaveAccessibleDescription('Within 30 days');
    // The visible label stays in the name (label in name).
    expect(button.getAttribute('aria-label')).toContain('Terms expired');
    expect(screen.getByText('2')).toHaveAttribute('aria-hidden', 'true');
  });

  it('calls back when it is pressed, and says it is pressed when the list is narrowed to it', async () => {
    const onPress = renderCard({ pressed: true });

    const button = screen.getByRole('button', { name: '2 Terms expired' });
    expect(button).toHaveAttribute('aria-pressed', 'true');
    await userEvent.setup().click(button);
    expect(onPress).toHaveBeenCalledOnce();
  });

  it('leads nowhere when it is disabled', async () => {
    const onPress = renderCard({ disabled: true, value: 0 });

    const button = screen.getByRole('button', { name: '0 Terms expired' });
    expect(button).toBeDisabled();
    await userEvent.setup().click(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('carries what it is given besides its look to the card, and a tone to its icon and figure', () => {
    renderCard({ tone: 'text-destructive-subtle-foreground' });

    const card = screen.getByTestId('card');
    expect(card).toHaveAttribute('data-slot', 'stat-card');
    expect(card.querySelector('[data-slot="stat-card-value"]')).toHaveClass(
      'text-destructive-subtle-foreground',
    );
  });
});
