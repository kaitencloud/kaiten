import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, useRef } from 'react';
import { describe, expect, it, vi } from 'vite-plus/test';
import type { LinkOffer } from '../../utils/feature-links';
import { LinkOfferNotice } from '../links/shared/link-offer-notice';
import { watchInsertions } from './insertions-test-support';

// What stands in the toolbar of a card of links when the button that links is not offered, where
// the focus goes when "Retry" is pressed and then goes away with the sentence it stood by, and
// what a screen reader hears of a retry that fails.

type Read = { offer: LinkOffer; reading: boolean };

const FAILED: Read = { offer: 'failed', reading: false };
const READING: Read = { offer: 'none', reading: true };
const OFFERED: Read = { offer: 'available', reading: false };
const NOTHING_LEFT: Read = { offer: 'none', reading: false };

// The card around the notice: what takes the focus is its button, drawn when the offer says so,
// and otherwise the control that is always there.
function Card({ offer, onRetry, reading }: Read & { onRetry: () => void }) {
  const link = useRef<HTMLButtonElement>(null);
  const always = useRef<HTMLButtonElement>(null);

  return (
    <>
      {offer === 'available' ? (
        <button ref={link} type="button">
          Link
        </button>
      ) : null}
      <LinkOfferNotice
        failedText="The releases could not be read."
        focusAfterRetry={() => link.current ?? always.current}
        needsScopeText="Linking needs a scope."
        offer={offer}
        onRetry={onRetry}
        reading={reading}
      />
      <button ref={always} type="button">
        Show ended links
      </button>
      <button type="button">Elsewhere</button>
    </>
  );
}

function setup(read: Read = FAILED, { strict = false } = {}) {
  const onRetry = vi.fn();
  const view = render(<Card {...read} onRetry={onRetry} />, {
    wrapper: strict ? StrictMode : undefined,
  });

  return {
    answer: (next: Read) =>
      view.rerender(<Card {...next} onRetry={onRetry} />),
    onRetry,
    user: userEvent.setup(),
  };
}

const retry = () => screen.getByRole('button', { name: 'Common.retry' });
const queryRetry = () =>
  screen.queryByRole('button', { name: 'Common.retry' });
const named = (name: string) => screen.getByRole('button', { name });

async function pressRetry(user: ReturnType<typeof userEvent.setup>) {
  retry().focus();
  await user.keyboard('{Enter}');
}

describe('the notice of a card that cannot offer to link', () => {
  it('says the session may not read what it would link, with no button', () => {
    setup({ offer: 'needsScope', reading: false });

    expect(screen.getByRole('status')).toHaveTextContent(
      'Linking needs a scope.',
    );
    expect(queryRetry()).not.toBeInTheDocument();
  });

  it('draws nothing while a read nobody asked for again is on its way', () => {
    setup(READING);

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(queryRetry()).not.toBeInTheDocument();
  });

  it('keeps the sentence and its button, greyed out and focused, while the read asked for is on its way', async () => {
    const { answer, onRetry, user } = setup();

    await pressRetry(user);
    answer(READING);

    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(retry()).toHaveFocus();
    expect(retry()).toHaveAttribute('aria-disabled', 'true');
    await user.keyboard('{Enter}');
    expect(onRetry).toHaveBeenCalledTimes(1);

    answer(FAILED);

    expect(retry()).toHaveFocus();
    expect(retry()).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('gives the focus its button held to the button that links, once that one is offered', async () => {
    const { answer, user } = setup();

    await pressRetry(user);
    answer(READING);
    answer(OFFERED);

    expect(queryRetry()).not.toBeInTheDocument();
    expect(named('Link')).toHaveFocus();
  });

  it('gives it to the control the card names when there is nothing to link', async () => {
    const { answer, user } = setup();

    await pressRetry(user);
    answer(READING);
    answer(NOTHING_LEFT);

    expect(named('Show ended links')).toHaveFocus();
  });

  it('leaves the focus where a person moved it while the read was on its way', async () => {
    const { answer, user } = setup();

    await pressRetry(user);
    answer(READING);
    named('Elsewhere').focus();
    answer(OFFERED);

    expect(named('Elsewhere')).toHaveFocus();
  });

  it('says nothing of a read that goes out later, once the retry asked for has succeeded', async () => {
    const { answer, user } = setup();

    await pressRetry(user);
    answer(READING);
    answer(OFFERED);
    answer(READING);

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(queryRetry()).not.toBeInTheDocument();
  });

  it('leaves the sentence and an enabled button after a retry that failed, which a second retry greys again', async () => {
    const { answer, onRetry, user } = setup();

    await pressRetry(user);
    answer(READING);
    answer(FAILED);

    expect(screen.getByRole('status')).toHaveTextContent(
      'The releases could not be read.',
    );
    expect(retry()).not.toHaveAttribute('aria-disabled', 'true');

    await user.keyboard('{Enter}');
    answer(READING);

    expect(onRetry).toHaveBeenCalledTimes(2);
    expect(retry()).toHaveAttribute('aria-disabled', 'true');
    expect(retry()).toHaveFocus();
  });

  it('takes no focus for a button that never had it', () => {
    const { answer } = setup();

    fireEvent.click(retry());
    answer(READING);
    answer(OFFERED);

    expect(document.body).toHaveFocus();
  });
});

describe('what a screen reader hears of the retry of the notice', () => {
  const sentence = () => screen.getByRole('status');

  it('hears the sentence again when the read fails again: a new sentence, the same button', async () => {
    const { answer, user } = setup();
    const said = sentence();
    const button = retry();

    await pressRetry(user);
    answer(READING);
    expect(sentence()).toBe(said);
    answer(FAILED);

    expect(sentence()).not.toBe(said);
    expect(sentence()).toHaveTextContent('The releases could not be read.');
    expect(retry()).toBe(button);
    expect(button).toHaveFocus();
  });

  it('hears nothing again of a failure drawn again when nobody asked', () => {
    const { answer } = setup();
    const said = sentence();

    answer(FAILED);

    expect(sentence()).toBe(said);
  });

  it('hears a retry that fails once under StrictMode', async () => {
    const { answer, user } = setup(FAILED, { strict: true });
    const inserted = watchInsertions('[role="status"]');

    await pressRetry(user);
    answer(READING);
    answer(FAILED);

    expect(inserted()).toBe(1);
  });
});
