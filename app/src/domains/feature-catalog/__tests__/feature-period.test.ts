import { describe, expect, it } from 'vite-plus/test';
import { zFeatureTarget } from '@/api-client/zod.gen';
import {
  buildFeaturePeriod,
  compareFeaturePeriods,
  FEATURE_PERIOD_UNITS,
  type FeaturePeriod,
  featurePeriodEnd,
  featurePeriodIndexCount,
  featurePeriodStart,
  parseFeaturePeriod,
} from '../logic';

// Every shape of period, as the API spells it and as the parts say it.
const SHAPES: [string, FeaturePeriod][] = [
  ['2027', { unit: 'year', year: 2027 }],
  ['2027-H1', { index: 1, unit: 'half', year: 2027 }],
  ['2027-H2', { index: 2, unit: 'half', year: 2027 }],
  ['2027-Q1', { index: 1, unit: 'quarter', year: 2027 }],
  ['2027-Q2', { index: 2, unit: 'quarter', year: 2027 }],
  ['2027-Q3', { index: 3, unit: 'quarter', year: 2027 }],
  ['2027-Q4', { index: 4, unit: 'quarter', year: 2027 }],
  ['2027-01', { index: 1, unit: 'month', year: 2027 }],
  ['2027-03', { index: 3, unit: 'month', year: 2027 }],
  ['2027-09', { index: 9, unit: 'month', year: 2027 }],
  ['2027-12', { index: 12, unit: 'month', year: 2027 }],
];

const NOT_PERIODS = [
  '2027-Q5',
  '2027-Q0',
  '2027-H3',
  '2027-H0',
  '2027-13',
  '2027-00',
  '2027-03-01',
  '2027-Q1-01',
  '27',
  '202',
  '20271',
  '',
  '2027-',
  '2027-1',
  '2027-q1',
  '2027-h1',
  '2027-Q',
  'Q1-2027',
  'Q1 2027',
  '2027 ',
  ' 2027',
  '2027\n',
  '２０２７',
  'soon',
];

const iso = (date: Date) => date.toISOString();

describe('parseFeaturePeriod', () => {
  it.each(SHAPES)('reads %s', (value, period) => {
    expect(parseFeaturePeriod(value)).toEqual(period);
  });

  it.each(NOT_PERIODS)('does not read %j', (value) => {
    expect(parseFeaturePeriod(value)).toBeNull();
  });

  it('reads no period from no value', () => {
    expect(parseFeaturePeriod(null)).toBeNull();
    expect(parseFeaturePeriod(undefined)).toBeNull();
  });

  it('keeps the year as a number, four digits or not', () => {
    expect(parseFeaturePeriod('0099-Q2')).toEqual({
      index: 2,
      unit: 'quarter',
      year: 99,
    });
    expect(parseFeaturePeriod('9999')).toEqual({ unit: 'year', year: 9999 });
  });

  it('reads what the pattern of the contract reads, and nothing else', () => {
    const candidates = [
      ...SHAPES.map(([value]) => value),
      ...NOT_PERIODS,
      ...['Q1', 'Q4', 'Q5', 'H1', 'H2', 'H3', '00', '01', '12', '13'].flatMap(
        (suffix) => [`2027-${suffix}`, `2027${suffix}`, `2027-${suffix}-`],
      ),
    ];

    for (const candidate of candidates) {
      expect(
        parseFeaturePeriod(candidate) !== null,
        `${JSON.stringify(candidate)} against the contract`,
      ).toBe(zFeatureTarget.shape.period.safeParse(candidate).success);
    }
  });
});

