package seed_test

import (
	"context"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	sdk "github.com/kaitencloud/sdk-go"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/demo/demolicense"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
)

const (
	baseLicense  = "11111111-1111-4111-8111-111111111111"
	demoLicense  = "22222222-2222-4222-8222-222222222222"
	otherLicense = "33333333-3333-4333-8333-333333333333"

	dataRemoved = `{"is_demo":true,"seeded":false,"seeding":false,"resettable":true,"data_removed":true}`
)

// controlPlane holds the one instance the organization is, and every licence it
// was put on.
type controlPlane struct {
	t       *testing.T
	license string
	moves   []string
	reads   int
	down    error
	// onUpdate runs before an update is made.
	onUpdate func()
	changed  int
	metadata map[string]any
}

func (c *controlPlane) Get(_ context.Context, slug string) (sdk.Instance, error) {
	require.Equal(c.t, externalid.DeriveOrganizationID("org_demo").String(), slug)
	c.reads++
	return sdk.Instance{Slug: &slug, LicenseId: c.license, Name: "Acme Demo", Metadata: &c.metadata}, c.down
}

func (c *controlPlane) Update(_ context.Context, slug string, in sdk.InstanceInput) error {
	require.Equal(c.t, externalid.DeriveOrganizationID("org_demo").String(), slug)
	require.Equal(c.t, "Acme Demo", in.Name, "the instance is replaced whole")
	if c.onUpdate != nil {
		c.onUpdate()
	}
	if c.down != nil {
		return c.down
	}
	c.license = in.LicenseID
	c.moves = append(c.moves, in.LicenseID)
	return nil
}

// newLicensedModule is a module whose deployment names the two licences, over an
// organization on license.
func newLicensedModule(t *testing.T, license string) (*module, *controlPlane) {
	m := newModule(t)
	plane := &controlPlane{t: t, license: license}
	m.license = demolicense.New(plane, demolicense.Licenses{Base: baseLicense, Demo: demoLicense}, func(org uuid.UUID) {
		require.Equal(t, externalid.DeriveOrganizationID("org_demo"), org)
		plane.changed++
	})
	return m, plane
}

// laterCheck makes the last check an old one.
func (m *module) laterCheck() {
	m.t.Helper()
	row := m.table.Row("org_demo")
	entities := string(row.Entities)
	at := strings.Index(entities, `"CheckedAt":"`)
	require.Positive(m.t, at, entities)
	at += len(`"CheckedAt":"`)
	end := at + strings.Index(entities[at:], `"`)
	row.Entities = []byte(entities[:at] + time.Now().Add(-time.Hour).UTC().Format(time.RFC3339Nano) + entities[end:])
	m.table.Put("org_demo", row)
}

func (m *module) lists() int {
	n := 0
	for _, call := range m.org.Calls() {
		if strings.HasPrefix(call, "GET /") && strings.Count(call, "/") == 1 {
			n++
		}
	}
	return n
}

func TestLicense_FollowsTheDemoData(t *testing.T) {
	m, plane := newLicensedModule(t, baseLicense)
	m.org.BillingOn()
	m.requireStatus(neverSeeded)

	m.start("seed")
	require.Equal(t, []string{demoLicense}, plane.moves)
	require.Equal(t, 1, plane.changed, "what was cached of the former licence is dropped before the first write")
	m.requireStatus(seeded)

	m.start("reset")
	require.Equal(t, []string{demoLicense, baseLicense}, plane.moves)
	m.requireStatus(neverSeeded)
}

func TestLicense_IsMovedBeforeAnythingIsCreated(t *testing.T) {
	m, plane := newLicensedModule(t, baseLicense)
	before := -1
	plane.onUpdate = func() { before = len(m.org.Calls()) }
	m.start("seed")
	require.Zero(t, before)
}

func TestLicense_GoesBackOnceDemoDataIsDeletedByHand(t *testing.T) {
	m, plane := newLicensedModule(t, baseLicense)
	m.start("seed")
	m.requireStatus(seeded)
	m.org.Delete("/customers/sakura-tokyo")
	m.requireStatus(seeded) // The last check is recent.
	require.Equal(t, demoLicense, plane.license)
	m.laterCheck()

	m.requireStatus(dataRemoved)
	require.Equal(t, baseLicense, plane.license)
	m.laterCheck()
	reads := m.lists()
	m.requireStatus(dataRemoved)
	require.Equal(t, reads, m.lists(), "there is nothing left to look for")

	// Seeding again clears what is left and restores both.
	m.start("seed")
	require.Equal(t, demoLicense, plane.license)
	m.requireStatus(seeded)
	require.Contains(t, m.org.Holds(), "/customers/sakura-tokyo")
}

