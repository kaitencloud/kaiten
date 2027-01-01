import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { InlineSelect } from '../inline-select';
import { InlineText } from '../inline-text';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

beforeEach(() => {
  vi.mocked(toast.error).mockClear();
  vi.mocked(toast.success).mockClear();
});

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

const FRUITS = [
  { id: 'apple', name: 'Apple' },
  { id: 'pear', name: 'Pear' },
];

function renderFruit(id: string | null | undefined) {
  return FRUITS.find((fruit) => fruit.id === id)?.name;
}

const renderFruitSelect = (
  onSave: (next: string, previous: string | null | undefined) => Promise<void>,
) =>
  render(
    <InlineSelect
      label="Change fruit"
      fieldLabel="Fruit"
      value="apple"
      options={FRUITS}
      getOptionValue={(fruit) => fruit.id}
      getOptionLabel={(fruit) => fruit.name}
      renderValue={renderFruit}
      onSave={onSave}
    />,
  );

// The trigger is named by the value it shows and described by what it does.
const fruitTrigger = (name: string) =>
  screen.getByRole('button', { name, description: 'Change fruit' });

const fruitOption = async (name: string) =>
  within(await screen.findByRole('group', { name: 'Fruit' })).getByRole(
    'button',
    { name },
  );

describe('InlineSelect', () => {
  it('saves the picked option and shows it while it saves', async () => {
    const user = userEvent.setup();
    const save = deferred();
    const onSave = vi.fn(() => save.promise);
    renderFruitSelect(onSave);

    await user.click(fruitTrigger('Apple'));
    await user.click(await fruitOption('Pear'));

    expect(onSave).toHaveBeenCalledWith('pear', 'apple');
    const trigger = fruitTrigger('Pear');
    expect(trigger).toHaveAttribute('aria-busy', 'true');

    save.resolve();
    await waitFor(() => expect(trigger).not.toHaveAttribute('aria-busy'));
    expect(toast.success).toHaveBeenCalledWith(
      'Functionals.InlineEdit.saved',
      expect.objectContaining({ action: expect.anything() }),
    );
  });

  it('puts the previous value back from the toast', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => Promise.resolve());
    renderFruitSelect(onSave);

    await user.click(fruitTrigger('Apple'));
    await user.click(await fruitOption('Pear'));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());

    const [, options] = vi.mocked(toast.success).mock.calls[0];
    const action = (options as unknown as { action: { onClick: () => void } })
      .action;
    action.onClick();

    expect(onSave).toHaveBeenLastCalledWith('apple', 'pear');
  });

  // The page reads the instance again after a save, so the Undo runs against
  // the `onSave` of the new render, whose baseline is the saved value.
  it('undoes through the onSave of the render that shows the saved value', async () => {
    const user = userEvent.setup();
    const firstSave = vi.fn(() => Promise.resolve());
    const { rerender } = renderFruitSelect(firstSave);

    await user.click(fruitTrigger('Apple'));
    await user.click(await fruitOption('Pear'));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());

    const laterSave = vi.fn(() => Promise.resolve());
    rerender(
      <InlineSelect
        label="Change fruit"
        fieldLabel="Fruit"
        value="pear"
        options={FRUITS}
        getOptionValue={(fruit) => fruit.id}
        getOptionLabel={(fruit) => fruit.name}
        renderValue={renderFruit}
        onSave={laterSave}
      />,
    );
    const [, options] = vi.mocked(toast.success).mock.calls[0];
    (options as unknown as { action: { onClick: () => void } }).action.onClick();

    await waitFor(() => expect(laterSave).toHaveBeenCalledWith('apple', 'pear'));
    expect(firstSave).toHaveBeenCalledTimes(1);
  });

  it('sends nothing when the current option is picked again', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => Promise.resolve());
    renderFruitSelect(onSave);

    await user.click(fruitTrigger('Apple'));
    await user.click(await fruitOption('Apple'));

    expect(onSave).not.toHaveBeenCalled();
  });

  it('shows the reason and puts the previous value back when the save fails', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => Promise.reject(new Error('Boom')));
    renderFruitSelect(onSave);

    await user.click(fruitTrigger('Apple'));
    await user.click(await fruitOption('Pear'));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Boom'));
    expect(fruitTrigger('Apple')).toBeInTheDocument();
  });

  it('marks the hover of a badge value with a tint, never by opacity', () => {
    render(
      <InlineSelect
        variant="bare"
        label="Change fruit"
        fieldLabel="Fruit"
        value="apple"
        options={FRUITS}
        getOptionValue={(fruit) => fruit.id}
        getOptionLabel={(fruit) => fruit.name}
        renderValue={renderFruit}
        onSave={() => Promise.resolve()}
      />,
    );

    const trigger = fruitTrigger('Apple');
    expect(trigger).toHaveClass(
      'hover:bg-muted',
      'hover:ring-4',
      'hover:ring-muted',
    );
    expect(trigger.className).not.toContain('hover:opacity-');
  });

  it('draws the value as plain text for a session that may not edit it', () => {
    render(
      <InlineSelect
        disabled
        label="Change fruit"
        fieldLabel="Fruit"
        value="apple"
        options={FRUITS}
        getOptionValue={(fruit) => fruit.id}
        getOptionLabel={(fruit) => fruit.name}
        renderValue={renderFruit}
        onSave={() => Promise.resolve()}
      />,
    );

    expect(screen.getByText('Apple')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

const renderNameText = (onSave: (next: string) => Promise<void>) =>
  render(
    <div>
      <span>Outside</span>
      <InlineText
        label="Edit name"
        fieldLabel="Name"
        value="Acme"
        renderValue={(name) => name}
        validate={(name) => (name.length < 3 ? 'Too short' : null)}
        onSave={onSave}
      />
    </div>,
  );

const nameTrigger = () =>
  screen.getByRole('button', { name: 'Acme', description: 'Edit name' });

describe('InlineText', () => {
  it('saves the trimmed value on Enter', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => Promise.resolve());
    renderNameText(onSave);

    await user.click(nameTrigger());
    const input = await screen.findByRole('textbox', { name: 'Name' });
    await user.clear(input);
    await user.type(input, '  Acme EU  {Enter}');

    expect(onSave).toHaveBeenCalledWith('Acme EU', 'Acme');
  });

  it('keeps an invalid value from being saved and says why', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => Promise.resolve());
    renderNameText(onSave);

    await user.click(nameTrigger());
    const input = await screen.findByRole('textbox', { name: 'Name' });
    await user.clear(input);
    await user.type(input, 'Ac{Enter}');

    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText('Too short')).toBeInTheDocument();
  });

  it('drops the draft on Escape', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => Promise.resolve());
    renderNameText(onSave);

    await user.click(nameTrigger());
    await user.type(
      await screen.findByRole('textbox', { name: 'Name' }),
      ' Corp',
    );
    await user.keyboard('{Escape}');

    await waitFor(() =>
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument(),
    );
    expect(onSave).not.toHaveBeenCalled();
  });

  it('keeps a valid change on a click outside, as a title does on blur', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => Promise.resolve());
    renderNameText(onSave);

    await user.click(nameTrigger());
    await user.type(
      await screen.findByRole('textbox', { name: 'Name' }),
      ' Corp',
    );
    await user.click(screen.getByText('Outside'));

    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith('Acme Corp', 'Acme'),
    );
  });
});
