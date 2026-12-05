import { describe, expect, it, vi } from 'vite-plus/test';
import { TEST_ZONES, useTimeZone } from '@/test-fixtures/time-zone';
import {
  formatDayHeading,
  formatRelativeTimeToNow,
  formatTimeOfDay,
  getDayKey,
  groupItemsByDay,
} from '../feed-time';

const LABELS = { today: 'Today', yesterday: 'Yesterday' };

/** A moment written from the local fields of the zone under test. */
const local = (
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  year = 2026,
) => new Date(year, month - 1, day, hour, minute).toISOString();

// The local day of each zone's `utcMoment`, which is not its UTC day, the
// 7th of October. The key counts months from 0, as `Date#getMonth` does.
const LOCAL_DAY_KEY_OF_UTC_MOMENT: Record<string, string> = {
  'Pacific/Kiritimati': '2026-9-8',
  'America/Los_Angeles': '2026-9-6',
};

describe.each(TEST_ZONES)('the days of a feed, in $zone', ({ zone, utcMoment }) => {
  useTimeZone(zone, utcMoment);

  describe('getDayKey', () => {
    it('names the local day of a moment, not its UTC day', () => {
      expect(getDayKey(utcMoment)).toBe(LOCAL_DAY_KEY_OF_UTC_MOMENT[zone]);
    });

    it('changes at local midnight, not before and not after', () => {
      expect(getDayKey(local(10, 7, 23, 59))).toBe('2026-9-7');
      expect(getDayKey(local(10, 8, 0, 1))).toBe('2026-9-8');
      expect(getDayKey(local(10, 7, 0, 1))).toBe(getDayKey(local(10, 7, 23, 59)));
    });

    it('tells the same day of two months apart, and two years apart', () => {
      expect(getDayKey(local(10, 7))).not.toBe(getDayKey(local(11, 7)));
      expect(getDayKey(local(10, 7))).not.toBe(getDayKey(local(10, 7, 0, 0, 2027)));
      // `2026-1-11` and `2026-11-1` must not collide.
      expect(getDayKey(local(2, 11))).not.toBe(getDayKey(local(12, 1)));
    });
  });

  describe('formatDayHeading', () => {
    const heading = (timestamp: string, now: string, locale = 'en') =>
      formatDayHeading(timestamp, locale, LABELS, new Date(now));

    it('says Today for any moment of the local day of now', () => {
      const now = local(10, 7, 23, 59);
      expect(heading(local(10, 7, 0, 1), now)).toBe('Today');
      expect(heading(local(10, 7, 23, 59), now)).toBe('Today');
    });

    it('says Yesterday two minutes after midnight for a moment two minutes before it', () => {
      const now = local(10, 8, 0, 1);
      expect(heading(local(10, 7, 23, 59), now)).toBe('Yesterday');
      expect(heading(local(10, 8, 0, 1), now)).toBe('Today');
    });

    it('says Yesterday for the whole of the day before, at both ends', () => {
      const now = local(10, 8, 12);
      expect(heading(local(10, 7, 0, 1), now)).toBe('Yesterday');
      expect(heading(local(10, 7, 23, 59), now)).toBe('Yesterday');
    });

    it('names the day from two days back, in the language asked', () => {
      const now = local(10, 7, 12);
      expect(heading(local(10, 5, 23, 59), now, 'en')).toBe('Mon, Oct 5');
      expect(heading(local(10, 5, 0, 1), now, 'fr')).toBe('lun. 5 oct.');
    });

    it('names a day ahead of now, it has no label of its own', () => {
      const now = local(10, 7, 23, 59);
      expect(heading(local(10, 8, 0, 1), now)).toBe('Thu, Oct 8');
    });

    it('does not read the UTC day: the heading follows the local day of the moment', () => {
      // `utcMoment` is on the 7th in UTC and on another day here.
      const now = new Date(utcMoment).toISOString();
      expect(heading(utcMoment, now)).toBe('Today');
      expect(heading(local(10, 7, 12), now)).not.toBe('Today');
    });

    it('reads the labels it is given', () => {
      const now = local(10, 8, 12);
      expect(
        formatDayHeading(local(10, 8, 1), 'fr', { today: "Aujourd'hui", yesterday: 'Hier' }, new Date(now)),
      ).toBe("Aujourd'hui");
      expect(
        formatDayHeading(local(10, 7, 1), 'fr', { today: "Aujourd'hui", yesterday: 'Hier' }, new Date(now)),
      ).toBe('Hier');
    });
  });

  describe('groupItemsByDay', () => {
    const item = (id: string, timestamp: string) => ({ id, timestamp });
    const group = (items: ReturnType<typeof item>[]) =>
      groupItemsByDay(
        items,
        (entry) => entry.timestamp,
        (timestamp) => `heading of ${timestamp}`,
      );

    it('has no group for no item', () => {
      expect(group([])).toEqual([]);
    });

    it('splits a feed at local midnight', () => {
      const late = item('late', local(10, 7, 23, 59));
      const early = item('early', local(10, 8, 0, 1));

      const groups = group([early, late]);

      expect(groups.map((entry) => entry.key)).toEqual(['2026-9-8', '2026-9-7']);
      expect(groups.map((entry) => entry.entries)).toEqual([[early], [late]]);
    });

    it('keeps the two ends of one local day in one group', () => {
      const first = item('first', local(10, 7, 0, 1));
      const last = item('last', local(10, 7, 23, 59));

      expect(group([last, first])).toEqual([
        {
          key: '2026-9-7',
          heading: `heading of ${last.timestamp}`,
          entries: [last, first],
        },
      ]);
    });

    it('keeps the order of the feed: groups by first appearance, entries as given', () => {
      const a = item('a', local(10, 9, 10));
      const b = item('b', local(10, 8, 22));
      const c = item('c', local(10, 9, 8));
      const d = item('d', local(10, 7, 1));

      const groups = group([a, b, c, d]);

      // `c` is on the same day as `a`: it joins `a`'s group, though `b` came between.
      expect(groups.map((entry) => entry.key)).toEqual(['2026-9-9', '2026-9-8', '2026-9-7']);
      expect(groups[0].entries).toEqual([a, c]);
      expect(groups[1].entries).toEqual([b]);
      expect(groups[2].entries).toEqual([d]);
    });

    it('does not sort a feed that is not newest first', () => {
      const old = item('old', local(10, 1, 9));
      const recent = item('recent', local(10, 9, 9));

      expect(group([old, recent]).map((entry) => entry.key)).toEqual(['2026-9-1', '2026-9-9']);
    });

    it('titles a group from its first entry, once', () => {
      const makeHeading = vi.fn((timestamp: string) => timestamp);
      const first = item('first', local(10, 7, 20));
      const second = item('second', local(10, 7, 9));
      const other = item('other', local(10, 6, 9));

      const groups = groupItemsByDay(
        [first, second, other],
        (entry) => entry.timestamp,
        makeHeading,
      );

      expect(groups.map((entry) => entry.heading)).toEqual([first.timestamp, other.timestamp]);
      expect(makeHeading).toHaveBeenCalledTimes(2);
    });

    it('feeds the headings with today, yesterday and a date around midnight', () => {
      const now = new Date(local(10, 8, 0, 1));
      const late = item('late', local(10, 7, 23, 59));
      const early = item('early', local(10, 8, 0, 1));
      const older = item('older', local(10, 5, 12));

      const groups = groupItemsByDay(
        [early, late, older],
        (entry) => entry.timestamp,
        (timestamp) => formatDayHeading(timestamp, 'en', LABELS, now),
      );

      expect(groups.map((entry) => entry.heading)).toEqual(['Today', 'Yesterday', 'Mon, Oct 5']);
    });
  });

  describe('formatTimeOfDay', () => {
    it('writes the local time of the moment, in the language asked', () => {
      const timestamp = local(10, 7, 23, 59);
      expect(formatTimeOfDay(timestamp, 'en')).toMatch(/^11:59\s?PM$/);
      expect(formatTimeOfDay(timestamp, 'fr')).toBe('23:59');
    });
  });
});

