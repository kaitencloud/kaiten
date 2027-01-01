import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { useFixedDate } from '../fixed-date';

// Far from any date the machine can be on, so that the real clock cannot pass for it.
const INSTANT = '2001-02-03T04:05:06.007Z';
const MOVED = '2002-03-04T05:06:07.008Z';

// Read while the file is loaded, on the real clock.
const loadedAt = Date.now();

describe('useFixedDate', () => {
  useFixedDate(INSTANT);

  let readByBeforeAll: { constructed: string; now: number };

  beforeAll(() => {
    readByBeforeAll = {
      constructed: new Date().toISOString(),
      now: Date.now(),
    };
  });

  it('dates on the instant what a later beforeAll builds', () => {
    expect(readByBeforeAll).toEqual({
      constructed: INSTANT,
      now: Date.parse(INSTANT),
    });
  });

  it('leaves the timers real', async () => {
    await expect(
      new Promise((resolve) => setTimeout(() => resolve('fired'), 1)),
    ).resolves.toBe('fired');
  });

  it('lets a test move the clock', () => {
    vi.setSystemTime(new Date(MOVED));

    expect(new Date().toISOString()).toBe(MOVED);
  });

  // Runs right after the test that moved the clock, and moves it again in a hook.
  describe('in a describe that follows a test that moved the clock', () => {
    let readByLaterBeforeAll: string;

    beforeAll(() => {
      readByLaterBeforeAll = new Date().toISOString();
      vi.setSystemTime(new Date(MOVED));
    });

    it('starts a test on the instant, whatever a hook did to the clock', () => {
      expect(new Date().toISOString()).toBe(INSTANT);
    });

    it('dates on the instant what the beforeAll of that describe builds', () => {
      expect(readByLaterBeforeAll).toBe(INSTANT);
    });
  });
});

describe('after a describe that calls useFixedDate', () => {
  it('has the real clock back', () => {
    expect(Date.now()).toBeGreaterThanOrEqual(loadedAt);
  });
});
