import type { FeatureFlag, User, Variant } from '@/api-client';
import { TEST_USER } from './build-customer';

const CREATED_AT = '2026-03-01T09:00:00.000Z';

/** A feature flag as the model that serves them keeps it: what the API serves and who wrote it, when. */
type FeatureFlagRecord = FeatureFlag & {
  createdAt: string;
  createdBy: User;
  updatedAt: string;
  updatedBy: User;
};

const VARIANTS: Record<FeatureFlag['type'], Variant[]> = {
  boolean: [
    { description: 'Off', name: 'false', value: false },
    { description: 'On', name: 'true', value: true },
  ],
  number: [
    { description: 'Few', name: 'low', value: 1 },
    { description: 'Many', name: 'high', value: 10 },
  ],
  object: [
    { description: 'As it is', name: 'default', value: {} },
    { description: 'Customised', name: 'custom', value: { mode: 'custom' } },
  ],
  string: [
    { description: 'Existing experience', name: 'control', value: 'control' },
    { description: 'New experience', name: 'treatment', value: 'treatment' },
  ],
};

/**
 * A feature flag of the type it is told, with the two variants that type has, no targeting and the
 * first variant as its default. For the worlds that need flags to exist (a Feature is linked to
 * them) more than flags to look at.
 */
export function buildFeatureFlag({
  createdAt = CREATED_AT,
  id,
  metadata = {},
  name,
  slug,
  type = 'boolean',
}: {
  createdAt?: string;
  id?: string;
  /** What the flag's metadata says, a beta stage among it. */
  metadata?: FeatureFlag['metadata'];
  name?: string;
  slug: string;
  type?: FeatureFlag['type'];
}): FeatureFlagRecord {
  const variants = VARIANTS[type].map((variant) => ({ ...variant }));

  return {
    createdAt,
    createdBy: { ...TEST_USER },
    default_variant: { type: 'basic', value: variants[0]?.name ?? '' },
    description: null,
    enabled: true,
    event_name: '',
    id: id ?? `feature-flag-${slug}`,
    metadata: { ...metadata },
    name: name ?? slug,
    slug,
    targetings: [],
    type,
    updatedAt: createdAt,
    updatedBy: { ...TEST_USER },
    variants,
  };
}
