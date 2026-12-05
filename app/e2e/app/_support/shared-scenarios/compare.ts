import { START_AT_SOON, START_AT_SOON_SECONDS } from './format';

// How a scenario's expectation is compared with an answer: the same rules as
// the Go test (api/tests/integrations/scenarios/play_test.go).

/** Matches any value that is there and is not null. */
const PRESENT = '$present';

export type Variables = Record<string, string>;

const PLACEHOLDER = /\{([A-Za-z0-9_.-]+)\}/g;

/**
 * Replaces the {variables} of the strings of `value`. `startAt` is the clock
 * of the runner, read only when {startAtSoon} is.
 */
export function fill<T>(value: T, vars: Variables, now: () => Date): T {
  if (typeof value === 'string') {
    return value.replace(PLACEHOLDER, (_match, name: string) => {
      if (name === START_AT_SOON) {
        const at = startAtSoon(now());
        if (at === undefined) {
          throw new Error(
            `{${name}} has no value (no start makes a monthly period end within seconds today)`,
          );
        }
        return at;
      }
      if (!(name in vars)) throw new Error(`{${name}} has no value`);
      return vars[name];
    }) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => fill(item, vars, now)) as T;
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, fill(item, vars, now)]),
    ) as T;
  }
  return value;
}

const daysInMonth = (year: number, month: number) =>
  new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

/** A month later, on the same day or on the last day of that month. */
function addMonthClamped(date: Date): Date {
  const day = Math.min(
    date.getUTCDate(),
    daysInMonth(date.getUTCFullYear(), date.getUTCMonth() + 1),
  );
  return new Date(
    Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth() + 1,
      day,
      date.getUTCHours(),
      date.getUTCMinutes(),
      date.getUTCSeconds(),
    ),
  );
}

/**
 * The value of {startAtSoon}: a startAt for a MONTHLY subscription whose first
 * period ends about eight seconds after `now`: now less one calendar month
 * (same day, same time) plus eight seconds, in UTC, as an RFC 3339 timestamp
 * with whole seconds. `undefined` on a day the previous month does not have,
 * where no start works. Same rule as `startAtSoonAt` in the Go test.
 */
export function startAtSoon(now: Date): string | undefined {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  if (now.getUTCDate() > daysInMonth(year, month - 1)) return undefined;
  const start = new Date(
    Date.UTC(
      year,
      month - 1,
      now.getUTCDate(),
      now.getUTCHours(),
      now.getUTCMinutes(),
      now.getUTCSeconds() + START_AT_SOON_SECONDS,
    ),
  );
  const seconds = (addMonthClamped(start).getTime() - now.getTime()) / 1000;
  if (
    seconds < START_AT_SOON_SECONDS - 2 ||
    seconds > START_AT_SOON_SECONDS + 1
  ) {
    return undefined;
  }
  return start.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** A dotted path of a decoded JSON document: object keys and array indexes. */
export function dig(doc: unknown, path: string): [boolean, unknown] {
  let current = doc;
  for (const segment of path.split('.')) {
    if (Array.isArray(current)) {
      const index = Number(segment);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) {
        return [false, undefined];
      }
      current = current[index];
    } else if (
      current !== null &&
      typeof current === 'object' &&
      Object.hasOwn(current, segment)
    ) {
      current = (current as Record<string, unknown>)[segment];
    } else {
      return [false, undefined];
    }
  }
  return [true, current];
}

const show = (value: unknown) => JSON.stringify(value) ?? 'undefined';

/**
 * How `got` differs from `want`, or '' when it does not. An object holds the
 * keys of `want` (and may hold more); an array has the length of `want` and
 * each element matches; numbers compare as numbers, the rest exactly.
 */
export function subsetDiff(want: unknown, got: unknown, path: string): string {
  if (want === PRESENT) {
    return got === undefined || got === null
      ? `${path} is ${show(got)}, expected a value`
      : '';
  }
  if (Array.isArray(want)) {
    if (!Array.isArray(got)) {
      return `${path} is ${show(got)}, expected an array`;
    }
    if (got.length !== want.length) {
      return `${path} has ${got.length} elements, expected ${want.length}: ${show(got)}`;
    }
    for (const [i, item] of want.entries()) {
      const diff = subsetDiff(item, got[i], `${path}[${i}]`);
      if (diff) return diff;
    }
    return '';
  }
  if (want !== null && typeof want === 'object') {
    if (got === null || typeof got !== 'object' || Array.isArray(got)) {
      return `${path} is ${show(got)}, expected an object`;
    }
    for (const [key, item] of Object.entries(want)) {
      if (!Object.hasOwn(got, key)) {
        return `${path}.${key} is missing, expected ${show(item)}`;
      }
      const diff = subsetDiff(
        item,
        (got as Record<string, unknown>)[key],
        `${path}.${key}`,
      );
      if (diff) return diff;
    }
    return '';
  }
  return want === got ? '' : `${path} is ${show(got)}, expected ${show(want)}`;
}
