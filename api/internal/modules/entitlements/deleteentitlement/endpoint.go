package deleteentitlement

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/events/webhook"
	kaitenhuma "github.com/kaitencloud/kaiten/api/internal/infrastructure/http/huma"
	entitlementEvents "github.com/kaitencloud/kaiten/api/internal/modules/entitlements/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/schema"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
)

// Deleter is the one facade method this operation calls. Declared here rather than
// imported: internal/kaiten holds this use case, so naming it would close a cycle.
type Deleter interface {
	Delete(ctx context.Context, cl caller.OrganizationCaller, slug string) error
}

type Request struct {
	Slug string `path:"entitlementSlug"`
}

func RegisterEndpoint(api huma.API, app Deleter) {
	kaitenhuma.RegisterScoped(api, huma.Operation{
		OperationID: "delete-entitlement",
		Method:      http.MethodDelete,
		Path:        "/entitlements/{entitlementSlug}",
		Summary:     "Delete an entitlement",
		Description: "Delete an entitlement by its slug. Its usage is deleted with it. An entitlement that a license or an add-on still grants, a license or an add-on price still meters, a voucher boost still grants, or a combined entitlement still sums as one of its sources is refused with a 409 that counts each and names the combined entitlements: remove the grants and the sources first. A combined entitlement is deleted like any other, with its sources' links. A price and a voucher boost are never deleted, so the entitlement they hold stays. A Feature linked to the entitlement is not a use of it and never prevents the deletion: every live link ends in the same transaction, keeping the entitlement's slug and name, each Feature's history records that the entitlement was deleted while linked, and FEATURE_LINKED_ENTITLEMENTS_CHANGED is published once per Feature. A refused deletion leaves the links as they were.",
		Tags:        []string{"entitlements"},
		Errors:      []int{http.StatusBadRequest, http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusConflict, http.StatusUnprocessableEntity, http.StatusInternalServerError},
	}, RequiredScope, func(ctx context.Context, request *Request) (*struct{}, error) {
		cl, err := caller.Organization(ctx)
		if err != nil {
			return nil, err
		}

		if err := app.Delete(ctx, cl, request.Slug); err != nil {
			return nil, err
		}

		return nil, nil
	})
}

// RegisterWebhook declares the EntitlementDeleted webhook contract in the
// OpenAPI document.
func RegisterWebhook(api huma.API) {
	webhook.Declare(api, webhook.Declaration{
		Event:       entitlementEvents.EntitlementDeleted,
		Data:        (*schema.Entitlement)(nil),
		OperationID: "onEntitlementDeleted",
		Summary:     "Entitlement Deleted Webhook",
		Description: "Triggered when an entitlement is deleted.",
		Tags:        []string{"webhooks", "entitlements"},
	})
}
