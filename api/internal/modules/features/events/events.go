// Package events names the events the features module records.
//
// None of the names or types contains feature_flag or featureflag: the
// console narrows a flag's audit tab by those substrings, so such an event
// would show on every flag's page.
package events

import "github.com/kaitencloud/kaiten/api/internal/infrastructure/events"

var (
	FeatureCreated                   = events.New("FEATURE_CREATED", "com.kaiten.feature.v1.created")
	FeatureUpdated                   = events.New("FEATURE_UPDATED", "com.kaiten.feature.v1.updated")
	FeatureTargetChanged             = events.New("FEATURE_TARGET_CHANGED", "com.kaiten.feature.v1.target_changed")
	FeatureStageChanged              = events.New("FEATURE_STAGE_CHANGED", "com.kaiten.feature.v1.stage_changed")
	FeatureLinkedFlagsChanged        = events.New("FEATURE_LINKED_FLAGS_CHANGED", "com.kaiten.feature.v1.linked_flags_changed")
	FeatureLinkedEntitlementsChanged = events.New("FEATURE_LINKED_ENTITLEMENTS_CHANGED", "com.kaiten.feature.v1.linked_entitlements_changed")
	FeatureCarriedChanged            = events.New("FEATURE_CARRIED_CHANGED", "com.kaiten.feature.v1.carried_changed")
	FeatureDeleted                   = events.New("FEATURE_DELETED", "com.kaiten.feature.v1.deleted")
)