// The control plane refuses a decrement that leaves a counter above its limit.
func TestLicense_AResetAfterADeletionRunsOnTheDemoLicence(t *testing.T) {
	m, plane := newLicensedModule(t, baseLicense)
	m.start("seed")
	m.org.Delete("/customers/sakura-tokyo")
	m.requireStatus(dataRemoved)

	plane.moves = nil
	m.start("reset")
	require.Equal(t, []string{demoLicense, baseLicense}, plane.moves)
	m.requireStatus(neverSeeded)
	assert.Empty(t, m.org.Holds())
}

func TestLicense_IsCheckedOnceInAWhile(t *testing.T) {
	m, _ := newLicensedModule(t, baseLicense)
	m.start("seed")
	before := m.lists()
	for range 5 {
		m.requireStatus(seeded)
	}
	once := m.lists() - before
	require.Positive(t, once)
	require.LessOrEqual(t, once, 11, "one list per kind")

	m.laterCheck()
	m.requireStatus(seeded)
	require.Equal(t, before+2*once, m.lists())
}

func TestLicense_OfAnUpgradedOrganizationIsNeverTouched(t *testing.T) {
	m, plane := newLicensedModule(t, otherLicense)
	m.start("seed")
	m.org.Delete("/customers/sakura-tokyo")
	m.requireStatus(seeded)
	m.start("reset")
	require.Empty(t, plane.moves)
	require.Equal(t, otherLicense, plane.license)
}

func TestLicense_AFailedSeed(t *testing.T) {
	t.Run("keeps the demo licence with what it created", func(t *testing.T) {
		m, plane := newLicensedModule(t, baseLicense)
		m.org.Refuse("POST /customers sakura-tokyo", http.StatusForbidden)
		m.start("seed")
		m.requireStatus(failed("seed", "forbidden", "true"))
		require.Equal(t, demoLicense, plane.license)

		// It loses it with them, with nothing more to say than the failure.
		held := m.org.Holds()
		at := slices.IndexFunc(held, func(path string) bool { return strings.HasPrefix(path, "/components/") })
		m.org.Delete(held[at])
		m.laterCheck()
		m.requireStatus(failed("seed", "forbidden", "true"))
		require.Equal(t, baseLicense, plane.license)

		m.org.Accept()
		m.start("seed")
		m.requireStatus(seeded)
		require.Equal(t, demoLicense, plane.license)
	})
	t.Run("that created nothing gives it back", func(t *testing.T) {
		m, plane := newLicensedModule(t, baseLicense)
		m.org.Refuse("POST /service-accounts ops-team", http.StatusServiceUnavailable)
		m.start("seed")
		require.Equal(t, demoLicense, plane.license)
		m.requireStatus(failed("seed", "unavailable", "false"))
		require.Equal(t, baseLicense, plane.license)
	})
}

// A reset that stopped halfway removed part of the data itself: that is no
// deletion to tell of.
func TestLicense_AFailedResetIsNotADeletion(t *testing.T) {
	m, plane := newLicensedModule(t, baseLicense)
	m.start("seed")
	m.org.Refuse("DELETE /customers/sakura-tokyo", http.StatusUnauthorized)
	m.start("reset")
	m.requireStatus(failed("reset", "session_expired", "true"))
	require.Equal(t, baseLicense, plane.license, "and there is no whole dataset to hold the demo licence for")

	m.org.Accept()
	m.start("reset")
	m.requireStatus(neverSeeded)
	require.Equal(t, baseLicense, plane.license)
}

