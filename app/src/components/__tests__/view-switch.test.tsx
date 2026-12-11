import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { List, Table2 } from 'lucide-react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vite-plus/test';
import { ViewSwitch } from '../view-switch';

const VIEWS = [
  { icon: Table2, id: 'table', label: 'Table' },
  { icon: List, id: 'list', label: 'List' },
] as const;

type Id = (typeof VIEWS)[number]['id'];

function Controlled({ onChange }: { onChange?: (view: Id) => void }) {
  const [value, setValue] = useState<Id>('table');

  return (
    <ViewSwitch
      label="Flags view"
      onChange={(view) => {
        onChange?.(view);
        setValue(view);
      }}
      value={value}
      views={VIEWS}
    />
  );
}

describe('ViewSwitch', () => {
  it('is a group named after what it switches, with one button per view, named by its label', () => {
    render(<Controlled />);

    const group = screen.getByRole('group', { name: 'Flags view' });
    expect(group).toBeVisible();
    expect(screen.getByRole('button', { name: 'Table' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'List' })).toBeVisible();
    // The icon is decoration: the word is the name.
    expect(group.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(2);
  });

  it('says which view is current with aria-pressed, and only that one', () => {
    render(<Controlled />);

    expect(screen.getByRole('button', { name: 'Table' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('calls back with the view pressed, and the page moves the pressed state', async () => {
    const onChange = vi.fn();
    render(<Controlled onChange={onChange} />);

    await userEvent.setup().click(screen.getByRole('button', { name: 'List' }));

    expect(onChange).toHaveBeenCalledExactlyOnceWith('list');
    expect(screen.getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Table' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('is operated from the keyboard: tab to a button, Enter or Space presses it', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Controlled onChange={onChange} />);

    await user.tab();
    expect(screen.getByRole('button', { name: 'Table' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'List' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenLastCalledWith('list');
    await user.keyboard(' ');
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('draws what it is told to follow: the current view is the one the page gives, whatever was pressed', () => {
    const { rerender } = render(
      <ViewSwitch label="Flags view" onChange={() => {}} value="list" views={VIEWS} />,
    );
    expect(screen.getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'true');

    rerender(<ViewSwitch label="Flags view" onChange={() => {}} value="table" views={VIEWS} />);
    expect(screen.getByRole('button', { name: 'Table' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('takes the focus back when the page draws the switch again in the view it chose', async () => {
    const user = userEvent.setup();
    // A page whose views have a toolbar each: the switch is a different element in each.
    function PerView() {
      const [value, setValue] = useState<Id>('table');
      const switcher = (
        <ViewSwitch label="Flags view" onChange={setValue} value={value} views={VIEWS} />
      );

      return value === 'table' ? (
        <section aria-label="table toolbar">{switcher}</section>
      ) : (
        <div aria-label="list toolbar" role="region">
          {switcher}
        </div>
      );
    }
    render(<PerView />);
    await user.click(screen.getByRole('button', { name: 'List' }));

    expect(screen.getByRole('region', { name: 'list toolbar' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'List' })).toHaveFocus();
  });

  it('does not take the focus of a person who did not press it', () => {
    render(
      <ViewSwitch label="Flags view" onChange={() => {}} value="table" views={VIEWS} />,
    );

    expect(screen.getByRole('button', { name: 'Table' })).not.toHaveFocus();
  });
});
