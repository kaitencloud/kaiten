package kbkbootstrap

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// testZones is the inventory the tests in this package configure against. It is a
// fixture, not a declaration: which fleets exist is now a property of each
// installation's chart values, and nothing in Go should assert a particular set.
//
// # WHAT USED TO BE HERE, AND WHY IT IS NOT
//
// TestZonesCoverExactlyTheReportingInstallations compared Zones() against a second
// copy of the same list kept a few lines above it, and described itself as catching
// "a zone was added with no installation to put it in". It could not. Both lists
// lived in this package, edited in one commit by one person, so the only thing it
// could catch was a half-finished edit -- it read as a check about the world and
// was a check about itself. Its own hedge said as much: an
// `assert.Len(t, Zones(), 2)` justified by "two lists that both grew by mistake
// would still match each other", which fails on every legitimate addition and so
// trains the reader to update the number without looking.
//
// The invariant it named is real and worth having. Its observable form is a zone
// that has been declared and has never reported usage, which KbK can see directly
// because KbK is what receives the reports -- so it belongs in monitoring, where
// something can actually look at a cluster. The same test also asserted a single
// global set of exactly two, which is why noprod ended up holding prod's zones,
// borrowing prod's reporting credential, and needing its own zone made by hand.
func testZones() []Zone {
	return []Zone{
		{Name: "Kaiten", Slug: "kaiten", Type: productionZoneType, Description: "The matured-customer fleet"},
		{Name: "Demo", Slug: "demo", Type: productionZoneType, Description: "The evaluation fleet"},
	}
}

func TestParseZonesReadsAnInventory(t *testing.T) {
	t.Parallel()

	zones, err := ParseZones(`[
	  {"name":"Kaiten","slug":"kaiten","type":"production","description":"matured"},
	  {"name":"Noprod","slug":"kaiten-noprod","type":"development","description":"dogfooding"}
	]`)
	require.NoError(t, err)

	require.Len(t, zones, 2)
	assert.Equal(t, "kaiten", zones[0].Slug)
	assert.Equal(t, "kaiten-noprod", zones[1].Slug)
	assert.Equal(t, "development", zones[1].Type)
}

// An installation that receives usage from nobody is the correct state for a KbK
// before its first fleet exists. Refusing it would make the ordering impossible:
// the fleet cannot report until the KbK is bootstrapped.
func TestParseZonesAcceptsAnEmptyInventory(t *testing.T) {
	t.Parallel()

	for _, raw := range []string{"", "   ", "[]"} {
		zones, err := ParseZones(raw)
		require.NoError(t, err, "input %q", raw)
		assert.Empty(t, zones, "input %q", raw)
	}
}

// The one rule about the set still enforced in Go, because it is the only one true
// of every installation rather than of a particular estate. A `kbk` zone is a
// well-formed row that quietly describes the receiver as one of its own senders,
// and mints it a credential its own dogfooding switch is off for -- so Core would
// accept it and nothing downstream would complain.
func TestParseZonesRefusesKbKAsAFleet(t *testing.T) {
	t.Parallel()

	_, err := ParseZones(`[{"name":"KbK","slug":"kbk","type":"production","description":"the receiver"}]`)

	require.Error(t, err)
	assert.Contains(t, err.Error(), "report TO")
}

func TestParseZonesRejectsMalformedInventories(t *testing.T) {
	t.Parallel()

	for name, raw := range map[string]string{
		"not json":         `{`,
		"missing slug":     `[{"name":"Kaiten","type":"production"}]`,
		"missing name":     `[{"slug":"kaiten","type":"production"}]`,
		"missing type":     `[{"name":"Kaiten","slug":"kaiten"}]`,
		"duplicate slug":   `[{"name":"A","slug":"kaiten","type":"production"},{"name":"B","slug":"kaiten","type":"production"}]`,
		"kbk among others": `[{"name":"A","slug":"a","type":"production"},{"name":"KbK","slug":"kbk","type":"production"}]`,
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()

			_, err := ParseZones(raw)
			assert.Error(t, err)
		})
	}
}

// Plan & usage is sold on the kaiten fleet and nowhere else, so its credential is
// the only one that mints customer sessions: demo evaluates, and a kst_ minted
// there could read and cancel any Kaiten customer's subscription. Which fleet that
// is now comes with the inventory, so what is pinned here is that the flag is read
// from it, and that a fleet which does not say so does not get one.
func TestParseZonesReadsWhichFleetMintsCustomerSessions(t *testing.T) {
	t.Parallel()

	zones, err := ParseZones(`[
		{"name":"Kaiten","slug":"kaiten","type":"production","customerSessions":true},
		{"name":"Demo","slug":"demo","type":"production"}
	]`)
	require.NoError(t, err)
	require.Len(t, zones, 2)
	assert.True(t, zones[0].CustomerSessions, "kaiten declares it")
	assert.False(t, zones[1].CustomerSessions, "demo does not, so it gets none")
}
