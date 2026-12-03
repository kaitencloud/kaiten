package onboarding

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// An empty uid is not rejected by the Svix SDK -- it sends a pointer to an
// empty string, which the API reads as "this application has no uid at all".
// The result is an application nothing can ever look up again, and a second
// one just like it on the next delivery. So the guard is here, before the
// client is touched at all: the nil client below is what proves it.
func TestEnsureApplicationRefusesAnEmptyUID(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name string
		uid  string
	}{
		{name: "an absent uid", uid: ""},
		{name: "a uid that is only whitespace", uid: "   "},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			service := newSvixService(newSvixRouter(t.TempDir()))

			_, err := service.ensureApplication(t.Context(), instance{ID: testInstanceID, Name: "Acme"}, tt.uid, testZone())

			require.Error(t, err)
			assert.Contains(t, err.Error(), "empty uid")
		})
	}
}