func TestLicense_TheControlPlaneIsDown(t *testing.T) {
	refusal := &sdk.Error{StatusCode: http.StatusForbidden, Code: "Scope.Missing"}
	t.Run("a seed says so and writes nothing", func(t *testing.T) {
		m, plane := newLicensedModule(t, baseLicense)
		plane.down = refusal
		m.start("seed")
		m.requireStatus(failed("seed", "unavailable", "false"))
		assert.Empty(t, m.org.Holds())
	})
	t.Run("a check leaves everything for the next one", func(t *testing.T) {
		m, plane := newLicensedModule(t, baseLicense)
		m.start("seed")
		m.org.Delete("/customers/sakura-tokyo")
		plane.onUpdate = func() { plane.down = refusal }
		m.requireStatus(seeded)
		require.Equal(t, demoLicense, plane.license)

		plane.onUpdate, plane.down = nil, nil
		m.laterCheck()
		m.requireStatus(dataRemoved)
		require.Equal(t, baseLicense, plane.license)
	})
	t.Run("a reset is to run again, with nothing left to remove", func(t *testing.T) {
		m, plane := newLicensedModule(t, baseLicense)
		m.start("seed")
		plane.onUpdate = func() { plane.down = refusal }
		m.start("reset")
		assert.Empty(t, m.org.Holds())
		plane.onUpdate, plane.down = nil, nil
		m.requireStatus(failed("reset", "unavailable", "true"))
		m.start("reset")
		m.requireStatus(neverSeeded)
		require.Equal(t, baseLicense, plane.license)
	})
}

// What the caller may not read says nothing about what exists.
func TestLicense_AnUnreadableListChangesNothing(t *testing.T) {
	m, plane := newLicensedModule(t, baseLicense)
	m.start("seed")
	m.org.Delete("/customers/sakura-tokyo")
	m.org.Refuse("GET /customers", http.StatusForbidden)
	m.requireStatus(seeded)
	require.Equal(t, demoLicense, plane.license)
}

// No seed starts between the two halves of a withdrawal: the licence it needs
// would be taken away under it.
func TestLicense_NoRunStartsDuringAWithdrawal(t *testing.T) {
	m, plane := newLicensedModule(t, baseLicense)
	m.start("seed")
	m.org.Delete("/customers/sakura-tokyo")
	refusedMeanwhile := false
	plane.onUpdate = func() {
		plane.onUpdate = nil
		m.refused("seed", http.StatusConflict, "Demo.SeedAlreadyRunning")
		m.requireStatus(dataRemoved)
		refusedMeanwhile = true
	}
	m.requireStatus(dataRemoved)
	require.True(t, refusedMeanwhile)
}

func TestLicense_NotConfigured(t *testing.T) {
	m := newModule(t)
	m.start("seed")
	m.org.Delete("/customers/sakura-tokyo")
	calls := len(m.org.Calls())
	row := m.table.Row("org_demo")
	m.requireStatus(seeded)
	require.Len(t, m.org.Calls(), calls, "the status reads the record and nothing else")
	require.Equal(t, row, m.table.Row("org_demo"))
}

// The first opening of a demo organization that its customer asked for is told
// to seed, until a run has started. Nobody is told to seed one made by hand.
func TestSeedOnOpen(t *testing.T) {
	const seedOnOpen = `{"is_demo":true,"seeded":false,"seeding":false,"resettable":false,"seed_on_open":true}`
	askedFor := map[string]any{"demo": true, "demoActivatedFrom": "instance-1"}

	t.Run("once, whatever comes of it", func(t *testing.T) {
		m, plane := newLicensedModule(t, baseLicense)
		plane.metadata = askedFor
		m.requireStatus(seedOnOpen)

		m.scopes = []string{"read:*"}
		m.refused("seed", http.StatusForbidden, "Demo.SeedForbidden")
		m.requireStatus(seedOnOpen) // For the next person, who may be able to.

		m.scopes = []string{"write:*"}
		m.org.Refuse("POST /customers sakura-tokyo", http.StatusForbidden)
		m.start("seed")
		m.requireStatus(failed("seed", "forbidden", "true"))
		m.org.Accept()
		m.start("reset")
		m.requireStatus(neverSeeded)
	})
	t.Run("not when made by hand, nor when it cannot be told", func(t *testing.T) {
		m, plane := newLicensedModule(t, baseLicense)
		plane.metadata = map[string]any{"demo": true}
		m.requireStatus(neverSeeded)
		plane.metadata, plane.down = askedFor, &sdk.Error{StatusCode: http.StatusBadGateway}
		m.requireStatus(neverSeeded)
	})
}