// A day that lasts 23 or 25 hours must still be one day, and a moment of the
// day before still yesterday: a heading that divides a gap of milliseconds by
// 24 hours would call it a date. The dates are the days the clocks change.
describe.each([
  {
    zone: 'America/Los_Angeles',
    springForward: [3, 8],
    fallBack: [11, 1],
    dayBeforeFallBack: 'Sat, Oct 31',
  },
  {
    zone: 'Europe/Paris',
    springForward: [3, 29],
    fallBack: [10, 25],
    dayBeforeFallBack: 'Sat, Oct 24',
  },
])('the days a clock changes, in $zone', ({
  zone,
  springForward,
  fallBack,
  dayBeforeFallBack,
}) => {
  useTimeZone(zone);

  const [springMonth, springDay] = springForward;
  const [fallMonth, fallDay] = fallBack;
  const heading = (timestamp: string, now: string) =>
    formatDayHeading(timestamp, 'en', LABELS, new Date(now));

  it('has a day of 23 hours, which still is one day and the day before the next', () => {
    const first = new Date(local(springMonth, springDay, 0, 0)).getTime();
    const next = new Date(local(springMonth, springDay + 1, 0, 0)).getTime();
    expect(next - first).toBe(23 * 3_600_000);

    expect(heading(local(springMonth, springDay, 0, 30), local(springMonth, springDay + 1, 12))).toBe(
      'Yesterday',
    );
    expect(heading(local(springMonth, springDay, 23, 30), local(springMonth, springDay + 1, 0, 30))).toBe(
      'Yesterday',
    );
    expect(heading(local(springMonth, springDay, 0, 30), local(springMonth, springDay, 23, 30))).toBe(
      'Today',
    );
    expect(getDayKey(local(springMonth, springDay, 0, 30))).toBe(
      getDayKey(local(springMonth, springDay, 23, 30)),
    );
  });

  it('has a day of 25 hours, which still is one day and the day before the next', () => {
    const first = new Date(local(fallMonth, fallDay, 0, 0)).getTime();
    const next = new Date(local(fallMonth, fallDay + 1, 0, 0)).getTime();
    expect(next - first).toBe(25 * 3_600_000);

    expect(heading(local(fallMonth, fallDay, 0, 30), local(fallMonth, fallDay + 1, 12))).toBe(
      'Yesterday',
    );
    expect(heading(local(fallMonth, fallDay, 23, 30), local(fallMonth, fallDay + 1, 0, 30))).toBe(
      'Yesterday',
    );
    expect(heading(local(fallMonth, fallDay, 0, 30), local(fallMonth, fallDay, 23, 30))).toBe(
      'Today',
    );
    expect(getDayKey(local(fallMonth, fallDay, 0, 30))).toBe(
      getDayKey(local(fallMonth, fallDay, 23, 30)),
    );
  });

  it('writes the date, not Yesterday, of the day before a 25-hour day seen from the day after it', () => {
    // A moment of the day before the 25-hour day, seen from the day after it:
    // two days back, so the date of that day.
    expect(heading(local(fallMonth, fallDay - 1, 12), local(fallMonth, fallDay + 1, 12))).toBe(
      dayBeforeFallBack,
    );
  });
});

