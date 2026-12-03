package cloud

import (
	"context"
	"fmt"
	"net/http"

	sdk "github.com/kaitencloud/sdk-go"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/openfeature"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/uow"
	"github.com/kaitencloud/kaiten/api/internal/kaiten"
	"github.com/kaitencloud/kaiten/api/internal/modules/featureflags/openfeature/ofrep"
	"github.com/kaitencloud/kaiten/api/internal/modules/instances/reportentitlementusagemetric"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// controlPlanePort replaces vendor-only self-HTTP, not the fleet-to-KbK API.
type controlPlanePort struct {
	core         func() *kaiten.Kaiten
	authenticate func(context.Context, string) (caller.OrganizationCaller, error)
}

func (p controlPlanePort) EvaluateFlag(ctx context.Context, bearer, flag string, inputs map[string]any) bool {
	ctx = uow.WithoutTransaction(ctx)
	cl, err := p.authenticate(ctx, bearer)
	if err != nil {
		return false
	}
	result, err := p.core().FeatureFlags().Evaluate(ctx, cl, flag, ofrep.Context(inputs))
	if err != nil || result == nil || result.Reason != nil && *result.Reason == openfeature.ReasonError || ctx.Err() != nil {
		return false
	}
	value, ok := result.Value.(bool)
	return ok && value
}

func (p controlPlanePort) UsageLimit(ctx context.Context, bearer, instance, entitlement string) (*float64, error) {
	ctx = uow.WithoutTransaction(ctx)
	cl, err := p.authenticate(ctx, bearer)
	if err != nil {
		return nil, err
	}
	usage, err := p.core().Instances().GetEntitlementUsage(ctx, cl, instance, entitlement)
	if err != nil || usage.Limit == nil {
		return nil, err
	}
	if usage.Limit.Number == nil {
		return nil, fmt.Errorf("entitlement %q is not a NUMBER entitlement", entitlement)
	}
	return &usage.Limit.Number.Value, nil
}

func (p controlPlanePort) ReportUsage(ctx context.Context, bearer, instance, entitlement string, delta float64, key string) (string, error) {
	// The CDC dispatcher holds its receipt transaction across delivery. Like
	// HTTP before the move, the keyed usage report must commit independently:
	// a later provider refusal must not undo the debit and its replay key.
	ctx = uow.WithoutTransaction(ctx)
	cl, err := p.authenticate(ctx, bearer)
	if err != nil {
		return "", err
	}
	var transactionID *string
	if key != "" {
		transactionID = &key
	}
	_, err = p.core().Instances().ReportEntitlementUsage(ctx, cl, instance, entitlement, &reportentitlementusagemetric.Command{
		Value: delta, Behavior: reportentitlementusagemetric.BehaviorAppend, TransactionID: transactionID,
	})
	if err != nil {
		// Preserve the SDK classifications consumed by EE delivery. A generic
		// conflict is not a keyed report's entitlement-limit decision.
		switch apierrors.GetCode(err) {
		case "ReportEntitlementUsageMetric.ThresholdExceeded":
			return "", fmt.Errorf("%w: %w", sdk.ErrThresholdExceeded, err)
		case "ReportEntitlementUsageMetric.TransactionIdReused":
			return "", fmt.Errorf("%w: %w", sdk.ErrTransactionIDReused, err)
		}
		if key == "" && apierrors.GetHTTPStatus(err) == http.StatusConflict {
			return "", fmt.Errorf("%w: %w", sdk.ErrThresholdExceeded, err)
		}
		return "", err
	}
	return key, nil
}