describe('buildFeaturePeriod', () => {
  it.each(SHAPES)('spells the parts of %s as it is', (value, period) => {
    expect(buildFeaturePeriod(period)).toBe(value);
  });

  it.each(SHAPES)('gives back what was read of %s', (value) => {
    expect(buildFeaturePeriod(parseFeaturePeriod(value) as FeaturePeriod)).toBe(
      value,
    );
  });

  it('gives a period one spelling: four digits for a year, two for a month', () => {
    expect(buildFeaturePeriod({ unit: 'year', year: 7 })).toBe('0007');
    expect(buildFeaturePeriod({ index: 3, unit: 'month', year: 2027 })).toBe(
      '2027-03',
    );
  });

  it('does not read the index of a year', () => {
    expect(buildFeaturePeriod({ index: 3, unit: 'year', year: 2027 })).toBe(
      '2027',
    );
  });

  it.each<[string, FeaturePeriod]>([
    ['a fifth quarter', { index: 5, unit: 'quarter', year: 2027 }],
    ['a zeroth quarter', { index: 0, unit: 'quarter', year: 2027 }],
    ['a third half', { index: 3, unit: 'half', year: 2027 }],
    ['a thirteenth month', { index: 13, unit: 'month', year: 2027 }],
    ['a half without an index', { unit: 'half', year: 2027 }],
    ['a month with half an index', { index: 2.5, unit: 'month', year: 2027 }],
    ['a year of five digits', { unit: 'year', year: 10000 }],
    ['a year before 0', { unit: 'year', year: -1 }],
    ['a year with decimals', { unit: 'year', year: 2027.5 }],
    ['a year that is not a number', { unit: 'year', year: Number.NaN }],
    [
      'a unit nobody has',
      { index: 1, unit: 'week' as FeaturePeriod['unit'], year: 2027 },
    ],
  ])('refuses %s, so that no wrong value reaches the API', (_, period) => {
    expect(() => buildFeaturePeriod(period)).toThrow(RangeError);
  });
});

describe('featurePeriodStart and featurePeriodEnd', () => {
  // Each period, from its first instant to the first instant after it.
  it.each<[string, string, string]>([
    ['2027', '2027-01-01T00:00:00.000Z', '2028-01-01T00:00:00.000Z'],
    ['2027-H1', '2027-01-01T00:00:00.000Z', '2027-07-01T00:00:00.000Z'],
    ['2027-H2', '2027-07-01T00:00:00.000Z', '2028-01-01T00:00:00.000Z'],
    ['2027-Q1', '2027-01-01T00:00:00.000Z', '2027-04-01T00:00:00.000Z'],
    ['2027-Q2', '2027-04-01T00:00:00.000Z', '2027-07-01T00:00:00.000Z'],
    ['2027-Q3', '2027-07-01T00:00:00.000Z', '2027-10-01T00:00:00.000Z'],
    ['2027-Q4', '2027-10-01T00:00:00.000Z', '2028-01-01T00:00:00.000Z'],
    ['2027-01', '2027-01-01T00:00:00.000Z', '2027-02-01T00:00:00.000Z'],
    ['2027-02', '2027-02-01T00:00:00.000Z', '2027-03-01T00:00:00.000Z'],
    ['2028-02', '2028-02-01T00:00:00.000Z', '2028-03-01T00:00:00.000Z'],
    ['2027-03', '2027-03-01T00:00:00.000Z', '2027-04-01T00:00:00.000Z'],
    ['2027-11', '2027-11-01T00:00:00.000Z', '2027-12-01T00:00:00.000Z'],
    ['2027-12', '2027-12-01T00:00:00.000Z', '2028-01-01T00:00:00.000Z'],
  ])('puts %s from %s to %s', (value, start, end) => {
    const period = parseFeaturePeriod(value) as FeaturePeriod;

    expect(iso(featurePeriodStart(period))).toBe(start);
    expect(iso(featurePeriodEnd(period))).toBe(end);
  });

  it('ends the last period of a year on the first instant of the next, for every unit', () => {
    const ends = ['2027', '2027-H2', '2027-Q4', '2027-12'].map((value) =>
      iso(featurePeriodEnd(parseFeaturePeriod(value) as FeaturePeriod)),
    );

    expect(new Set(ends)).toEqual(new Set(['2028-01-01T00:00:00.000Z']));
  });

  it('is exclusive: the end of a period is the start of the one that follows', () => {
    const q1 = parseFeaturePeriod('2027-Q1') as FeaturePeriod;
    const q2 = parseFeaturePeriod('2027-Q2') as FeaturePeriod;

    expect(featurePeriodEnd(q1).getTime()).toBe(
      featurePeriodStart(q2).getTime(),
    );
  });

  it('keeps a year under 100 as written, not as 19xx', () => {
    const start = featurePeriodStart({ unit: 'year', year: 99 });

    expect(start.getUTCFullYear()).toBe(99);
    expect(featurePeriodEnd({ unit: 'year', year: 99 }).getUTCFullYear()).toBe(
      100,
    );
  });

  it('goes past 9999 for the end of the last year the contract has', () => {
    expect(
      featurePeriodEnd({
        index: 12,
        unit: 'month',
        year: 9999,
      }).getUTCFullYear(),
    ).toBe(10000);
  });

  it('refuses a period that has no dates', () => {
    expect(() =>
      featurePeriodStart({ index: 5, unit: 'quarter', year: 2027 }),
    ).toThrow(RangeError);
    expect(() => featurePeriodEnd({ unit: 'half', year: 2027 })).toThrow(
      RangeError,
    );
  });
});

