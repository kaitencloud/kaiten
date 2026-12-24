package gate

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/services"
	"github.com/kaitencloud/kaiten/api/pkg/dogfooding"
)

// toldEntitlements is an authority that is told of changes of licence, as the
// dogfooding reporter is.
type toldEntitlements struct {
	services.EntitlementRevisions
	granted  bool
	err      error
	duringIt func()
}

func (e *toldEntitlements) Entitled(context.Context, uuid.UUID, string) (bool, error) {
	granted, err := e.granted, e.err
	if e.duringIt != nil {
		e.duringIt()
	}
	return granted, err
}

func TestAnAnswerDoesNotOutliveAChangeOfLicence(t *testing.T) {
	org, other := uuid.New(), uuid.New()
	source := &toldEntitlements{}
	// One gate per module, each with its own answers.
	addons, vouchers := NewCached(true, source, time.Minute), NewCached(true, source, time.Minute)
	branding := NewFeature(source, dogfooding.RemovePoweredByEntitlementSlug, time.Minute)
	ask := func(g Gate, org uuid.UUID) bool {
		return knownCapability(t, g, org, dogfooding.AddonsEntitlementSlug)
	}
	require.False(t, ask(addons, org))
	require.False(t, ask(vouchers, org))
	require.False(t, ask(addons, other))
	require.False(t, branding.Granted(t.Context(), org))

	source.granted = true
	require.False(t, ask(addons, org), "nobody said that anything changed")

	source.EntitlementsChanged(org)
	require.True(t, ask(addons, org))
	require.True(t, ask(vouchers, org), "every gate asks again, not the first one only")
	require.True(t, branding.Granted(t.Context(), org))
	require.False(t, ask(addons, other), "another organization's answer stands")
}

func TestAnAnswerFromBeforeTheChangeIsNoFallback(t *testing.T) {
	org := uuid.New()
	source := &toldEntitlements{}
	g := NewCached(true, source, time.Minute)
	require.False(t, knownCapability(t, g, org, dogfooding.AddonsEntitlementSlug))

	source.EntitlementsChanged(org)
	source.err = errors.New("unreachable")
	_, err := g.CheckEntitlement(t.Context(), org, dogfooding.AddonsEntitlementSlug)
	require.Error(t, err, "unknown, rather than what the former licence granted")
}

func TestAnAnswerOvertakenByTheChangeIsNotKept(t *testing.T) {
	org := uuid.New()
	source := &toldEntitlements{}
	source.duringIt = func() { source.EntitlementsChanged(org) }
	g := NewCached(true, source, time.Minute)
	require.False(t, knownCapability(t, g, org, dogfooding.AddonsEntitlementSlug))

	source.duringIt, source.granted = nil, true
	require.True(t, knownCapability(t, g, org, dogfooding.AddonsEntitlementSlug))
}
