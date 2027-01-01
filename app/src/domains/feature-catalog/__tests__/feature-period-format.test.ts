import { afterEach, beforeAll, describe, expect, it } from 'vite-plus/test';
import { testI18n } from '@/__tests__/test-i18n';
import en from '@/lib/i18n/locales/en';
import fr from '@/lib/i18n/locales/fr';
import {
  FEATURE_PERIOD_UNIT_LABEL_KEYS,
  FEATURE_PERIOD_UNITS,
  formatFeaturePeriod,
  formatFeaturePeriodIndex,
} from '../logic';

const SHAPES_IN_ENGLISH: [string, string][] = [
  ['2027', '2027'],
  ['2027-H1', 'H1 2027'],
  ['2027-H2', 'H2 2027'],
  ['2027-Q1', 'Q1 2027'],
  ['2027-Q4', 'Q4 2027'],
  ['2027-01', 'January 2027'],
  ['2027-03', 'March 2027'],
  ['2027-12', 'December 2027'],
];

const SHAPES_IN_FRENCH: [string, string][] = [
  ['2027', '2027'],
  ['2027-H1', 'S1 2027'],
  ['2027-H2', 'S2 2027'],
  ['2027-Q1', 'T1 2027'],
  ['2027-Q4', 'T4 2027'],
  ['2027-01', 'janvier 2027'],
  ['2027-03', 'mars 2027'],
  ['2027-12', 'décembre 2027'],
];

