package activateconnector

import (
	"context"
	"errors"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/dogfooding"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/services"
	"github.com/kaitencloud/kaiten/api/internal/modules/connectors/activation"
	"github.com/kaitencloud/kaiten/api/internal/modules/connectors/registry"
	"github.com/kaitencloud/kaiten/api/internal/platform/currentuser"
)

type oneUser struct{ user currentuser.User }

func (u oneUser) GetUser(context.Context) (*currentuser.User, error) { return &u.user, nil }

type oneConnector struct{}

func (oneConnector) Get(_ context.Context, name string) (*registry.Connector, error) {
	return &registry.Connector{Name: name}, nil
}

// countingActivations has active connectors and no activation of the one
// asked; counts lists what each Count answers in turn, an error included.
type countingActivations struct {
	activation.Repository
	mu     sync.Mutex
	counts []any
}

func (a *countingActivations) Get(context.Context, uuid.UUID, string) (*activation.Activation, error) {
	return nil, activation.ErrNotFound
}

func (a *countingActivations) Count(context.Context, uuid.UUID) (int64, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	next := a.counts[0]
	a.counts = a.counts[1:]
	if err, ok := next.(error); ok {
		return 0, err
	}
	return next.(int64), nil
}

// counter records the values the active-connector counter is set to.
type counter struct {
	services.NoopUsageReporter
	mu     sync.Mutex
	values []float64
}

func (c *counter) SetUsage(_ context.Context, _ uuid.UUID, slug string, value float64) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if slug == dogfooding.ConnectorEntitlementSlug {
		c.values = append(c.values, value)
	}
	return nil
}

// CheckWithLimit sets the counter to the count once the connector is active,
// then back. A count that fails then is not dropped: the counter goes back to
// the count read before, never left one too high.
func TestCheckWithLimitSetsTheCounterBack(t *testing.T) {
	for name, tc := range map[string]struct {
		counts []any
		want   []float64
	}{
		"to what is active now":                       {counts: []any{int64(2), int64(3)}, want: []float64{3, 3}},
		"to the count read before, when it fails now": {counts: []any{int64(2), errors.New("database down")}, want: []float64{3, 2}},
	} {
		t.Run(name, func(t *testing.T) {
			reporter := &counter{}
			activations := &countingActivations{counts: tc.counts}
			uc := &UseCase{
				deps: Deps{
					UserProvider:  oneUser{user: currentuser.User{ID: uuid.New(), OrganizationID: uuid.New()}},
					StockReporter: reporter,
				},
				registry: oneConnector{}, activations: activations,
				entitlements: services.ConnectorEntitlementsOrAlways(nil),
			}

			require.NoError(t, uc.CheckWithLimit(t.Context(), "kaiten.integration.billing.stripe"))

			require.Equal(t, tc.want, reporter.values)
			require.Empty(t, activations.counts, "counted before, then again")
		})
	}
}