describe('compareFeaturePeriods', () => {
  it('puts the period that ends first first', () => {
    expect(compareFeaturePeriods('2027-Q1', '2027-Q2')).toBe(-1);
    expect(compareFeaturePeriods('2027-Q2', '2027-Q1')).toBe(1);
    expect(compareFeaturePeriods('2026', '2027-01')).toBe(-1);
    expect(compareFeaturePeriods('2027-02', '2027')).toBe(-1);
  });

  it('calls two periods that are the same period equal', () => {
    expect(compareFeaturePeriods('2027-Q3', '2027-Q3')).toBe(0);
    expect(compareFeaturePeriods('2027', '2027')).toBe(0);
  });

  it('compares what ends and not what is written: a quarter ends before the year it is in', () => {
    expect(compareFeaturePeriods('2027-Q3', '2027')).toBe(-1);
    expect(compareFeaturePeriods('2027-H1', '2027-Q3')).toBe(-1);
  });

  it('puts the one that starts first first when two end together, whatever their units', () => {
    // The last period of 2027, by unit: all of them end on 2028-01-01.
    expect(compareFeaturePeriods('2027', '2027-H2')).toBe(-1);
    expect(compareFeaturePeriods('2027-H2', '2027-Q4')).toBe(-1);
    expect(compareFeaturePeriods('2027-Q4', '2027-12')).toBe(-1);
    expect(compareFeaturePeriods('2027-12', '2027')).toBe(1);
    // And the first quarter against the month that closes it.
    expect(compareFeaturePeriods('2027-Q1', '2027-03')).toBe(-1);
    expect(compareFeaturePeriods('2027-H1', '2027-Q2')).toBe(-1);
  });

  it('orders a list of every shape from the end that comes first to the one that comes last', () => {
    const periods = [
      '2028',
      '2027-12',
      '2027-Q4',
      '2027-03',
      '2027',
      '2027-H1',
      '2027-Q1',
      '2027-H2',
    ];

    expect(periods.sort((a, b) => compareFeaturePeriods(a, b) ?? 0)).toEqual([
      '2027-Q1',
      '2027-03',
      '2027-H1',
      '2027',
      '2027-H2',
      '2027-Q4',
      '2027-12',
      '2028',
    ]);
  });

  it('says nothing when either side is not a period, so that the caller says where it sorts', () => {
    expect(compareFeaturePeriods('2027-Q5', '2027')).toBeNull();
    expect(compareFeaturePeriods('2027', 'soon')).toBeNull();
    expect(compareFeaturePeriods('', '')).toBeNull();
    expect(compareFeaturePeriods('2027-03-01', '2027-03-02')).toBeNull();
  });
});

describe('FEATURE_PERIOD_UNITS and featurePeriodIndexCount', () => {
  it('lists the units from the longest period to the shortest', () => {
    expect(FEATURE_PERIOD_UNITS).toEqual(['year', 'half', 'quarter', 'month']);
  });

  it('counts the periods of each unit in a year, and gives a year no index', () => {
    expect(FEATURE_PERIOD_UNITS.map(featurePeriodIndexCount)).toEqual([
      0, 2, 4, 12,
    ]);
  });

  it('counts the indexes a period takes: the count is the last one that builds', () => {
    for (const unit of ['half', 'quarter', 'month'] as const) {
      const count = featurePeriodIndexCount(unit);

      expect(() =>
        buildFeaturePeriod({ index: count, unit, year: 2027 }),
      ).not.toThrow();
      expect(() =>
        buildFeaturePeriod({ index: count + 1, unit, year: 2027 }),
      ).toThrow(RangeError);
      expect(() => buildFeaturePeriod({ index: 0, unit, year: 2027 })).toThrow(
        RangeError,
      );
    }
  });
});
