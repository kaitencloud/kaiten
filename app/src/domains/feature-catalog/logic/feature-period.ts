/** How long a target period is: a whole year, a half, a quarter or a month. */
export type FeaturePeriodUnit = 'year' | 'half' | 'quarter' | 'month';

/**
 * A target period as its parts. `index` is the half (1 to 2), the quarter (1 to 4) or the
 * month (1 to 12) within the year; a year has none.
 */
export type FeaturePeriod = {
  unit: FeaturePeriodUnit;
  year: number;
  index?: number;
};

// Months in one period of each unit: the table the dates and the index range follow.
const UNIT_MONTHS = {
  year: 12,
  half: 6,
  quarter: 3,
  month: 1,
} as const satisfies Record<FeaturePeriodUnit, number>;

/** The units from the longest period to the shortest: the order a picker offers. */
export const FEATURE_PERIOD_UNITS: readonly FeaturePeriodUnit[] = [
  'year',
  'half',
  'quarter',
  'month',
];

/** How many periods of a unit a year holds, the largest index: 2 halves, 4 quarters, 12 months. A year has none. */
export const featurePeriodIndexCount = (unit: FeaturePeriodUnit): number =>
  unit === 'year' ? 0 : 12 / UNIT_MONTHS[unit];

// The contract's pattern, `^[0-9]{4}(-Q[1-4]|-H[12]|-(0[1-9]|1[0-2]))?$`, with the part
// after the year split into one group per unit.
const PERIOD_PATTERN =
  /^(?<year>\d{4})(?:-(?:Q(?<quarter>[1-4])|H(?<half>[12])|(?<month>0[1-9]|1[0-2])))?$/;

/**
 * Reads a period as the API spells it: `2027`, `2027-H1`, `2027-Q1` or `2027-03`. Null for
 * anything else, a day (`2027-03-01`) and a number out of its range (`2027-Q5`) included.
 */
export function parseFeaturePeriod(
  value: string | null | undefined,
): FeaturePeriod | null {
  const groups = value ? PERIOD_PATTERN.exec(value)?.groups : undefined;
  if (!groups) {
    return null;
  }
  const year = Number(groups.year);
  if (groups.quarter) {
    return { index: Number(groups.quarter), unit: 'quarter', year };
  }
  if (groups.half) {
    return { index: Number(groups.half), unit: 'half', year };
  }
  if (groups.month) {
    return { index: Number(groups.month), unit: 'month', year };
  }
  return { unit: 'year', year };
}

// What the contract can spell: a year of four digits, and an index that its unit has.
function assertPeriod(period: FeaturePeriod): void {
  const { index, unit, year } = period;
  if (!Number.isInteger(year) || year < 0 || year > 9999) {
    throw new RangeError(`A feature period has no year ${year}`);
  }
  if (!Object.hasOwn(UNIT_MONTHS, unit)) {
    throw new RangeError(`A feature period has no unit ${unit}`);
  }
  if (
    unit !== 'year' &&
    (index === undefined ||
      !Number.isInteger(index) ||
      index < 1 ||
      index > featurePeriodIndexCount(unit))
  ) {
    throw new RangeError(`A feature period of a ${unit} has no index ${index}`);
  }
}

/**
 * The period as the API spells it, the one spelling it has: a year is four digits and a
 * month two. A year has no index, and one that is given is not read. Throws a RangeError
 * for a period no spelling stands for (a fifth quarter, a year above 9999), so that a
 * bad value never reaches the API as a good one.
 */
export function buildFeaturePeriod(period: FeaturePeriod): string {
  assertPeriod(period);
  const year = String(period.year).padStart(4, '0');
  switch (period.unit) {
    case 'year':
      return year;
    case 'half':
      return `${year}-H${period.index}`;
    case 'quarter':
      return `${year}-Q${period.index}`;
    case 'month':
      return `${year}-${String(period.index).padStart(2, '0')}`;
  }
}

// The first instant of a month of a year, in UTC. `Date.UTC` reads a year under 100 as
// 19xx, so the year is set on its own; a month index of 12 or more rolls into the
// next year.
function utcFirstOfMonth(year: number, monthIndex: number): Date {
  const date = new Date(0);
  date.setUTCFullYear(year, monthIndex, 1);
  return date;
}

function firstMonthIndex({ index, unit }: FeaturePeriod): number {
  return unit === 'year' ? 0 : ((index ?? 1) - 1) * UNIT_MONTHS[unit];
}

/** The first instant of the period, at midnight UTC. */
export function featurePeriodStart(period: FeaturePeriod): Date {
  assertPeriod(period);
  return utcFirstOfMonth(period.year, firstMonthIndex(period));
}

/** The first instant after the period, at midnight UTC: the end is exclusive. */
export function featurePeriodEnd(period: FeaturePeriod): Date {
  assertPeriod(period);
  return utcFirstOfMonth(
    period.year,
    firstMonthIndex(period) + UNIT_MONTHS[period.unit],
  );
}

/**
 * Orders two periods as the API spells them: the one that ends first comes first, and of
 * two that end together the one that starts first (`2027` before `2027-Q4`). The answer is
 * -1, 0 or 1, and null when either is not a period, so that the caller says where such a
 * value sorts.
 */
export function compareFeaturePeriods(a: string, b: string): number | null {
  const first = parseFeaturePeriod(a);
  const second = parseFeaturePeriod(b);
  if (!first || !second) {
    return null;
  }
  return Math.sign(
    featurePeriodEnd(first).getTime() - featurePeriodEnd(second).getTime() ||
      featurePeriodStart(first).getTime() -
        featurePeriodStart(second).getTime(),
  );
}
