import type { FeatureTarget } from '@/api-client';
import {
  buildFeaturePeriod,
  featurePeriodIndexCount,
  type FeaturePeriodUnit,
  type FeatureStage,
  isFeatureStage,
  parseFeaturePeriod,
} from '@/domains/feature-catalog';

/**
 * What the select of the target stage holds for a Feature with no target. A select cannot
 * hold nothing and still say so, and no stage is spelled like this.
 */
export const NO_TARGET = 'NONE';

/**
 * The target of a Feature as the form holds it, in flat fields: the stage aimed at, then
 * the period as its unit, its year and the half, the quarter or the month within it.
 * `targetToFields` and `fieldsToTarget` are the two ways between these and the contract's
 * `{ stage, period }`.
 */
export type FeatureTargetFields = {
  /** The stage aimed at, or `NO_TARGET`. */
  targetStage: FeatureStage | typeof NO_TARGET;
  targetUnit: FeaturePeriodUnit;
  /** The year as it is typed: four digits. */
  targetYear: string;
  /** The half, the quarter or the month, counted from 1: what a unit of a year has none of is ignored. */
  targetIndex: string;
};

const YEAR = /^\d{4}$/;

/**
 * The period of the unit that holds `now`, UTC like the periods themselves, as the index a
 * select offers: the half, the quarter or the month it is in. A year has none.
 */
export function currentPeriodIndex(
  unit: FeaturePeriodUnit,
  now: Date = new Date(),
): string {
  if (unit === 'year') {
    return '1';
  }
  const periods = featurePeriodIndexCount(unit);

  return String(Math.floor((now.getUTCMonth() * periods) / 12) + 1);
}

/**
 * What a target holds before one is chosen, and what a stage chosen starts from: no target,
 * and the quarter of the year `now` is in, which a person moves to the period they mean.
 */
export function defaultTargetFields(
  now: Date = new Date(),
): FeatureTargetFields {
  return {
    targetIndex: currentPeriodIndex('quarter', now),
    targetStage: NO_TARGET,
    targetUnit: 'quarter',
    targetYear: String(now.getUTCFullYear()).padStart(4, '0'),
  };
}

/**
 * The period the fields spell, as the API spells it, or null when they do not spell one: a
 * year that is not four digits. Both the year and the index are checked by the period
 * itself, so that this and the contract cannot disagree on what a period is.
 */
export function fieldsToPeriod({
  targetIndex,
  targetUnit,
  targetYear,
}: FeatureTargetFields): string | null {
  if (!YEAR.test(targetYear)) {
    return null;
  }
  try {
    return buildFeaturePeriod({
      index: targetUnit === 'year' ? undefined : Number(targetIndex),
      unit: targetUnit,
      year: Number(targetYear),
    });
  } catch (error) {
    if (error instanceof RangeError) {
      return null;
    }
    throw error;
  }
}

/**
 * The target the fields stand for: none for `NO_TARGET`, otherwise the stage and the
 * period they spell. The fields of a target that does not spell a period are refused by
 * the form before this is called; it throws a RangeError if it is called on them anyway,
 * so that a wrong period never reaches the API as a good one.
 */
export function fieldsToTarget(
  fields: FeatureTargetFields,
): FeatureTarget | undefined {
  if (fields.targetStage === NO_TARGET) {
    return undefined;
  }
  const period = fieldsToPeriod(fields);
  if (period === null) {
    throw new RangeError(
      `The target fields do not spell a period: ${fields.targetYear}`,
    );
  }

  return { period, stage: fields.targetStage };
}

/**
 * The fields of a target. A Feature with none gets the defaults. A target the console does
 * not know how to read, a stage that is not one of the six or a period that is not spelled
 * as the contract spells them, is shown as the defaults too: it was not written by this
 * form, and the form changes nothing of it unless the person chooses a target.
 */
export function targetToFields(
  target: FeatureTarget | null | undefined,
  now: Date = new Date(),
): FeatureTargetFields {
  const defaults = defaultTargetFields(now);
  const period = parseFeaturePeriod(target?.period);
  if (!target || !period || !isFeatureStage(target.stage)) {
    return defaults;
  }

  return {
    targetIndex:
      period.index === undefined ? defaults.targetIndex : String(period.index),
    targetStage: target.stage,
    targetUnit: period.unit,
    targetYear: String(period.year).padStart(4, '0'),
  };
}
