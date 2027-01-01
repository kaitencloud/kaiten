import { describe, expect, it } from 'vite-plus/test';
import {
  currentPeriodIndex,
  defaultTargetFields,
  type FeatureTargetFields,
  fieldsToPeriod,
  fieldsToTarget,
  NO_TARGET,
  targetToFields,
} from '../feature-target';

// A day in the middle of a quarter, a half and a month, and its neighbours at the edges.
const AUGUST_2026 = new Date('2026-08-15T10:00:00.000Z');

const fields = (overrides: Partial<FeatureTargetFields>): FeatureTargetFields => ({
  targetIndex: '1',
  targetStage: 'GA',
  targetUnit: 'quarter',
  targetYear: '2027',
  ...overrides,
});

describe('the target fields a form proposes', () => {
  it('has no target, and proposes the quarter of the year that holds today', () => {
    expect(defaultTargetFields(AUGUST_2026)).toEqual({
      targetIndex: '3',
      targetStage: NO_TARGET,
      targetUnit: 'quarter',
      targetYear: '2026',
    });
  });

  it('counts the half, the quarter and the month of today in UTC, at the edges of each', () => {
    const at = (instant: string) => new Date(instant);

    expect(currentPeriodIndex('half', at('2026-06-30T23:59:59.999Z'))).toBe('1');
    expect(currentPeriodIndex('half', at('2026-07-01T00:00:00.000Z'))).toBe('2');
    expect(currentPeriodIndex('quarter', at('2026-03-31T23:59:59.999Z'))).toBe('1');
    expect(currentPeriodIndex('quarter', at('2026-04-01T00:00:00.000Z'))).toBe('2');
    expect(currentPeriodIndex('quarter', at('2026-12-31T23:59:59.999Z'))).toBe('4');
    expect(currentPeriodIndex('month', at('2026-01-01T00:00:00.000Z'))).toBe('1');
    expect(currentPeriodIndex('month', at('2026-12-31T23:59:59.999Z'))).toBe('12');
    expect(currentPeriodIndex('year', AUGUST_2026)).toBe('1');
  });

  it('pads a year under a thousand to the four digits the contract spells', () => {
    expect(defaultTargetFields(new Date('0099-05-01T00:00:00.000Z')).targetYear).toBe(
      '0099',
    );
  });
});

describe('the target the fields stand for', () => {
  it.each([
    [fields({ targetUnit: 'year' }), '2027'],
    [fields({ targetIndex: '2', targetUnit: 'half' }), '2027-H2'],
    [fields({ targetIndex: '1', targetUnit: 'half' }), '2027-H1'],
    [fields({ targetIndex: '4', targetUnit: 'quarter' }), '2027-Q4'],
    [fields({ targetIndex: '3', targetUnit: 'month' }), '2027-03'],
    [fields({ targetIndex: '12', targetUnit: 'month' }), '2027-12'],
    [fields({ targetUnit: 'year', targetYear: '0027' }), '0027'],
  ])('spells the period of %j as %s', (target, period) => {
    expect(fieldsToPeriod(target)).toBe(period);
    expect(fieldsToTarget(target)).toEqual({ period, stage: 'GA' });
  });

  it('ignores the index of a year, whatever it holds', () => {
    expect(fieldsToPeriod(fields({ targetIndex: '9', targetUnit: 'year' }))).toBe(
      '2027',
    );
    expect(fieldsToPeriod(fields({ targetIndex: '', targetUnit: 'year' }))).toBe(
      '2027',
    );
  });

  it('carries the stage aimed at, whichever of the six it is', () => {
    expect(fieldsToTarget(fields({ targetStage: 'PLANNED' }))?.stage).toBe(
      'PLANNED',
    );
    expect(fieldsToTarget(fields({ targetStage: 'ARCHIVED' }))?.stage).toBe(
      'ARCHIVED',
    );
  });

  it('is no target when no stage is aimed at, whatever the period fields hold', () => {
    expect(fieldsToTarget(fields({ targetStage: NO_TARGET }))).toBeUndefined();
    expect(
      fieldsToTarget(fields({ targetStage: NO_TARGET, targetYear: 'nope' })),
    ).toBeUndefined();
  });

  it.each([
    ['a year that is not four digits', fields({ targetYear: '27' })],
    ['a year of five digits', fields({ targetYear: '20270' })],
    ['a year with a letter', fields({ targetYear: '20x7' })],
    ['an empty year', fields({ targetYear: '' })],
    ['a year with a space', fields({ targetYear: ' 2027' })],
    ['a fifth quarter', fields({ targetIndex: '5', targetUnit: 'quarter' })],
    ['a third half', fields({ targetIndex: '3', targetUnit: 'half' })],
    ['a thirteenth month', fields({ targetIndex: '13', targetUnit: 'month' })],
    ['a quarter with no index', fields({ targetIndex: '', targetUnit: 'quarter' })],
    ['a month of zero', fields({ targetIndex: '0', targetUnit: 'month' })],
  ])('spells no period for %s', (_name, target) => {
    expect(fieldsToPeriod(target)).toBeNull();
    // A wrong period never reaches the API as a good one.
    expect(() => fieldsToTarget(target)).toThrow(RangeError);
  });
});

describe('the fields of a target', () => {
  it.each([
    [
      { period: '2027', stage: 'GA' },
      { targetIndex: '3', targetStage: 'GA', targetUnit: 'year', targetYear: '2027' },
    ],
    [
      { period: '2027-H2', stage: 'BETA' },
      { targetIndex: '2', targetStage: 'BETA', targetUnit: 'half', targetYear: '2027' },
    ],
    [
      { period: '2026-Q1', stage: 'ALPHA' },
      { targetIndex: '1', targetStage: 'ALPHA', targetUnit: 'quarter', targetYear: '2026' },
    ],
    [
      { period: '2026-05', stage: 'DEPRECATED' },
      { targetIndex: '5', targetStage: 'DEPRECATED', targetUnit: 'month', targetYear: '2026' },
    ],
    [
      { period: '0027-03', stage: 'GA' },
      { targetIndex: '3', targetStage: 'GA', targetUnit: 'month', targetYear: '0027' },
    ],
  ] as const)('reads %j as the fields %j, and spells it back', (target, expected) => {
    const read = targetToFields(target, AUGUST_2026);

    expect(read).toEqual(expected);
    expect(fieldsToTarget(read)).toEqual(target);
  });

  it('is the defaults for a Feature with no target', () => {
    expect(targetToFields(undefined, AUGUST_2026)).toEqual(
      defaultTargetFields(AUGUST_2026),
    );
    expect(targetToFields(null, AUGUST_2026)).toEqual(
      defaultTargetFields(AUGUST_2026),
    );
  });

  it('is the defaults for a target this console cannot read, which an edit then leaves alone', () => {
    // A day, which the contract does not spell, and a stage of a later version of the API.
    expect(targetToFields({ period: '2027-03-01', stage: 'GA' }, AUGUST_2026)).toEqual(
      defaultTargetFields(AUGUST_2026),
    );
    expect(
      targetToFields({ period: '2027-Q1', stage: 'RETIRED' as never }, AUGUST_2026),
    ).toEqual(defaultTargetFields(AUGUST_2026));
  });

  it('is a target removed once the person chooses no target, whatever it held', () => {
    const opened = targetToFields({ period: '2027-Q1', stage: 'GA' }, AUGUST_2026);

    expect(fieldsToTarget({ ...opened, targetStage: NO_TARGET })).toBeUndefined();
  });
});
