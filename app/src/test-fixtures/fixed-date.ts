import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vite-plus/test';

/**
 * Freezes `Date` at `instant` for the tests of the enclosing `describe`, or of the file
 * when called at its top. Only `Date` is faked: timers, promises and the network keep
 * their clock.
 *
 * The clock holds `instant` from the moment it is faked, and is set back to it before
 * and after each test. A `beforeAll` or a `beforeEach` registered after the call, in the
 * same file or `describe`, therefore dates its records on it, even when a test before
 * it moved the clock. What a file builds before its hooks run (a constant at module
 * scope, the body of a `describe`, a constant of a module it imports) is built on the
 * real clock.
 *
 * The clock is faked once, before the first test, and given back after the last, not
 * around each test. A form throttles its state with a module-level `LiteThrottler` that
 * keeps the time of its last run: a trailing run that lands between two tests, on the
 * real clock, leaves a time on that clock, and the next test, on the frozen one, then
 * reads a negative gap and asks `setTimeout` for a delay that overflows (Node prints
 * a `TimeoutOverflowWarning`). With one clock from the first test to the last, every
 * run is taken on the frozen one. One call serves a file or a `describe`: a call nested
 * under another gives the real clock back when its own `describe` ends.
 */
export function useFixedDate(instant: Date | number | string) {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(instant) });
  });

  beforeEach(() => {
    vi.setSystemTime(new Date(instant));
  });

  afterEach(() => {
    vi.setSystemTime(new Date(instant));
  });

  afterAll(() => {
    vi.useRealTimers();
  });
}
