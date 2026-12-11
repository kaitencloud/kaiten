package updatesettings

import (
	"context"
	"errors"

	"github.com/google/uuid"
)

// ErrCredentialNotVerifiable is a connector whose hooks cannot verify a
// credential obtained outside a settings write.
var ErrCredentialNotVerifiable = errors.New("the connector cannot verify a credential obtained outside a settings write")

// credentialVerifier is the hooks of a connector whose credential can be
// verified outside a settings write.
type credentialVerifier interface {
	VerifyCredential(ctx context.Context, organizationID uuid.UUID, settings any) error
}

// VerifyCredential runs, on a credential the caller obtained itself, the
// checks a new key passes on a settings write, under the caller's codes. It
// is the settings write's own rule, for an edition that makes a connection
// outside the settings routes (the Cloud edition's OAuth exchange, CR-003
// §4), which is why it lives here and takes this operation's scope. settings
// are the connector's own, carrying the credential. It writes nothing.
func (h *UseCase) VerifyCredential(
	ctx context.Context, organizationID uuid.UUID, connectorName string, settings any,
) error {
	verifier, ok := h.deps.Hooks.For(connectorName).(credentialVerifier)
	if !ok {
		return ErrCredentialNotVerifiable
	}

	return verifier.VerifyCredential(ctx, organizationID, settings)
}
