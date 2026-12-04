package svixprovisioning

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

// sameEventTypes decides whether the onboarding endpoint is written to at all,
// so both of its answers cost something: a false negative rewrites the endpoint
// on every bootstrap, and a false positive leaves it subscribed to an event type
// kaiten no longer emits -- which delivers nothing, reports nothing, and is the
// exact failure this comparison exists to end.
func TestSameEventTypes(t *testing.T) {
	tests := []struct {
		name    string
		current []string
		want    []string
		same    bool
	}{
		{
			name:    "identical single subscription",
			current: []string{"com.kaiten.instance.v1.deployed"},
			want:    []string{"com.kaiten.instance.v1.deployed"},
			same:    true,
		},
		{
			name:    "the created-to-deployed move is a change",
			current: []string{"com.kaiten.instance.v1.created"},
			want:    []string{"com.kaiten.instance.v1.deployed"},
			same:    false,
		},
		{
			name:    "order is not a change: Svix does not promise to preserve it",
			current: []string{"b", "a"},
			want:    []string{"a", "b"},
			same:    true,
		},
		{
			name:    "an added type is a change",
			current: []string{"a"},
			want:    []string{"a", "b"},
			same:    false,
		},
		{
			name:    "a removed type is a change",
			current: []string{"a", "b"},
			want:    []string{"a"},
			same:    false,
		},
		{
			name:    "same length, different members",
			current: []string{"a", "b"},
			want:    []string{"a", "c"},
			same:    false,
		},
		{
			// Multiset, not set: a duplicate is a different subscription list
			// even though it names the same types, and treating the two as
			// equal would leave a malformed filter in place forever.
			name:    "duplicates are not collapsed",
			current: []string{"a", "a"},
			want:    []string{"a", "b"},
			same:    false,
		},
		{
			// No filter in Svix means "every event type", which is what an
			// empty request asks for -- so they agree and nothing is written.
			name:    "no filter matches wanting none",
			current: nil,
			want:    nil,
			same:    true,
		},
		{
			name:    "no filter does not match wanting one",
			current: nil,
			want:    []string{"com.kaiten.instance.v1.deployed"},
			same:    false,
		},
		{
			name:    "a filter does not match wanting none",
			current: []string{"com.kaiten.instance.v1.deployed"},
			want:    nil,
			same:    false,
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			assert.Equal(t, test.same, sameEventTypes(test.current, test.want))

			// The question is "are these the same subscription", which cannot
			// depend on which side is asked first.
			assert.Equal(t, test.same, sameEventTypes(test.want, test.current),
				"comparison must be symmetric")
		})
	}
}

// The import runs with replaceAll, so whatever declaredEventTypes lets through
// becomes the whole catalogue: a spec with no webhooks must stop the run rather
// than archive every event type the environment's subscriptions name.
func TestDeclaredEventTypes(t *testing.T) {
	tests := []struct {
		name    string
		spec    string
		want    int
		wantErr string
	}{
		{
			name: "counts the declared webhooks",
			spec: `{"openapi":"3.1.0","webhooks":{"com.kaiten.instance.v1.created":{},"com.kaiten.instance.v1.deleted":{}}}`,
			want: 2,
		},
		{
			name:    "a spec without webhooks is refused",
			spec:    `{"openapi":"3.1.0","paths":{}}`,
			wantErr: "declares no webhooks",
		},
		{
			name:    "an empty webhooks object is refused",
			spec:    `{"openapi":"3.1.0","webhooks":{}}`,
			wantErr: "declares no webhooks",
		},
		{
			name:    "an HTML page served with a 200 is refused",
			spec:    `<html><body>Bad gateway</body></html>`,
			wantErr: "not a JSON OpenAPI document",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := declaredEventTypes([]byte(tt.spec))
			if tt.wantErr != "" {
				assert.ErrorContains(t, err, tt.wantErr)
				return
			}
			assert.NoError(t, err)
			assert.Equal(t, tt.want, got)
		})
	}
}
