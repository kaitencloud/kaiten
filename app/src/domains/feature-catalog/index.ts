// What the pages of a Feature share: its stage, the period of its target and how both
// read, and the read of the Features linked to a flag or an entitlement. The pages and the
// rest of their data stay in the features; see README.md.
export {
  FeatureStageBadge,
  FeatureStageMark,
  FeatureTargetLabel,
} from './components';
export { useFeaturePeriodFormatter } from './hooks';
export {
  featuresLinkedToEntitlementQueryOptions,
  featuresLinkedToFlagQueryOptions,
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
