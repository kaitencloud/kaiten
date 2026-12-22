package providerconnector

import (
	"context"
	"errors"
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/provider"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/provider/noop"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/connectorhooks"
	"github.com/kaitencloud/kaiten/api/internal/modules/billing/providers"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// checker is a provider whose credential check fails as told. It verifies no
// account, so no check here reaches the database.
type checker struct {
	noop.Adapter
	err error
}

func (c checker) CheckCredentials(context.Context, provider.Ref) (provider.Account, error) {
	return provider.Account{}, c.err
}

func hooksChecking(err error) *Hooks {
	return New(nil, provider.ConnectorBinding{
		ConnectorName: "kaiten.integration.billing.test",
		Adapter:       checker{err: err},
		Parse: func(stored map[string]any) (provider.ParsedSettings, error) {
			return provider.ParsedSettings{Settings: stored}, nil
		},
	}, 0, []string{"secretKey"})
}

func providerFailure(class provider.Class) error {
	return &provider.Error{Class: class, Code: "api_key_expired", RequestID: "req_1", Message: "Expired API Key provided"}
}

// A credential checked outside a settings write is refused with no code:
// the caller answers it under its own operation.
func TestVerifyCredentialRefusesWithoutACode(t *testing.T) {
	for name, tc := range map[string]struct {
		err    error
		reason connectorhooks.CredentialRefusalReason
		detail bool
	}{
		"the provider refuses the credentials": {providerFailure(provider.ClassNotConnected), connectorhooks.CredentialRejected, true},
		"the provider refuses the request":     {providerFailure(provider.ClassRejected), connectorhooks.CredentialRejected, true},
		"the provider cannot be reached":       {providerFailure(provider.ClassUnavailable), connectorhooks.CredentialProviderUnavailable, false},
		"the provider fails with no class":     {errors.New("connection reset"), connectorhooks.CredentialProviderUnavailable, false},
	} {
		t.Run(name, func(t *testing.T) {
			err := hooksChecking(tc.err).VerifyCredential(t.Context(), uuid.New(), "settings")

			var refused *connectorhooks.CredentialRefusal
			require.ErrorAs(t, err, &refused)
			require.Equal(t, tc.reason, refused.Reason)
			require.ErrorIs(t, err, tc.err, "the provider failure is kept")
			var apiErr *kaitenerrors.Error
			require.False(t, errors.As(err, &apiErr), "no problem code")
			if tc.detail {
				require.Equal(t, "api_key_expired", refused.ProviderCode)
				require.Equal(t, "req_1", refused.ProviderRequestID)
				require.Equal(t, "Expired API Key provided", refused.ProviderMessage)
			}
		})
	}

	t.Run("a credential the provider accepts", func(t *testing.T) {
		require.NoError(t, hooksChecking(nil).VerifyCredential(t.Context(), uuid.New(), "settings"))
	})
}

// A settings write answers the same refusals under its own codes.
func TestValidateSettingsAnswersUnderItsOwnCodes(t *testing.T) {
	settings := map[string]any{"secretKey": "rk_test_1"}

	t.Run("credentials rejected", func(t *testing.T) {
		err := hooksChecking(providerFailure(provider.ClassNotConnected)).ValidateSettings(t.Context(), uuid.New(), settings, nil)

		var apiErr *kaitenerrors.Error
		require.ErrorAs(t, err, &apiErr)
		require.Equal(t, "UpdateConnectorSettings.CredentialsRejected", apiErr.Code)
		require.Equal(t, http.StatusUnprocessableEntity, apiErr.HTTPStatus())
		require.Equal(t, "the payment provider refused the credentials: Expired API Key provided", apiErr.Message)
		require.Len(t, apiErr.Errors, 1)
		require.Equal(t, "body.settings.secretKey", apiErr.Errors[0].Location)
		require.Equal(t, map[string]string{"providerCode": "api_key_expired", "providerRequestId": "req_1"}, apiErr.Errors[0].Value)
	})

	t.Run("provider unavailable", func(t *testing.T) {
		err := hooksChecking(providerFailure(provider.ClassUnavailable)).ValidateSettings(t.Context(), uuid.New(), settings, nil)

		var apiErr *kaitenerrors.Error
		require.ErrorAs(t, err, &apiErr)
		require.Equal(t, "UpdateConnectorSettings.ProviderUnavailable", apiErr.Code)
		require.Equal(t, http.StatusServiceUnavailable, apiErr.HTTPStatus())
		require.Equal(t, providers.UnavailableRetryAfter, apiErr.RetryAfter)
	})

	// Proving the account reads the database: the end-to-end path is in
	// tests/integrations/stripe. The code it answers is this one.
	t.Run("account changed", func(t *testing.T) {
		err := settingsRefusal(&connectorhooks.CredentialRefusal{Reason: connectorhooks.CredentialAccountChanged}, "body.settings.secretKey")

		var apiErr *kaitenerrors.Error
		require.ErrorAs(t, err, &apiErr)
		require.Equal(t, "UpdateConnectorSettings.AccountChanged", apiErr.Code)
		require.Equal(t, http.StatusConflict, apiErr.HTTPStatus())
	})

	t.Run("settings the provider accepts", func(t *testing.T) {
		require.NoError(t, hooksChecking(nil).ValidateSettings(t.Context(), uuid.New(), settings, nil))
	})
}
