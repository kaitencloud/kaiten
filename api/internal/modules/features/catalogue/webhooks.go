package catalogue

import (
	"github.com/danielgtaylor/huma/v2"

	kaitenevents "github.com/kaitencloud/kaiten/api/internal/infrastructure/events"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/events/webhook"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
)

// RegisterWebhooks declares the Feature events' webhook contracts. Warnings
// are in none of them: they are advice to the caller of a change of stage,
// and the events record facts.
func RegisterWebhooks(api huma.API) {
	declare := func(event kaitenevents.Metadata, data any, id, summary, description string) webhook.Declaration {
		return webhook.Declaration{
			Event: event, Data: data, OperationID: id, Summary: summary + " Webhook", Description: description,
			Tags: []string{"webhooks", "features"},
		}
	}
	webhook.Declare(api,
		declare(events.FeatureCreated, (*schema.Feature)(nil), "onFeatureCreated", "Feature Created",
			"Triggered when a Feature is declared, with the Feature. The entries that open its history are not announced on their own."),
		declare(events.FeatureUpdated, (*schema.FeatureUpdated)(nil), "onFeatureUpdated", "Feature Updated",
			"Triggered when a Feature's name, description or tags change, with the Feature before and after."),
		declare(events.FeatureTargetChanged, (*schema.FeatureChanged)(nil), "onFeatureTargetChanged", "Feature Target Changed",
			"Triggered when a Feature's target is set, moved or removed, with the Feature after and the TARGET entry of its history."),
		declare(events.FeatureStageChanged, (*schema.FeatureChanged)(nil), "onFeatureStageChanged", "Feature Stage Changed",
			"Triggered when a Feature moves to another stage, ARCHIVED included, with the Feature after and the STAGE entry of its history."),
		declare(events.FeatureLinkedFlagsChanged, (*schema.FeatureChanged)(nil), "onFeatureLinkedFlagsChanged", "Feature Linked Flags Changed",
			"Triggered when a Feature is linked to a feature flag, unlinked from one, or changes the role of a link, with the Feature after and the FLAG_LINK entry of its history."),
		declare(events.FeatureLinkedEntitlementsChanged, (*schema.FeatureChanged)(nil), "onFeatureLinkedEntitlementsChanged", "Feature Linked Entitlements Changed",
			"Triggered when a Feature is linked to an entitlement or unlinked from one, with the Feature after and the ENTITLEMENT_LINK entry of its history."),
		declare(events.FeatureCarriedChanged, (*schema.FeatureChanged)(nil), "onFeatureCarriedChanged", "Feature Carried Changed",
			"Triggered when a Release is named as carrying a Feature, withdrawn, or deleted while named, with the Feature after and the CARRIED entry of its history."),
		declare(events.FeatureDeleted, (*schema.Feature)(nil), "onFeatureDeleted", "Feature Deleted",
			"Triggered when a Feature that never left PLANNED is deleted, with its last state."),
	)
}
