package deletewebhook

import (
	"context"
	"testing"

	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// The principal check returns before Handle ever touches h.svixClient, so a
// Handler with a nil client is safe to exercise it directly -- no fake
// Svix server needed.
func TestHandle_RejectsMissingPrincipal(t *testing.T) {
	t.Parallel()

	h := NewHandler(nil)

	err := h.Handle(context.Background(), "webhook-1")

	require.Error(t, err)
	assert.True(t, kaitenerrors.IsUnauthorized(err))
}

// The SDK puts the id into the Svix URL unescaped, so an id that is not one is
// refused before any Svix call, and before the caller is checked.
func TestHandle_RejectsAnIDThatWouldAlterTheSvixURL(t *testing.T) {
	t.Parallel()

	for _, id := range []string{"", "..", "ep_1/secret", "ep_1?x=1", "ep_1%3Fx", "ep 1"} {
		t.Run(id, func(t *testing.T) {
			t.Parallel()

			err := NewHandler(nil).Handle(context.Background(), id)

			require.Error(t, err)
			assert.True(t, kaitenerrors.IsValidation(err))
			assert.Equal(t, "DeleteWebhook.InvalidWebhookID", kaitenerrors.GetCode(err))
		})
	}
}
