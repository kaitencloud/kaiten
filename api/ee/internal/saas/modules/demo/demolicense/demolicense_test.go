package demolicense

import (
	"context"
	"errors"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"
	sdk "github.com/kaitencloud/sdk-go"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

type oneInstance struct {
	held    sdk.Instance
	written []sdk.InstanceInput
	err     error
}

func (o *oneInstance) Get(context.Context, string) (sdk.Instance, error) { return o.held, o.err }

func (o *oneInstance) Update(_ context.Context, slug string, in sdk.InstanceInput) error {
	if slug != *o.held.Slug {
		return errors.New("another instance")
	}
	o.written = append(o.written, in)
	return nil
}

var ids = Licenses{Base: "11111111-1111-4111-8111-111111111111", Demo: "22222222-2222-4222-8222-222222222222"}

func instanceOn(org uuid.UUID, license string) sdk.Instance {
	return sdk.Instance{
		Slug: new(org.String()), Name: "Acme Demo", Description: "a sandbox", CustomerId: "customer", LicenseId: license,
		DeploymentZoneId: new("zone"), Metadata: &map[string]any{"demo": true, "owner": "owner@example.test"},
		StartLicenseDate: time.Date(2026, 1, 31, 0, 0, 0, 0, time.UTC), EndLicenseDate: time.Date(2036, 1, 31, 0, 0, 0, 0, time.UTC),
	}
}

func TestUseChangesTheLicenceAndNothingElse(t *testing.T) {
	org := uuid.New()
	instances := &oneInstance{held: instanceOn(org, ids.Base)}
	var told []uuid.UUID
	keeper := New(instances, ids, func(id uuid.UUID) { told = append(told, id) })

	require.NoError(t, keeper.Use(t.Context(), org, Base))
	require.Empty(t, instances.written)
	require.NoError(t, keeper.Use(t.Context(), org, Demo))
	require.Equal(t, []uuid.UUID{org, org}, told)

	held := instances.held
	// The dates above all: a usage window can start from the licence's.
	require.Equal(t, []sdk.InstanceInput{{
		Slug: held.Slug, Name: held.Name, Description: held.Description, CustomerID: held.CustomerId, LicenseID: ids.Demo,
		DeploymentZoneID: held.DeploymentZoneId, Metadata: *held.Metadata,
		StartLicenseDate: held.StartLicenseDate, EndLicenseDate: held.EndLicenseDate,
	}}, instances.written)
}

func TestUseLeavesAnyOtherLicenceAlone(t *testing.T) {
	org := uuid.New()
	instances := &oneInstance{held: instanceOn(org, uuid.NewString())}
	keeper := New(instances, ids, nil)
	for _, wanted := range []Standing{Base, Demo} {
		require.NoError(t, keeper.Use(t.Context(), org, wanted))
	}
	require.Empty(t, instances.written)
	standing, err := keeper.Standing(t.Context(), org)
	require.NoError(t, err)
	require.Equal(t, Other, standing)
}

func TestTheControlPlanesAnswerIsNotTheCallers(t *testing.T) {
	keeper := New(&oneInstance{err: &sdk.Error{StatusCode: http.StatusForbidden, Code: "Scope.Missing"}}, ids, nil)
	err := keeper.Use(t.Context(), uuid.New(), Demo)
	require.Equal(t, http.StatusServiceUnavailable, apierrors.GetHTTPStatus(err))
	var answer *sdk.Error
	require.False(t, errors.As(err, &answer), "a 403 there would read as this person's lack of a permission")
}

func TestANilKeeperMovesNothing(t *testing.T) {
	var keeper *Keeper
	require.NoError(t, keeper.Use(t.Context(), uuid.New(), Demo))
	standing, err := keeper.Standing(t.Context(), uuid.New())
	require.NoError(t, err)
	require.Equal(t, Other, standing)
}
