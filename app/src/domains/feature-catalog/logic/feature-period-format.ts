import type { TFunction } from 'i18next';
import { getAppLocale } from '@/lib/app-locale';
import {
  buildFeaturePeriod,
  featurePeriodStart,
  type FeaturePeriodUnit,
  parseFeaturePeriod,
} from './feature-period';

// Written out in full, since no check reads a key built from a value at run time.
export const FEATURE_PERIOD_UNIT_LABEL_KEYS = {
  year: 'Features.FeatureCatalog.periodUnit.year',
  half: 'Features.FeatureCatalog.periodUnit.half',
  quarter: 'Features.FeatureCatalog.periodUnit.quarter',
  month: 'Features.FeatureCatalog.periodUnit.month',
} as const satisfies Record<FeaturePeriodUnit, string>;

// A month is written by Intl, in UTC like the period itself, so that "March 2027" is
// March for a reader west of Greenwich too. A format is built once per language.
const monthFormats = new Map<string, Intl.DateTimeFormat>();

function monthFormat(locale: string, withYear: boolean): Intl.DateTimeFormat {
  const key = `${locale}|${withYear}`;
  const known = monthFormats.get(key);
  if (known) {
    return known;
  }
  const format = new Intl.DateTimeFormat(locale, {
    month: 'long',
    timeZone: 'UTC',
    ...(withYear ? { year: 'numeric' } : {}),
  });
  monthFormats.set(key, format);
  return format;
}

/**
 * A period as the reader's language writes it: `2027`, `H1 2027` or `S1 2027`, `Q1 2027`
 * or `T1 2027`, `March 2027` or `mars 2027`. A value that is not a period is printed as it
 * is, so a spelling this build does not know still shows. The language is the app's unless
 * one is given. Code that is not a component passes the `t` it has, and the tests pass a
 * language; a component takes `useFeaturePeriodFormatter`, which binds both to the console
 * (`FeatureTargetLabel` does).
 */
export function formatFeaturePeriod(
  value: string,
  t: TFunction,
  locale: string = getAppLocale(),
): string {
  const period = parseFeaturePeriod(value);
  if (!period) {
    return value;
  }
  const year = buildFeaturePeriod({ unit: 'year', year: period.year });
  switch (period.unit) {
    case 'year':
      return year;
    case 'half':
      return t('Features.FeatureCatalog.period.half', {
        index: period.index,
        year,
      });
    case 'quarter':
      return t('Features.FeatureCatalog.period.quarter', {
        index: period.index,
        year,
      });
    case 'month': {
      const start = featurePeriodStart(period);
      // Intl writes a year below 1000 as the bare number ("March 27", which reads as a
      // day), so the year keeps its four digits next to the month name.
      return period.year < 1000
        ? `${monthFormat(locale, false).format(start)} ${year}`
        : monthFormat(locale, true).format(start);
    }
  }
}

/**
 * The part of a period that the year does not say, as the reader's language writes it:
 * `H1` or `S1`, `Q3` or `T3`, `March` or `Mars`. It labels the choice a form offers after the
 * unit and the year. Throws a RangeError for an index the unit has not (a fifth quarter).
 */
export function formatFeaturePeriodIndex(
  unit: Exclude<FeaturePeriodUnit, 'year'>,
  index: number,
  t: TFunction,
  locale: string = getAppLocale(),
): string {
  // Read first, for it refuses an index the unit has not. The year does not matter.
  const start = featurePeriodStart({ index, unit, year: 2000 });
  switch (unit) {
    case 'half':
      return t('Features.FeatureCatalog.periodIndex.half', { index });
    case 'quarter':
      return t('Features.FeatureCatalog.periodIndex.quarter', { index });
    case 'month': {
      // A month in a list of choices takes a capital, which a French one has not inside a date.
      const name = monthFormat(locale, false).format(start);
      return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
    }
  }
}