describe.each(TEST_ZONES)('the age of a moment, in $zone', ({ zone, utcMoment }) => {
  useTimeZone(zone, utcMoment);

  const now = new Date('2026-10-07T12:00:00.000Z');
  const secondsFromNow = (seconds: number) =>
    new Date(now.getTime() + seconds * 1000).toISOString();

  // Each row: seconds from now, then the words in English and in French.
  // `numeric: 'auto'` says "yesterday" for one day and "now" for none.
  const PAST = [
    [0, 'now', 'maintenant'],
    [-1, '1 second ago', 'il y a 1 seconde'],
    [-59, '59 seconds ago', 'il y a 59 secondes'],
    [-60, '1 minute ago', 'il y a 1 minute'],
    [-3_599, '60 minutes ago', 'il y a 60 minutes'],
    [-3_600, '1 hour ago', 'il y a 1 heure'],
    [-86_399, '24 hours ago', 'il y a 24 heures'],
    [-86_400, 'yesterday', 'hier'],
    [-259_200, '3 days ago', 'il y a 3 jours'],
  ] as const;
  const FUTURE = [
    [1, 'in 1 second', 'dans 1 seconde'],
    [59, 'in 59 seconds', 'dans 59 secondes'],
    [60, 'in 1 minute', 'dans 1 minute'],
    [3_599, 'in 60 minutes', 'dans 60 minutes'],
    [3_600, 'in 1 hour', 'dans 1 heure'],
    [86_399, 'in 24 hours', 'dans 24 heures'],
    [86_400, 'tomorrow', 'demain'],
    [259_200, 'in 3 days', 'dans 3 jours'],
  ] as const;

  it.each(PAST)('reads %i s from now as "%s" in English and "%s" in French', (seconds, en, fr) => {
    const timestamp = secondsFromNow(seconds);
    expect(formatRelativeTimeToNow(timestamp, 'en', now)).toBe(en);
    expect(formatRelativeTimeToNow(timestamp, 'fr', now)).toBe(fr);
  });

  it.each(FUTURE)('reads +%i s from now as "%s" in English and "%s" in French', (seconds, en, fr) => {
    const timestamp = secondsFromNow(seconds);
    expect(formatRelativeTimeToNow(timestamp, 'en', now)).toBe(en);
    expect(formatRelativeTimeToNow(timestamp, 'fr', now)).toBe(fr);
  });

  it('changes unit exactly at a minute, an hour and a day, and not a second before', () => {
    const unit = (seconds: number) =>
      formatRelativeTimeToNow(secondsFromNow(seconds), 'en', now).replace(/^\D*\d*\s*/, '');
    expect([unit(-59), unit(-60)]).toEqual(['seconds ago', 'minute ago']);
    expect([unit(-3_599), unit(-3_600)]).toEqual(['minutes ago', 'hour ago']);
    expect([unit(-86_399), unit(-86_400)]).toEqual(['hours ago', '']);
  });

  it('measures from the clock when it is given no now', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(now);
      expect(formatRelativeTimeToNow(secondsFromNow(-3_600), 'en')).toBe('1 hour ago');
    } finally {
      vi.useRealTimers();
    }
  });
});
