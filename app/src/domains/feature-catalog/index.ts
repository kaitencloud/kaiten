// What the pages of a Feature share: its stage, the period of its target and how both
// read, and the Features linked to a flag or an entitlement, read and shown. The pages and the
// rest of their data stay in the features; see README.md.
export {
  FeatureStageBadge,
  FeatureStageMark,
  FeatureTargetLabel,
  LinkedFeatures,
  ReadProblem,
  ReadProblemAlert,
} from './components';
export {
  type LinkedFeaturesReading,
  type LinkedFeaturesFilter,
  useFeaturePeriodFormatter,
  useLinkedFeatures,
} from './hooks';
export {
  featuresLinkedToEntitlementQueryOptions,
  featuresLinkedToFlagQueryOptions,
  invalidateFeaturesOfDeletedObject,
} from './queries';
export {
  buildFeaturePeriod,
  compareFeaturePeriods,
  FEATURE_PERIOD_UNIT_LABEL_KEYS,
  FEATURE_PERIOD_UNITS,
  FEATURE_STAGE_LABEL_KEYS,
  FEATURE_STAGES,
  type FeaturePeriod,
  type FeaturePeriodUnit,
  type FeatureStage,
  featurePeriodEnd,
  featurePeriodIndexCount,
  featurePeriodStart,
  featureStageRank,
  formatFeaturePeriod,
  formatFeaturePeriodIndex,
  isFeatureStage,
  parseFeaturePeriod,
} from './logic';
