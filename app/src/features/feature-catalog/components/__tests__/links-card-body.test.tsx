import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Flag } from 'lucide-react';
import { StrictMode, useRef } from 'react';
import { describe, expect, it, vi } from 'vite-plus/test';
import { ApiError } from '@/lib/errors';
import { LinksCardBody } from '../links/shared/links-card-body';
import { watchInsertions } from './insertions-test-support';

// The body of a card of links whose links could not be read: why, the "Retry" that reads them
// again, where the focus is while they are read and once they are, and what a screen reader hears
// of it.

type Read = {
  error: unknown;
  isError: boolean;
  isPending: boolean;
  isPlaceholderData: boolean;
};

const refused = (status: number, detail: string) =>
  new ApiError({ data: { detail }, status });

const FAILED: Read = {
  error: refused(503, 'The links are down.'),
  isError: true,
  isPending: false,
  isPlaceholderData: false,
};
// A read with nothing to show forgets why the last one failed.
const READING: Read = {
  error: null,
  isError: false,
  isPending: true,
  isPlaceholderData: false,
};
// The same read when the other read of the links has rows to show while it is on its way.
const READING_OVER_OTHER_ROWS: Read = {
  error: null,
  isError: false,
  isPending: false,
  isPlaceholderData: true,
};
const LINKS_READ: Read = {
  error: null,
  isError: false,
  isPending: false,
  isPlaceholderData: false,
};

function Card({ onRetry, reading }: { onRetry: () => void; reading: Read }) {
  const control = useRef<HTMLButtonElement>(null);

  return (
    <>
      <button ref={control} type="button">
        Link
      </button>
      <LinksCardBody
        empty={{
          description: 'None yet.',
          descriptionWriter: 'Link one.',
          Icon: Flag,
          linkLabel: 'Link',
          testId: 'empty',
          title: 'No link',
        }}
        focusAfterRetry={() => control.current}
        isEmpty={false}
        loadingLabel="Loading the links"
        onRetry={onRetry}
        opener={null}
        problem={{ testId: 'problem', titleKey: 'Links.problem' }}
        reading={reading}
      >
        <p>The links.</p>
      </LinksCardBody>
    </>
  );
}

function setup(read: Read = FAILED, { strict = false } = {}) {
  const onRetry = vi.fn();
  const view = render(<Card onRetry={onRetry} reading={read} />, {
    wrapper: strict ? StrictMode : undefined,
  });

  return {
    answer: (next: Read) =>
      view.rerender(<Card onRetry={onRetry} reading={next} />),
    onRetry,
    user: userEvent.setup(),
  };
}

const retry = () => screen.getByRole('button', { name: 'Common.retry' });
const queryRetry = () =>
  screen.queryByRole('button', { name: 'Common.retry' });

async function pressRetry(user: ReturnType<typeof userEvent.setup>) {
  retry().focus();
  await user.keyboard('{Enter}');
}

