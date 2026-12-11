package updatesettings

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/connectorhooks"
)

// verifyingHooks are hooks that can verify a credential obtained outside a
// settings write, and record what they were asked.
type verifyingHooks struct {
	validatingHooks
	organizations []uuid.UUID
	settings      []any
}

func (h *verifyingHooks) VerifyCredential(_ context.Context, organizationID uuid.UUID, settings any) error {
	h.organizations = append(h.organizations, organizationID)
	h.settings = append(h.settings, settings)
	return h.err
}

func TestVerifyCredentialRunsTheConnectorsOwnCheck(t *testing.T) {
	h := newTestHandler(t, defaultUserProvider(), defaultConnectorRegistry())
	hooks := &verifyingHooks{}
	h.deps.Hooks = connectorhooks.Registry{attio: hooks}
	org := uuid.New()

	require.NoError(t, h.VerifyCredential(context.Background(), org, attio, "the credential"))

	require.Equal(t, []uuid.UUID{org}, hooks.organizations)
	require.Equal(t, []any{"the credential"}, hooks.settings)
}

func TestVerifyCredentialRefusesAConnectorThatCannotVerify(t *testing.T) {
	h := newTestHandler(t, defaultUserProvider(), defaultConnectorRegistry())
	h.deps.Hooks = connectorhooks.Registry{attio: &validatingHooks{}}

	err := h.VerifyCredential(context.Background(), uuid.New(), attio, nil)
	require.ErrorIs(t, err, ErrCredentialNotVerifiable)

	err = h.VerifyCredential(context.Background(), uuid.New(), "kaiten.integration.crm.none", nil)
	require.ErrorIs(t, err, ErrCredentialNotVerifiable, "a connector without hooks cannot verify either")
}
