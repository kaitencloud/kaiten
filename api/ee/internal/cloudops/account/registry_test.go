package account

import (
	"context"
	"errors"
	"testing"
	"testing/synctest"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

type authoritativeBindingFunc func(context.Context, BillingRegistryKey) (BillingRegistryRecord, error)

func (f authoritativeBindingFunc) LookupBillingBinding(ctx context.Context, key BillingRegistryKey) (BillingRegistryRecord, error) {
	return f(ctx, key)
}

func TestSourceBillingRegistryRequiresCurrentExactOwnedRelation(t *testing.T) {
	b := fixtureBillingBinding()
	key := BillingRegistryKey{TenantID: b.TenantID, VendorOrg: b.VendorOrg, DeploymentID: b.DeploymentID}
	current := BillingRegistryRecord{Key: key, State: BillingBindingCurrent, Generation: b.Generation, InstanceID: b.InstanceID, CustomerID: b.CustomerID}
	absent := BillingRegistryRecord{Key: key, State: BillingBindingAbsent}
	for _, tc := range []struct {
		name               string
		record             BillingRegistryRecord
		edit               func(*BillingRegistryRecord)
		sourceErr, wantErr error
	}{
		{name: "current", record: current},
		{name: "confirmed scoped absence", record: absent, wantErr: ErrNoBinding},
		{name: "no proof", wantErr: errBillingUnverified},
		{name: "ambiguous state", record: current, edit: func(r *BillingRegistryRecord) { r.State = 99 }, wantErr: errBillingUnverified},
		{name: "unknown state with scope", record: current, edit: func(r *BillingRegistryRecord) { r.State = 0 }, wantErr: errBillingUnverified},
		{name: "wrong tenant", record: current, edit: func(r *BillingRegistryRecord) { r.Key.TenantID = uuid.New() }, wantErr: errBillingUnverified},
		{name: "wrong vendor", record: current, edit: func(r *BillingRegistryRecord) { r.Key.VendorOrg = uuid.New() }, wantErr: errBillingUnverified},
		{name: "wrong deployment absence", record: absent, edit: func(r *BillingRegistryRecord) { r.Key.DeploymentID = uuid.New() }, wantErr: errBillingUnverified},
		{name: "absent with instance", record: absent, edit: func(r *BillingRegistryRecord) { r.InstanceID = b.InstanceID }, wantErr: errBillingUnverified},
		{name: "absent with customer", record: absent, edit: func(r *BillingRegistryRecord) { r.CustomerID = b.CustomerID }, wantErr: errBillingUnverified},
		{name: "absent with generation", record: absent, edit: func(r *BillingRegistryRecord) { r.Generation = b.Generation }, wantErr: errBillingUnverified},
		{name: "missing instance", record: current, edit: func(r *BillingRegistryRecord) { r.InstanceID = uuid.Nil }, wantErr: errBillingUnverified},
		{name: "missing customer", record: current, edit: func(r *BillingRegistryRecord) { r.CustomerID = uuid.Nil }, wantErr: errBillingUnverified},
		{name: "missing generation", record: current, edit: func(r *BillingRegistryRecord) { r.Generation = uuid.Nil }, wantErr: errBillingUnverified},
		{name: "not-found error is not absence", record: absent, sourceErr: ErrNoBinding, wantErr: errBillingUnverified},
		{name: "private error is redacted", record: current, sourceErr: errors.New("private owner lookup error"), wantErr: errBillingUnverified},
	} {
		t.Run(tc.name, func(t *testing.T) {
			type callerKey struct{}
			ctx, cancel := context.WithTimeout(context.WithValue(t.Context(), callerKey{}, "caller bearer"), time.Second)
			defer cancel()
			deadline, _ := ctx.Deadline()
			calls := 0
			registry, err := NewSourceBillingRegistry(b.VendorOrg, b.DeploymentID, authoritativeBindingFunc(func(ctx context.Context, got BillingRegistryKey) (BillingRegistryRecord, error) {
				calls++
				require.Equal(t, key, got)
				require.Nil(t, ctx.Value(callerKey{}))
				actual, ok := ctx.Deadline()
				require.True(t, ok)
				require.Equal(t, deadline, actual)
				record := tc.record
				if tc.edit != nil {
					tc.edit(&record)
				}
				return record, tc.sourceErr
			}))
			require.NoError(t, err)
			got, err := registry.ResolveBillingBinding(ctx, b.TenantID)
			require.Equal(t, tc.wantErr, err)
			require.Equal(t, 1, calls)
			if tc.wantErr == nil {
				require.Equal(t, b, got)
			} else {
				require.Zero(t, got)
			}
		})
	}
}

func TestSourceBillingRegistryRejectsMissingPinsAndCancelledInput(t *testing.T) {
	b := fixtureBillingBinding()
	source := authoritativeBindingFunc(func(context.Context, BillingRegistryKey) (BillingRegistryRecord, error) {
		t.Fatal("invalid or cancelled lookup reached the source")
		return BillingRegistryRecord{}, nil
	})
	for _, cfg := range []struct {
		vendor, deployment uuid.UUID
		source             AuthoritativeBillingBindingSource
	}{
		{uuid.Nil, b.DeploymentID, source}, {b.VendorOrg, uuid.Nil, source}, {b.VendorOrg, b.DeploymentID, nil},
	} {
		registry, err := NewSourceBillingRegistry(cfg.vendor, cfg.deployment, cfg.source)
		require.Error(t, err)
		require.Nil(t, registry)
	}
	registry, err := NewSourceBillingRegistry(b.VendorOrg, b.DeploymentID, source)
	require.NoError(t, err)
	got, err := registry.ResolveBillingBinding(t.Context(), uuid.Nil)
	require.Zero(t, got)
	require.ErrorIs(t, err, errBillingUnverified)
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	got, err = registry.ResolveBillingBinding(ctx, b.TenantID)
	require.Zero(t, got)
	require.ErrorIs(t, err, errBillingUnverified)
}

func TestSourceBillingRegistryRejectsLateAbsence(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := fixtureBillingBinding()
		started := time.Now()
		registry, err := NewSourceBillingRegistry(b.VendorOrg, b.DeploymentID, authoritativeBindingFunc(func(ctx context.Context, key BillingRegistryKey) (BillingRegistryRecord, error) {
			deadline, ok := ctx.Deadline()
			require.True(t, ok)
			require.Equal(t, started.Add(5*time.Second), deadline)
			<-ctx.Done()
			return BillingRegistryRecord{Key: key, State: BillingBindingAbsent}, nil
		}))
		require.NoError(t, err)
		got, err := registry.ResolveBillingBinding(t.Context(), b.TenantID)
		require.Zero(t, got)
		require.ErrorIs(t, err, errBillingUnverified)
	})
}
