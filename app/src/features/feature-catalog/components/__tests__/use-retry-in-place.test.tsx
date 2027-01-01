import { act, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import { describe, expect, it, vi } from 'vite-plus/test';
import { useRetryInPlace } from '../links/shared/use-retry-in-place';

// How many asks of a "Retry" have been answered, and which reads are one of them.

type Read = { failed: boolean; reading: boolean };

const FAILED: Read = { failed: true, reading: false };
const READING: Read = { failed: false, reading: true };

function setup() {
  const view = renderHook(
    (read: Read) =>
      useRetryInPlace({
        ...read,
        focusAfterRetry: () => null,
        onRetry: vi.fn(),
      }),
    { initialProps: FAILED, wrapper: StrictMode },
  );

  return {
    answer: (next: Read) => view.rerender(next),
    hook: () => view.result.current,
    press: () => act(() => view.result.current.buttonProps.onClick()),
  };
}

describe('the asks of a "Retry" that have been answered', () => {
  it('counts each one once, under StrictMode too', () => {
    const { answer, hook, press } = setup();

    expect(hook().answered).toBe(0);

    press();
    answer(READING);
    expect(hook().answered).toBe(0);
    answer(FAILED);
    expect(hook().answered).toBe(1);

    press();
    answer(READING);
    answer(FAILED);
    expect(hook().answered).toBe(2);
  });

  it('forgets an ask that failed: a later read nobody asked for is none', () => {
    const { answer, hook, press } = setup();

    press();
    answer(READING);
    answer(FAILED);
    answer(READING);

    expect(hook().buttonProps.disabled).toBe(false);
    expect(hook().showsFailure).toBe(false);

    answer(FAILED);

    expect(hook().answered).toBe(1);
  });
});