describe('the body of a card whose links could not be read', () => {
  it('keeps why, and its button greyed out and focused, while the links asked for are read', async () => {
    const { answer, onRetry, user } = setup();

    await pressRetry(user);
    answer(READING);

    expect(screen.getByRole('alert')).toHaveTextContent('The links are down.');
    // The one status is the hidden one: no skeleton has taken the place of the refusal.
    expect(screen.getByRole('status')).not.toHaveAttribute('aria-busy');
    expect(retry()).toHaveFocus();
    expect(retry()).toHaveAttribute('aria-disabled', 'true');
    await user.keyboard('{Enter}');
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('keeps them too while the read asked for shows the rows of the other read of the links', async () => {
    const { answer, user } = setup();

    await pressRetry(user);
    answer(READING_OVER_OTHER_ROWS);

    expect(screen.getByRole('alert')).toHaveTextContent('The links are down.');
    expect(screen.queryByText('The links.')).not.toBeInTheDocument();
    expect(retry()).toHaveFocus();
    expect(retry()).toHaveAttribute('aria-disabled', 'true');
  });

  it('draws the rows of the other read when nobody asked to read again', () => {
    const { answer } = setup(LINKS_READ);

    answer(READING_OVER_OTHER_ROWS);

    expect(screen.getByText('The links.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('gives the focus its button held to the control of the card once the links are read', async () => {
    const { answer, user } = setup();

    await pressRetry(user);
    answer(READING);
    answer(LINKS_READ);

    expect(screen.getByText('The links.')).toBeInTheDocument();
    expect(queryRetry()).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Link' })).toHaveFocus();
  });

  it('leaves the focus on the button, enabled, when the read fails again, with why it did', async () => {
    const { answer, user } = setup();

    await pressRetry(user);
    answer(READING);
    answer({ ...FAILED, error: refused(503, 'Still down.') });

    expect(screen.getByRole('alert')).toHaveTextContent('Still down.');
    expect(retry()).toHaveFocus();
    expect(retry()).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('draws the skeleton, not the last failure, for a read that goes out after a retry that succeeded', async () => {
    const { answer, user } = setup();

    await pressRetry(user);
    answer(READING);
    answer(LINKS_READ);
    answer(READING);

    expect(
      screen.getByRole('status', { name: 'Loading the links' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows why the last read failed while a second retry is on its way', async () => {
    const { answer, user } = setup();

    await pressRetry(user);
    answer(READING);
    answer({ ...FAILED, error: refused(503, 'Still down.') });
    await user.keyboard('{Enter}');
    answer(READING);

    expect(screen.getByRole('alert')).toHaveTextContent('Still down.');
  });

  it('keeps the focus it held through a change of tab or of window, which leaves the button the active element', async () => {
    const { answer, user } = setup();

    await pressRetry(user);
    answer(READING);
    fireEvent.blur(retry());
    expect(retry()).toHaveFocus();
    answer(LINKS_READ);

    expect(screen.getByRole('button', { name: 'Link' })).toHaveFocus();
  });

  it('does not take the focus back from a person who left the button for nothing', async () => {
    const { answer, user } = setup();

    await pressRetry(user);
    answer(READING);
    retry().blur();
    answer(LINKS_READ);

    expect(document.body).toHaveFocus();
  });

  it('hands the focus over once', async () => {
    const { answer, user } = setup();

    await pressRetry(user);
    answer(READING);
    answer(LINKS_READ);
    screen.getByRole('button', { name: 'Link' }).blur();
    answer(LINKS_READ);

    expect(document.body).toHaveFocus();
  });

  it('gives the focus to the control of the card when the retry is refused to the session, which is offered no button', async () => {
    const { answer, user } = setup();

    await pressRetry(user);
    answer(READING);
    answer({ ...FAILED, error: refused(403, 'missing required scope') });

    expect(screen.getByRole('alert')).toHaveTextContent(
      'missing required scope',
    );
    expect(queryRetry()).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Link' })).toHaveFocus();
  });

  it('forgets a retry whose read answered before it was seen on its way', async () => {
    const { answer, user } = setup();

    await pressRetry(user);
    answer(LINKS_READ);
    answer(READING);

    expect(
      screen.getByRole('status', { name: 'Loading the links' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('takes no focus for a button that never had it', () => {
    const { answer } = setup();

    fireEvent.click(retry());
    answer(READING);
    answer(LINKS_READ);

    expect(document.body).toHaveFocus();
  });

  it('offers no button to a session that was refused', () => {
    setup({ ...FAILED, error: refused(403, 'missing required scope') });

    expect(screen.getByRole('alert')).toHaveTextContent(
      'missing required scope',
    );
    expect(queryRetry()).not.toBeInTheDocument();
  });
});

describe('what a screen reader hears of the retry of a card whose links could not be read', () => {
  it('hears that the links are read while the retry is out, from a status that was there before it', async () => {
    const { answer, user } = setup();
    const status = screen.getByRole('status');

    expect(status).toBeEmptyDOMElement();

    await pressRetry(user);
    answer(READING);

    expect(screen.getByRole('status')).toBe(status);
    expect(status).toHaveTextContent('Loading the links');
    expect(screen.getByRole('alert')).toHaveTextContent('The links are down.');
    expect(retry()).toHaveAttribute('aria-disabled', 'true');
  });

  it('hears the refusal again when the read fails again for the same reason: a new alert, the same button', async () => {
    const { answer, user } = setup();
    const alert = screen.getByRole('alert');
    const button = retry();

    await pressRetry(user);
    answer(READING);
    expect(screen.getByRole('alert')).toBe(alert);
    answer(FAILED);

    expect(screen.getByRole('alert')).not.toBe(alert);
    expect(screen.getByRole('alert')).toHaveTextContent('The links are down.');
    expect(retry()).toBe(button);
    expect(button).toHaveFocus();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('hears nothing again of a failure drawn again when nobody asked', () => {
    const { answer } = setup();
    const alert = screen.getByRole('alert');

    answer(FAILED);

    expect(screen.getByRole('alert')).toBe(alert);
  });

  it('hears a first failure once', () => {
    const { answer } = setup(READING);
    const inserted = watchInsertions('[role="alert"]');

    answer(FAILED);

    expect(inserted()).toBe(1);
  });

  it('hears a retry that fails once under StrictMode', async () => {
    const { answer, user } = setup(FAILED, { strict: true });
    const inserted = watchInsertions('[role="alert"]');

    await pressRetry(user);
    answer(READING);
    answer(FAILED);

    expect(inserted()).toBe(1);
  });
});
