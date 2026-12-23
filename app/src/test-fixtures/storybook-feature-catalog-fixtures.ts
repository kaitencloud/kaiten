// The Features of the catalogue and their history, built as the mocks build them: a Feature as
// the API serves it, one entry of its history, and a Feature told from the journal that wrote
// it, whose entries and whose stage, target and deletable agree. With them, what the journals
// name: the two people who recorded the Features, a target, and a Release deleted since.
export {
  ADA,
  aimedAt,
  buildEntitlement,
  buildFeature,
  buildFeatureEntitlementLink,
  buildFeatureFlag,
  buildFeatureFlagLink,
  buildFeatureHistoryEntry,
  buildFeatureRecord,
  buildFeatureReleaseLink,
  type CarriedStep,
  DELETED_RELEASE,
  type EndedLink,
  type EntitlementLinkStep,
  type FlagLinkStep,
  type FeatureRecord,
  type FeatureRecordStep,
  featureSeedOf,
  GRACE,
} from '../../e2e/app/_support/fixtures';
