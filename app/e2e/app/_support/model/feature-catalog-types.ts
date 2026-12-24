import type {
  Entitlement,
  Feature,
  FeatureEntitlementLink,
  FeatureFlag,
  FeatureFlagLink,
  FeatureHistoryEntry,
  FeatureReleaseLink,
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
  | 'linkFeatureToEntitlement'
  | 'linkFeatureToFlag'
  | 'linkFeatureToRelease'
  | 'listFeatureHistory'
  | 'listFeatureLinkedEntitlements'
  | 'listFeatureLinkedFlags'
  | 'listFeatureLinkedReleases'
  | 'listFeatures'
  | 'unlinkFeatureFromEntitlement'
  | 'unlinkFeatureFromFlag'
  | 'unlinkFeatureFromRelease'
  | 'updateFeature';

/** A Release the model knows: what a change of stage or a link may name, and what an entry copies of it. */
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
 * The deployment zones of the organization, as the model that serves them lists them: a zone's
 * `releaseId` is its current Release, the last one deployed to it.
 */
export type ZoneSource = () => ReadonlyArray<{
  id: string;
  name: string;
  releaseId?: string;
  slug?: string;
}>;

/** How a Feature uses a flag it is linked to. */
export type FeatureFlagRole = NonNullable<FeatureFlagLink['role']>;

/** A feature flag a Feature may be linked to: what a link names of it, as the organization has it. */
export type LinkableFlag = {
  id: string;
  name: string;
  slug: string;
  type: FeatureFlag['type'];
};

/** An entitlement a Feature may be linked to. A combined one is listed, to be refused. */
export type LinkableEntitlement = {
  id: string;
  name: string;
  slug: string;
  type: NonNullable<Entitlement['type']>;
  usageSource?: Entitlement['usageSource'];
};

/** The feature flags of the organization, as the model that serves them lists them. */
export type FlagSource = () => ReadonlyArray<{
  id: string;
  name: string;
  slug?: string;
  type: FeatureFlag['type'];
}>;

/** The entitlements of the organization, as the model that serves them lists them. */
export type EntitlementSource = () => ReadonlyArray<{
  id: string;
  name: string;
  slug?: string;
  type?: Entitlement['type'];
  usageSource?: Entitlement['usageSource'];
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
  /**
   * Whether AI usage is off for the organization, as the API's policy decides:
   * an AI credit entitlement can then be neither linked nor unlinked (403
   * `AIUsage.Disabled`). On by default.
   */
  aiDisabled?: boolean;
  /**
   * The entitlements a Feature may be linked to, when no model of the
   * entitlements is served beside this one: the organization's own.
   */
  entitlements?: LinkableEntitlement[];
  /**
   * The links of each Feature to entitlements, by slug, in the order they were
   * made (oldest first), as the API serves them. A Feature's links and its
   * history agree: each link has the entry that made it and, once it ended, the
   * one that ended it.
   */
  entitlementLinks?: Record<string, FeatureEntitlementLink[]>;
  /** As the API serves them: each is checked against its history, `deletable` included. */
  features?: Feature[];
  /**
   * The feature flags a Feature may be linked to, when no model of the flags
   * is served beside this one: the organization's own.
   */
  flags?: LinkableFlag[];
  /** The links of each Feature to feature flags, by slug, as `entitlementLinks`. */
  flagLinks?: Record<string, FeatureFlagLink[]>;
  /**
   * The Instances granted each entitlement, by its slug, named by their slugs:
   * what a move to ARCHIVED counts, each Instance once, over the entitlements
   * the Feature is linked to. Nothing is granted unless a seed says so.
   */
  grantedInstances?: Record<string, string[]>;
  /**
   * What was recorded about each Feature, by slug, in the order it was
   * recorded (oldest first, the entry that created it first). A Feature with
   * none has the entries its creation would have written.
   */
  history?: Record<string, FeatureHistoryEntry[]>;
  /**
   * The Releases named as carrying each Feature, by slug, as `entitlementLinks`: the live entries
   * and the ended ones, each with the history entry that made it and, once it ended, the one that
   * ended it.
   */
  releaseLinks?: Record<string, FeatureReleaseLink[]>;
  releases?: FeatureCatalogRelease[];
  /** Who a write is recorded under. */
  user?: User;
};

export type SerializedFeatureCatalogAppModel = {
  /** The members the links added are read as left out, so that a world stored before them still loads. */
  aiDisabled?: boolean;
  armedProblems: Array<[FeatureCatalogOperation, ArmedBillingProblem]>;
  clock: number;
  entitlementLinks?: Record<string, FeatureEntitlementLink[]>;
  entitlements?: LinkableEntitlement[];
  /** As the API serves them, so that a stored world reads as one. */
  features: Feature[];
  flagLinks?: Record<string, FeatureFlagLink[]>;
  flags?: LinkableFlag[];
  grantedInstances?: Record<string, string[]>;
  history: Record<string, FeatureHistoryEntry[]>;
  pendingErrors: Array<[FeatureCatalogOperation, number]>;
  releaseLinks?: Record<string, FeatureReleaseLink[]>;
  releases: FeatureCatalogRelease[];
  sequence: number;
  user: User;
};
