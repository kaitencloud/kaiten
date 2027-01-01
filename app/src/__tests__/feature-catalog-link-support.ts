import { expect } from 'vite-plus/test';
import type {
  LinkableEntitlement,
  LinkableFlag,
} from '../../e2e/app/_support/model/feature-catalog-app-model';
import { catalog } from './feature-catalog-test-support';

/** The feature flags of the organization the tests of the links name. */
export const FLAGS: LinkableFlag[] = [
  {
    id: 'flag-1',
    name: 'New dashboard',
    slug: 'new-dashboard',
    type: 'boolean',
  },
  {
    id: 'flag-2',
    name: 'Export formats',
    slug: 'export-formats',
    type: 'string',
  },
  { id: 'flag-3', name: 'Free flag', slug: 'free-flag', type: 'number' },
];

/** Its entitlements: a number, a boolean, a combined one and an AI credit one. */
export const ENTITLEMENTS: LinkableEntitlement[] = [
  { id: 'entitlement-1', name: 'Seats', slug: 'seats', type: 'NUMBER' },
  { id: 'entitlement-2', name: 'Storage', slug: 'storage', type: 'BOOLEAN' },
  {
    id: 'entitlement-3',
    name: 'Total usage',
    slug: 'total-usage',
    type: 'NUMBER',
    usageSource: 'COMBINED_USAGE',
  },
  {
    id: 'entitlement-4',
    name: 'AI credits',
    slug: 'ai-credits',
    type: 'NUMBER_AI_CREDIT',
  },
];

/**
 * The model with two Features, `csv-export` and `pdf-export`, created a minute apart, and the flags
 * and the entitlements above, none linked. Its clock is at the creation of the second.
 */
export function linkable(
  seed: Parameters<typeof catalog>[0] = {},
  features = ['csv-export', 'pdf-export'],
) {
  const model = catalog({ entitlements: ENTITLEMENTS, flags: FLAGS, ...seed });
  for (const slug of features) {
    model.createFeature({ name: slug, slug });
  }

  return model;
}

/** Runs a call that must change nothing: what the model holds and the instant it is at stay. */
export function leavesAlone(
  model: ReturnType<typeof linkable>,
  call: () => unknown,
) {
  const before = model.snapshot();
  const clock = model.now();
  call();
  expect(model.snapshot()).toEqual(before);
  expect(model.now()).toBe(clock);
}
