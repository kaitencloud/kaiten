package connectors_test

import (
	"context"
	"fmt"
	"net/http"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/dogfooding"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/services"
	"github.com/kaitencloud/kaiten/api/internal/modules/connectors/activateconnector"
	"github.com/kaitencloud/kaiten/api/internal/modules/connectors/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/platform/currentuser"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/tests"
)

// gatedCounter stands in for the licensing authority: it sets a stock counter and
// refuses a value beyond limit, as Core's usage report does on a hard grant.
type gatedCounter struct {
	services.NoopUsageReporter

	mu     sync.Mutex
	limit  float64
	values []float64
}

func (c *gatedCounter) SetUsage(_ context.Context, _ uuid.UUID, slug string, value float64) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if slug != dogfooding.ConnectorEntitlementSlug {
		return nil
	}
	c.values = append(c.values, value)
	if value > c.limit {
		return fmt.Errorf("enforce %q limit: %w", slug, dogfooding.ErrThresholdExceeded)
	}
	return nil
}

func (c *gatedCounter) set() []float64 {
	c.mu.Lock()
	defer c.mu.Unlock()
	return append([]float64(nil), c.values...)
}

// A licence that allows one active connector: the second activation is refused, a
// repeat of the first is not counted, and a deactivation gives the connector back.
func TestActivationIsGatedByTheNumberOfActiveConnectors(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })

	const second = "kaiten.integration.crm.second"
	registerConnector(t, connectorName, entitlementSlug)
	registerConnector(t, second, nil)

	useFakeVault(t)
	counter := &gatedCounter{limit: 1}
	server := tests.NewTestServer(testDb, tests.TestServerOptions{
		OrganizationID:        &testDb.DefaultData.OrganizationID,
		ConnectorEntitlements: &stubEntitlements{entitled: true},
		UsageReporter:         counter,
	})

	require.Equal(t, http.StatusOK, activate(t, server, connectorName))
	require.Equal(t, []float64{1}, counter.set())

	require.Equal(t, http.StatusOK, activate(t, server, connectorName))
	require.Equal(t, []float64{1}, counter.set(), "activating an active connector counts nothing")

	require.Equal(t, http.StatusConflict, activate(t, server, second))
	assert.False(t, getState(t, server, second).Activated, "a refused activation leaves no row")

	require.Equal(t, http.StatusNoContent, deactivate(t, server, connectorName))
	require.Equal(t, []float64{1, 2, 0}, counter.set(), "a deactivation sets the counter to what is still active")

	require.Equal(t, http.StatusOK, activate(t, server, second))
	require.Equal(t, []float64{1, 2, 0, 1}, counter.set())
}

// CheckWithLimit, which an OAuth connection asks before it sends anyone to the
// provider, refuses an organization at its limit as activating would, and leaves
// the counter as it found it: it sets the count once the connector is active,
// which is how the licensing authority is asked, then sets it back.
func TestCheckWithLimitAsksTheLimitAndSetsTheCounterBack(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })

	const second = "kaiten.integration.crm.second"
	registerConnector(t, connectorName, entitlementSlug)
	registerConnector(t, second, nil)

	useFakeVault(t)
	counter := &gatedCounter{limit: 1}
	check := newActivateUseCase(counter).CheckWithLimit

	require.NoError(t, check(t.Context(), connectorName))
	require.Equal(t, []float64{1, 0}, counter.set(), "asked with this connector active, then set back")
	assert.False(t, getState(t, newServer(t, &stubEntitlements{entitled: true}), connectorName).Activated,
		"a check activates nothing")

	server := tests.NewTestServer(testDb, tests.TestServerOptions{
		OrganizationID:        &testDb.DefaultData.OrganizationID,
		ConnectorEntitlements: &stubEntitlements{entitled: true},
		UsageReporter:         counter,
	})
	require.Equal(t, http.StatusOK, activate(t, server, connectorName))
	require.Equal(t, []float64{1, 0, 1}, counter.set())

	err := check(t.Context(), second)
	var apiErr *kaitenerrors.Error
	require.ErrorAs(t, err, &apiErr, "at the limit, the check refuses as activating would")
	require.Equal(t, activateconnector.EntitlementLimitReachedCode, apiErr.Code)
	require.Equal(t, http.StatusConflict, apiErr.HTTPStatus())
	require.Equal(t, []float64{1, 0, 1, 2}, counter.set(), "refused: nothing to set back")

	require.NoError(t, check(t.Context(), connectorName), "a connector already active takes no room")
	require.Equal(t, []float64{1, 0, 1, 2}, counter.set(), "and writes no counter")
}

// A settings save is refused at the limit by the activation it composes, after
// the connector's own checks: the check it asks first counts nothing, so a save
// that turns a connector on sets the counter once, as an activation does.
func TestASettingsSaveCountsOnceAndCheckLeavesTheLimitToIt(t *testing.T) {
	t.Cleanup(func() { require.NoError(t, testDb.Reset()) })

	const second = "kaiten.integration.crm.second"
	registerConnector(t, connectorName, entitlementSlug)
	registerConnector(t, second, nil)

	useFakeVault(t)
	counter := &gatedCounter{limit: 1}
	server := tests.NewTestServer(testDb, tests.TestServerOptions{
		OrganizationID:        &testDb.DefaultData.OrganizationID,
		ConnectorEntitlements: &stubEntitlements{entitled: true},
		UsageReporter:         counter,
	})

	require.Equal(t, http.StatusOK, putSettings(t, server, connectorName))
	require.Equal(t, []float64{1}, counter.set(), "the save that activates counts once")

	require.NoError(t, newActivateUseCase(counter).Check(t.Context(), second),
		"Check leaves the limit to the activation")
	require.Equal(t, []float64{1}, counter.set(), "and writes no counter")

	require.Equal(t, http.StatusConflict, putSettings(t, server, second))
	require.Equal(t, []float64{1, 2}, counter.set(), "refused by the activation, once")
	assert.False(t, getState(t, server, second).Activated)
}

// newActivateUseCase is the activation use case of the default organization,
// whose counter is counter.
func newActivateUseCase(counter *gatedCounter) *activateconnector.UseCase {
	return activateconnector.NewUseCase(activateconnector.Deps{
		UserProvider: &currentuser.StaticUserProvider{
			UserID: testDb.DefaultData.UserID, OrganizationID: testDb.DefaultData.OrganizationID,
		},
		Queries:       db.New(testDb.DbPool),
		Entitlements:  &stubEntitlements{entitled: true},
		StockReporter: counter,
	})
}
