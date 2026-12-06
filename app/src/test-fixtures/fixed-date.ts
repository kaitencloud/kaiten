import { afterAll, beforeAll, beforeEach, vi } from 'vite-plus/test';

/**
 * Freezes `Date` at `instant` for the tests of the enclosing `describe`, or of the file
 * when called at its top. Only `Date` is faked: timers, promises and the network keep
 * their clock.
 *
 * The clock is faked once, before the first test, and given back after the last, not
 * around each test. A form throttles its state with a module-level `LiteThrottler` that
 * keeps the time of its last run: a trailing run that lands between two tests, on the
 * real clock, leaves a time on that clock, and the next test, on the frozen one, then
 * reads a negative gap and asks `setTimeout` for a delay that overflows (Node prints
 * a `TimeoutOverflowWarning`). With one clock from the first test to the last, every
 * run is taken on the frozen one. The clock is set back to `instant` before each test.
 */
export function useFixedDate(instant: Date | number | string) {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
  });

  beforeEach(() => {
    vi.setSystemTime(new Date(instant));
  });

  afterAll(() => {
    vi.useRealTimers();
  });
}
