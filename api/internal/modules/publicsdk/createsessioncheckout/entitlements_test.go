package createsessioncheckout

import (
	"context"
	"errors"
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

func TestVoucherGrantRefusalsAreOpaque(t *testing.T) {
	for _, code := range []string{"Vouchers.NotEntitled", "Vouchers.EntitlementCheckUnavailable"} {
		err := translate(kaitenerrors.Unavailable(code, "plan details"))
		require.Equal(t, operation+".VoucherInvalid", kaitenerrors.GetCode(err))
		require.Equal(t, http.StatusUnprocessableEntity, kaitenerrors.GetHTTPStatus(err))
	}
}

// quotaRefusal is the organization API's refusal, as the subscribe makes it.
func quotaRefusal(slugs ...string) error {
	return kaitenerrors.UnprocessableEntityWithErrors("SubscribeInstance.QuotaExceeded",
		"the instance already uses more than this plan allows",
		&kaitenerrors.ErrorDetail{
			Message: "entitlements over the plan's limit", Location: "body.basePriceId",
			Value: map[string]any{"entitlementSlugs": slugs},
		})
}

func slugsOf(t *testing.T, err error) []string {
	t.Helper()
	var refusal *kaitenerrors.Error
	require.ErrorAs(t, err, &refusal)
	require.Len(t, refusal.Errors, 1)
	require.Equal(t, "body.licensePriceId", refusal.Errors[0].Location)
	slugs, ok := refusal.Errors[0].Value.(map[string]any)["entitlementSlugs"].([]string)
	require.True(t, ok)
	return slugs
}

func TestQuotaRefusalNamesOnlyUserFacingEntitlements(t *testing.T) {
	org := uuid.New()
	visible := map[string]bool{"seats": true, "projects": true}
	filter := func(_ context.Context, organizationID uuid.UUID, slugs []string) ([]string, error) {
		require.Equal(t, org, organizationID)
		var out []string
		for _, slug := range slugs {
			if visible[slug] {
				out = append(out, slug)
			}
		}
		return out, nil
	}
	u := &UseCase{deps: Deps{UserFacing: filter}}

	mixed := quotaRefusal("seats", "internal-counter", "projects")
	err := u.refused(t.Context(), org, mixed)
	require.Equal(t, operation+".QuotaExceeded", kaitenerrors.GetCode(err))
	require.Equal(t, http.StatusUnprocessableEntity, kaitenerrors.GetHTTPStatus(err))
	require.Equal(t, []string{"seats", "projects"}, slugsOf(t, err))
	// The vendor's own refusal is left as it was.
	var original *kaitenerrors.Error
	require.ErrorAs(t, mixed, &original)
	require.Equal(t, []string{"seats", "internal-counter", "projects"},
		original.Errors[0].Value.(map[string]any)["entitlementSlugs"])

	// Every entitlement over its quota is hidden: an empty list, same message.
	hidden := u.refused(t.Context(), org, quotaRefusal("internal-counter"))
	require.Empty(t, slugsOf(t, hidden))
	require.NotNil(t, slugsOf(t, hidden))
	var shown, plain *kaitenerrors.Error
	require.ErrorAs(t, hidden, &shown)
	require.ErrorAs(t, err, &plain)
	require.Equal(t, plain.Message, shown.Message)

	// Another refusal passes through untouched.
	other := kaitenerrors.Conflict("SubscribeInstance.AlreadySubscribed", "live")
	require.Equal(t, operation+".AlreadySubscribed", kaitenerrors.GetCode(u.refused(t.Context(), org, other)))
}

func TestQuotaRefusalFailsClosedWhenTheFlagsCannotBeRead(t *testing.T) {
	failing := func(context.Context, uuid.UUID, []string) ([]string, error) {
		return nil, errors.New("database down")
	}
	u := &UseCase{deps: Deps{UserFacing: failing}}
	err := u.refused(t.Context(), uuid.New(), quotaRefusal("seats", "internal-counter"))
	require.Equal(t, operation+".QuotaExceeded", kaitenerrors.GetCode(err))
	require.Empty(t, slugsOf(t, err))
	require.NotNil(t, slugsOf(t, err))
}
