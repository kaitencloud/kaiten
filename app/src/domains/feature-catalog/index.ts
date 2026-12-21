// What the pages of a Feature share with those of a flag and of an entitlement: its stage, the
// period of its target and how both read, the Features linked to a flag or an entitlement, and
// what a link is made of: who may write one, its reads, its writes and what they refresh, the role
// of a flag's link and its editor, and what the link dialogs have in common. The pages and the
// rest of their data stay in the features; see README.md.
export {
  EMPTY_VALUE,
  EMPTY_VALUE_CLASS_NAME,
  FeatureFlagRoleField,
  FeatureStageBadge,
  FeatureStageMark,
  FeatureTargetLabel,
  FlagRoleText,
  LinkedFeatures,
  pickerOf,
  ReadProblem,
  ReadProblemAlert,
  UnlinkLinkDialog,
  useHeldLinkDialog,
} from './components';
export {
  type LinkedFeaturesReading,
  type LinkedFeaturesFilter,
  useFeaturePeriodFormatter,
  useFeatureWriteAccess,
  useLinkedFeatures,
  useLinkFeatureEntitlement,
  useLinkFeatureFlag,
  useUnlinkFeatureEntitlement,
  useUnlinkFeatureFlag,
} from './hooks';
export {
  featureLinkedEntitlementsQueryOptions,
  featureLinkedFlagsQueryOptions,
  featuresLinkedToEntitlementQueryOptions,
  featuresLinkedToFlagQueryOptions,
  invalidateFeatureHistory,
  invalidateFeatureLists,
  invalidateFeatureQueries,
  invalidateFeaturesOfDeletedObject,
} from './queries';
export {
  buildFeaturePeriod,
  compareFeaturePeriods,
  ENTITLEMENT_IS_COMBINED,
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
  FLAG_LINK_ROLES,
  FLAG_LINKED_ELSEWHERE,
  type FlagLinkRole,
  formatFeaturePeriod,
  formatFeaturePeriodIndex,
  isFeatureStage,
  NO_ROLE,
  parseFeaturePeriod,
  ROLE_LABEL_KEYS,
  ROLE_OPTIONS,
  roleBodyOf,
  type RoleOption,
} from './logic';
