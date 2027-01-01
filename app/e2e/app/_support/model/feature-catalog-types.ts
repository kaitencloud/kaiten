import type {
  Feature,
  FeatureHistoryEntry,
  FeatureTarget,
  User,
} from '@/api-client';
import type { ArmedBillingProblem } from './armed-problems';

/** Where a Feature stands: always present in what the API serves, optional in its schema. */
export type FeatureStage = NonNullable<Feature['stage']>;

/** The operations of the API this model answers, by operation id: what a spec arms to fail. */
export type FeatureCatalogOperation =
  | 'changeFeatureStage'
  | 'createFeature'
  | 'deleteFeature'
  | 'getFeature'
  | 'listFeatureHistory'
  | 'listFeatures'
  | 'updateFeature';

/** A Release the model knows: what a change of stage may name, and what an entry copies of it. */
export type FeatureCatalogRelease = {
  id: string;
  slug: string;
  version: string;
};

/** The Releases of the organization, as the model that serves them lists them. */
export type ReleaseSource = () => ReadonlyArray<{
  id: string;
  slug?: string;
  version: string;
}>;

/**
 * A Feature as the model keeps it: what the API serves but `deletable`, which
 * the history decides at each read.
 */
export type StoredFeature = {
  createdAt: string;
  createdBy: User;
  description?: string;
  id: string;
  name: string;
  slug: string;
  stage: FeatureStage;
  stageSince: string;
  tags: string[];
  target?: FeatureTarget;
  updatedAt: string;
  updatedBy: User;
};

export type FeatureCatalogSeed = {
  /** The instant the world is at: a write is dated a minute after the last. The latest of the seed unless set. */
  clock?: string;
  /** As the API serves them: each is checked against its history, `deletable` included. */
  features?: Feature[];
  /**
   * What was recorded about each Feature, by slug, in the order it was
   * recorded (oldest first, the entry that created it first). A Feature with
   * none has the entries its creation would have written.
   */
  history?: Record<string, FeatureHistoryEntry[]>;
  releases?: FeatureCatalogRelease[];
  /** Who a write is recorded under. */
  user?: User;
};

export type SerializedFeatureCatalogAppModel = {
  armedProblems: Array<[FeatureCatalogOperation, ArmedBillingProblem]>;
  clock: number;
  /** As the API serves them, so that a stored world reads as one. */
  features: Feature[];
  history: Record<string, FeatureHistoryEntry[]>;
  pendingErrors: Array<[FeatureCatalogOperation, number]>;
  releases: FeatureCatalogRelease[];
  sequence: number;
  user: User;
};
