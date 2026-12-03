import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { Variant } from '@/api-client';
import { handleGetTargetingContext } from '@/api-client/msw.gen';
import type { Targeting } from '../../types';
import { TargetingList } from '../targeting-list';

const variants: Variant[] = [
  { name: 'on', description: 'Enabled', value: true },
  { name: 'off', description: 'Disabled', value: false },
];

const rule = (name: string, variant = 'on'): Targeting => ({
  type: 'basic',
  name,
  rule: `__kaiten.instance.slug == "${name.toLowerCase()}"`,
  variant,
});

const ALPHA = rule('Alpha');
const BRAVO = rule('Bravo', 'off');
const CHARLIE = rule('Charlie');

beforeEach(() => {
  // The rule editor of the edit dialog reads what a rule may read.
  server.use(handleGetTargetingContext({ body: { roots: [] } }));
});

function renderList(
  props: Partial<React.ComponentProps<typeof TargetingList>> = {},
) {
  const onChange = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TargetingList
        disableCelValidation
        onChange={onChange}
        targetings={[ALPHA, BRAVO, CHARLIE]}
        variants={variants}
        {...props}
      />
    </QueryClientProvider>,
  );

  return { onChange };
}

/** The card of a rule, found by its title. */
function cardOf(name: string) {
  const title = screen.getByText(name, { selector: '[data-slot="card-title"]' });
  const card = title.closest('[data-slot="card"]');
  if (!(card instanceof HTMLElement)) throw new Error(`no card for ${name}`);

  return within(card);
}

const titles = () =>
  Array.from(document.querySelectorAll('[data-slot="card-title"]')).map(
    (element) => element.textContent,
  );

describe('the rules of a flag', () => {
  it('lists them in the order they are evaluated, with their variant', () => {
    renderList();

    expect(titles()).toEqual(['Alpha', 'Bravo', 'Charlie']);
    expect(cardOf('Bravo').getByText('off')).toBeVisible();
    expect(cardOf('Alpha').getByText('#1')).toBeVisible();
    expect(cardOf('Charlie').getByText('#3')).toBeVisible();
  });

  it('cannot move the first rule up nor the last one down', () => {
    renderList();

    expect(cardOf('Alpha').getByRole('button', { name: 'Common.moveUp' })).toBeDisabled();
    expect(cardOf('Alpha').getByRole('button', { name: 'Common.moveDown' })).toBeEnabled();
    expect(cardOf('Charlie').getByRole('button', { name: 'Common.moveDown' })).toBeDisabled();
  });
});

describe('reordering a rule', () => {
  it('sends the whole list with the rule one place up', async () => {
    const { onChange } = renderList();

    await userEvent.click(
      cardOf('Charlie').getByRole('button', { name: 'Common.moveUp' }),
    );

    expect(onChange).toHaveBeenCalledWith([ALPHA, CHARLIE, BRAVO]);
  });

  it('sends the whole list with the rule one place down', async () => {
    const { onChange } = renderList();

    await userEvent.click(
      cardOf('Alpha').getByRole('button', { name: 'Common.moveDown' }),
    );

    expect(onChange).toHaveBeenCalledWith([BRAVO, ALPHA, CHARLIE]);
  });
});

describe('deleting a rule', () => {
  it('asks first, then sends the list without it', async () => {
    const { onChange } = renderList();

    await userEvent.click(
      cardOf('Bravo').getByRole('button', { name: 'Common.delete' }),
    );
    const confirmation = await screen.findByRole('alertdialog');
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.click(
      within(confirmation).getByRole('button', { name: 'Common.delete' }),
    );

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith([ALPHA, CHARLIE]);
    await waitFor(() =>
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(),
    );
  });

  it('keeps every rule when the confirmation is cancelled', async () => {
    const { onChange } = renderList();

    await userEvent.click(
      cardOf('Alpha').getByRole('button', { name: 'Common.delete' }),
    );
    await userEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Common.cancel',
      }),
    );

    await waitFor(() =>
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(),
    );
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('editing a rule', () => {
  it('opens the rule as it is, and sends the list with that rule changed and the others as they were', async () => {
    const user = userEvent.setup();
    const { onChange } = renderList();

    await user.click(cardOf('Bravo').getByRole('button', { name: 'Common.edit' }));
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByRole('heading', { name: 'Features.Targeting.Dialog.titleEdit' }),
    ).toBeVisible();
    const name = await within(dialog).findByLabelText(/^Features.Targeting.BasicForm.name/);
    expect(name).toHaveValue('Bravo');
    await user.clear(name);
    await user.type(name, 'Bravo prime');
    const save = within(dialog).getByRole('button', { name: 'Common.save' });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);

    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(onChange).toHaveBeenCalledWith([
      ALPHA,
      { ...BRAVO, name: 'Bravo prime' },
      CHARLIE,
    ]);
  });

  it('sends nothing when the dialog is cancelled', async () => {
    const user = userEvent.setup();
    const { onChange } = renderList();

    await user.click(cardOf('Alpha').getByRole('button', { name: 'Common.edit' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Common.cancel' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('a flag with no variant', () => {
  it('cannot get a rule: it says to define a variant, and adding is refused', async () => {
    const user = userEvent.setup();
    const { onChange } = renderList({ targetings: [], variants: [] });

    expect(
      screen.getByText('Features.Targeting.List.noVariantsWarning'),
    ).toBeVisible();
    const add = screen.getByRole('button', { name: 'Features.Targeting.List.addButton' });
    expect(add).toBeDisabled();
    // The empty-state shortcut is not offered either: it would open the same dialog.
    expect(
      screen.queryByRole('button', { name: 'Features.Targeting.List.addFirstButton' }),
    ).not.toBeInTheDocument();

    await user.click(add);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('a list that is read only', () => {
  it('cannot be added to', () => {
    renderList({ disabled: true });

    expect(
      screen.getByRole('button', { name: 'Features.Targeting.List.addButton' }),
    ).toBeDisabled();
  });
});

describe('a flag with variants and no rule yet', () => {
  it('offers the first rule', async () => {
    const user = userEvent.setup();
    renderList({ targetings: [] });

    await user.click(
      screen.getByRole('button', { name: 'Features.Targeting.List.addFirstButton' }),
    );

    expect(
      await screen.findByRole('heading', { name: 'Features.Targeting.Dialog.titleCreate' }),
    ).toBeVisible();
  });
});
