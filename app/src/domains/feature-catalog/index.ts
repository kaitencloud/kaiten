// What the pages of a Feature share: its stage, the period of its target and how both
// read. The pages and their data stay in the features; see README.md.
export {
  FeatureStageBadge,
  FeatureStageMark,
  FeatureTargetLabel,
} from './components';
export { useFeaturePeriodFormatter } from './hooks';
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