describe('the formatting of a period', () => {
  beforeAll(() => {
    testI18n.addResourceBundle('en', 'translation', en, true, true);
    testI18n.addResourceBundle('fr', 'translation', fr, true, true);
  });

  afterEach(async () => {
    await testI18n.changeLanguage('en');
  });

  describe('formatFeaturePeriod', () => {
    it.each(SHAPES_IN_ENGLISH)('writes %s as %s in English', (value, text) => {
      expect(formatFeaturePeriod(value, testI18n.getFixedT('en'), 'en')).toBe(
        text,
      );
    });

    it.each(SHAPES_IN_FRENCH)('writes %s as %s in French', (value, text) => {
      expect(formatFeaturePeriod(value, testI18n.getFixedT('fr'), 'fr')).toBe(
        text,
      );
    });

    it('prints what is not a period as it is, so that a spelling this build does not know still shows', () => {
      const t = testI18n.getFixedT('en');

      expect(formatFeaturePeriod('2027-Q5', t, 'en')).toBe('2027-Q5');
      expect(formatFeaturePeriod('2027-03-01', t, 'en')).toBe('2027-03-01');
      expect(formatFeaturePeriod('soon', t, 'en')).toBe('soon');
      expect(formatFeaturePeriod('', t, 'en')).toBe('');
    });

    it('writes the language of the console when none is given', async () => {
      await testI18n.changeLanguage('fr');

      expect(formatFeaturePeriod('2027-03', testI18n.t)).toBe('mars 2027');
      expect(formatFeaturePeriod('2027-Q3', testI18n.t)).toBe('T3 2027');

      await testI18n.changeLanguage('en');

      expect(formatFeaturePeriod('2027-03', testI18n.t)).toBe('March 2027');
      expect(formatFeaturePeriod('2027-Q3', testI18n.t)).toBe('Q3 2027');
    });

    it('keeps the year as the API spells it', () => {
      const t = testI18n.getFixedT('en');

      expect(formatFeaturePeriod('0099', t, 'en')).toBe('0099');
      expect(formatFeaturePeriod('0099-Q2', t, 'en')).toBe('Q2 0099');
    });

    it('keeps the four digits of a year below 1000 next to the month name', () => {
      // Intl alone writes "March 27" for 0027-03, which reads as a day of the month.
      expect(formatFeaturePeriod('0027-03', testI18n.getFixedT('en'), 'en')).toBe(
        'March 0027',
      );
      expect(formatFeaturePeriod('0000-03', testI18n.getFixedT('en'), 'en')).toBe(
        'March 0000',
      );
      expect(formatFeaturePeriod('0099-12', testI18n.getFixedT('fr'), 'fr')).toBe(
        'décembre 0099',
      );
      expect(formatFeaturePeriod('1000-03', testI18n.getFixedT('en'), 'en')).toBe(
        'March 1000',
      );
    });

    it('names the month the period starts in, wherever the reader is', () => {
      // The first of March at midnight UTC is still the last of February for a reader
      // west of Greenwich, which is why the month is read in UTC.
      const zone = process.env.TZ;
      process.env.TZ = 'America/Los_Angeles';
      try {
        // Sanity: the zone took effect, so a local reading of the date would be wrong.
        expect(new Date(Date.UTC(2027, 2, 1)).getDate()).toBe(28);
        expect(
          formatFeaturePeriod('2027-03', testI18n.getFixedT('en'), 'en'),
        ).toBe('March 2027');
        expect(
          formatFeaturePeriod('2027-01', testI18n.getFixedT('en'), 'en'),
        ).toBe('January 2027');
      } finally {
        if (zone === undefined) {
          delete process.env.TZ;
        } else {
          process.env.TZ = zone;
        }
      }
    });
  });

  describe('formatFeaturePeriodIndex', () => {
    it('writes the half, the quarter and the month a year does not say, in English', () => {
      const t = testI18n.getFixedT('en');

      expect(formatFeaturePeriodIndex('half', 1, t, 'en')).toBe('H1');
      expect(formatFeaturePeriodIndex('half', 2, t, 'en')).toBe('H2');
      expect(formatFeaturePeriodIndex('quarter', 3, t, 'en')).toBe('Q3');
      expect(formatFeaturePeriodIndex('month', 1, t, 'en')).toBe('January');
      expect(formatFeaturePeriodIndex('month', 12, t, 'en')).toBe('December');
    });

    it('writes them in French, a month with the capital of a choice in a list', () => {
      const t = testI18n.getFixedT('fr');

      expect(formatFeaturePeriodIndex('half', 1, t, 'fr')).toBe('S1');
      expect(formatFeaturePeriodIndex('quarter', 4, t, 'fr')).toBe('T4');
      expect(formatFeaturePeriodIndex('month', 3, t, 'fr')).toBe('Mars');
      expect(formatFeaturePeriodIndex('month', 12, t, 'fr')).toBe('Décembre');
      expect(formatFeaturePeriodIndex('month', 2, t, 'fr')).toBe('Février');
    });

    it('refuses an index its unit has not', () => {
      const t = testI18n.getFixedT('en');

      expect(() => formatFeaturePeriodIndex('quarter', 5, t, 'en')).toThrow(
        RangeError,
      );
      expect(() => formatFeaturePeriodIndex('half', 3, t, 'en')).toThrow(
        RangeError,
      );
      expect(() => formatFeaturePeriodIndex('month', 13, t, 'en')).toThrow(
        RangeError,
      );
      expect(() => formatFeaturePeriodIndex('month', 0, t, 'en')).toThrow(
        RangeError,
      );
    });
  });

  describe('FEATURE_PERIOD_UNIT_LABEL_KEYS', () => {
    it('names every unit, in both languages', () => {
      const names = (language: 'en' | 'fr') =>
        FEATURE_PERIOD_UNITS.map((unit) =>
          testI18n.getFixedT(language)(FEATURE_PERIOD_UNIT_LABEL_KEYS[unit]),
        );

      expect(names('en')).toEqual(['Year', 'Half-year', 'Quarter', 'Month']);
      expect(names('fr')).toEqual(['Année', 'Semestre', 'Trimestre', 'Mois']);
    });

    it('keys the units the type has, no more and no fewer', () => {
      expect(Object.keys(FEATURE_PERIOD_UNIT_LABEL_KEYS).sort()).toEqual(
        [...FEATURE_PERIOD_UNITS].sort(),
      );
    });
  });
});
