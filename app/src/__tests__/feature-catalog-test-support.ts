import { expect } from 'vite-plus/test';
import type { FeatureStageChange, FeatureWritable } from '@/api-client';
import { BillingProblem } from '../../e2e/app/_support/model/billing-problem';
import {
  FeatureCatalogAppModel,
  type FeatureCatalogSeed,
} from '../../e2e/app/_support/model/feature-catalog-app-model';

/** Two Releases the model knows. */
export const RELEASES = [
  { id: 'release-1', slug: 'release-1-4-0', version: 'v1.4.0' },
  { id: 'release-2', slug: 'release-1-5-0', version: 'v1.5.0' },
];

/** The first write of a model made here is dated a minute after this. */
export const START = '2026-03-01T08:00:00.000Z';

/** The instant of the first write, then of the second: a minute apart. */
export const AT = [
  '2026-03-01T08:01:00.000Z',
  '2026-03-01T08:02:00.000Z',
  '2026-03-01T08:03:00.000Z',
  '2026-03-01T08:04:00.000Z',
  '2026-03-01T08:05:00.000Z',
] as const;

export const catalog = (seed: FeatureCatalogSeed = {}) =>
  new FeatureCatalogAppModel({ clock: START, releases: RELEASES, ...seed });

/** A body the schema may refuse, as a client could send one. */
export const asBody = (value: unknown) => value as FeatureWritable;
export const asChange = (value: unknown) => value as FeatureStageChange;

/** The problem document a call is refused with. */
export function refusal(call: () => unknown): BillingProblem {
  try {
    call();
  } catch (error) {
    if (error instanceof BillingProblem) {
      return error;
    }
    throw error;
  }

  throw new Error('The call was not refused');
}

/** The refusal of a call, which must have this status and this code. */
export function refused(call: () => unknown, status: number, code: string) {
  const problem = refusal(call);
  expect({ code: problem.code, status: problem.httpStatus }).toEqual({
    code,
    status,
  });

  return problem;
}
