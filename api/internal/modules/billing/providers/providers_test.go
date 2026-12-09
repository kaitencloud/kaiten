package providers_test

import (
	"errors"
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/provider"
	"github.com/kaitencloud/kaiten/api/internal/modules/billing/providers"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// A lost connection is answered as not connected, saying why, whether the
// registry found it before the call or the adapter during it (CR-003 §5).
func TestAPIErrorSaysAConnectionIsLost(t *testing.T) {
	for name, cause := range map[string]error{
		"before the call": provider.ErrConnectionLost,
		"during the call": &provider.Error{Class: provider.ClassNotConnected, Code: provider.CodeConnectionLost, Message: "refresh refused"},
	} {
		t.Run(name, func(t *testing.T) {
			err := providers.APIError("SubscribeInstance", cause)

			var apiErr *kaitenerrors.Error
			require.True(t, errors.As(err, &apiErr))
			require.Equal(t, "SubscribeInstance.ProviderNotConnected", apiErr.Code)
			require.Equal(t, http.StatusUnprocessableEntity, apiErr.HTTPStatus())
			require.Len(t, apiErr.Errors, 1)
			require.Equal(t, map[string]string{"reason": provider.ReasonConnectionLost}, apiErr.Errors[0].Value)
		})
	}
}

func TestAPIErrorKeepsTheOtherNotConnectedAnswers(t *testing.T) {
	err := providers.APIError("SubscribeInstance", provider.ErrNotConnected)
	var apiErr *kaitenerrors.Error
	require.True(t, errors.As(err, &apiErr))
	require.Equal(t, "SubscribeInstance.ProviderNotConnected", apiErr.Code)
	require.Empty(t, apiErr.Errors, "no reason for a provider never connected")

	err = providers.APIError("SubscribeInstance", &provider.Error{Class: provider.ClassNotConnected, Code: "credentials_rejected", Message: "bad key"})
	require.True(t, errors.As(err, &apiErr))
	require.Empty(t, apiErr.Errors)
}
