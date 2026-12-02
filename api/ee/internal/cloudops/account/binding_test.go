package account

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
)

type registryFunc func(context.Context, uuid.UUID) (BillingBinding, error)

func (f registryFunc) ResolveBillingBinding(ctx context.Context, id uuid.UUID) (BillingBinding, error) {
	return f(ctx, id)
}

type sourceFunc func(context.Context, BillingBinding) (BillingSnapshot, error)

func (f sourceFunc) ReadBoundBilling(ctx context.Context, binding BillingBinding) (BillingSnapshot, error) {
	return f(ctx, binding)
}

func TestScopedBillingReaderVerifiesTheSameRelationshipAcrossTheRead(t *testing.T) {
	for _, tc := range []struct {
		name                     string
		change                   func(*BillingBinding, int)
		registryErrAt            int
		registryErr, sourceErr   error
		changeReply              func(*BillingSnapshot)
		cancelDuring             string
		wantRegistry, wantSource int
		wantErr                  error
	}{
		{name: "exact current binding", wantRegistry: 2, wantSource: 1},
		{name: "confirmed absence", registryErrAt: 1, registryErr: ErrNoBinding, wantRegistry: 1, wantErr: ErrNoBinding},
		{name: "not-found text is not absence", registryErrAt: 1, registryErr: errors.New("private 404"), wantRegistry: 1, wantErr: errBillingUnverified},
		{name: "wrong vendor", change: func(b *BillingBinding, _ int) { b.VendorOrg = uuid.New() }, wantRegistry: 1, wantErr: errBillingUnverified},
		{name: "wrong deployment", change: func(b *BillingBinding, _ int) { b.DeploymentID = uuid.New() }, wantRegistry: 1, wantErr: errBillingUnverified},
		{name: "source customer mismatch", changeReply: func(s *BillingSnapshot) { s.Binding.CustomerID = uuid.New() }, wantRegistry: 1, wantSource: 1, wantErr: errBillingUnverified},
		{name: "same slug cannot substitute for immutable ids", changeReply: func(s *BillingSnapshot) { s.Binding.InstanceID = uuid.New() }, wantRegistry: 1, wantSource: 1, wantErr: errBillingUnverified},
		{name: "known mapping but no source row", sourceErr: ErrNoBinding, wantRegistry: 1, wantSource: 1, wantErr: errBillingUnverified},
		{name: "generation swapped during read", change: func(b *BillingBinding, n int) {
			if n == 2 {
				b.Generation = uuid.New()
			}
		}, wantRegistry: 2, wantSource: 1, wantErr: errBillingUnverified},
		{name: "mapping disappeared during read", registryErrAt: 2, registryErr: ErrNoBinding, wantRegistry: 2, wantSource: 1, wantErr: errBillingUnverified},
		{name: "unproved usage is not zero", changeReply: func(s *BillingSnapshot) { s.NumericUsage = nil }, wantRegistry: 1, wantSource: 1, wantErr: errBillingUnverified},
		{name: "late registry reply never reads vendor", cancelDuring: "registry", wantRegistry: 1, wantErr: errBillingUnverified},
		{name: "late vendor reply never qualifies", cancelDuring: "source", wantRegistry: 1, wantSource: 1, wantErr: errBillingUnverified},
	} {
		t.Run(tc.name, func(t *testing.T) {
			binding := BillingBinding{tenant, uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New()}
			ctx, cancel := context.WithCancel(principal.ContextWithPrincipal(t.Context(), human()))
			defer cancel()
			registryCalls, sourceCalls := 0, 0
			checkContext := func(ctx context.Context) {
				_, hasPrincipal := principal.FromContext(ctx)
				require.False(t, hasPrincipal)
				_, hasDeadline := ctx.Deadline()
				require.True(t, hasDeadline)
			}
			r := ScopedBillingReader{VendorOrg: binding.VendorOrg, DeploymentID: binding.DeploymentID,
				Registry: registryFunc(func(ctx context.Context, id uuid.UUID) (BillingBinding, error) {
					registryCalls++
					checkContext(ctx)
					require.Equal(t, tenant, id)
					if tc.registryErrAt == registryCalls {
						return BillingBinding{}, tc.registryErr
					}
					got := binding
					if tc.change != nil {
						tc.change(&got, registryCalls)
					}
					if tc.cancelDuring == "registry" {
						cancel()
					}
					return got, nil
				}),
				Source: sourceFunc(func(ctx context.Context, got BillingBinding) (BillingSnapshot, error) {
					sourceCalls++
					checkContext(ctx)
					require.Equal(t, binding, got)
					reply := BillingSnapshot{Binding: binding, InstanceSlug: tenant.String(), LicenseSlug: "trial", NumericUsage: []ObservedMetric{}}
					if tc.changeReply != nil {
						tc.changeReply(&reply)
					}
					if tc.cancelDuring == "source" {
						cancel()
					}
					return reply, tc.sourceErr
				}),
			}
			got, err := r.ReadPlanUsage(ctx, tenant)
			require.ErrorIs(t, err, tc.wantErr)
			require.Equal(t, tc.wantRegistry, registryCalls)
			require.Equal(t, tc.wantSource, sourceCalls)
			if tc.wantErr != nil {
				require.Zero(t, got)
			} else {
				require.Equal(t, binding.CustomerID, got.CustomerID)
				require.Equal(t, binding.InstanceID, got.InstanceID)
				require.Equal(t, "trial", got.LicenseSlug)
			}
		})
	}
}
