package seed

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"testing"

	sdk "github.com/kaitencloud/sdk-go"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// existing lists what the organization holds, but for the service accounts,
// which no Reset removes, and what an archive leaves: an archived field.
func (f *fakeKaiten) existing() []string {
	var held []string
	for path := range f.plain {
		held = append(held, path)
	}
	for slug := range f.entitlements {
		held = append(held, "/entitlements/"+slug)
	}
	for slug := range f.flags {
		held = append(held, "/feature-flags/"+slug)
	}
	for _, versions := range f.families {
		for _, version := range versions {
			held = append(held, "/licenses/"+version.Slug)
		}
	}
	for slug := range f.addons {
		held = append(held, "/addons/"+slug)
	}
	for id := range f.vouchers {
		held = append(held, "/vouchers/"+id)
	}
	for _, field := range f.fields {
		if !field.Archived {
			held = append(held, "/metadata-fields/"+field.ID)
		}
	}
	slices.Sort(held)
	return held
}

// recorded lists entities in existing's terms.
func recorded(entities Entities) []string {
	var listed []string
	for path, refs := range map[string][]string{
		"/entitlement-groups/": entities.EntitlementGroupSlugs,
		"/entitlements/":       entities.EntitlementSlugs,
		"/licenses/":           entities.LicenseSlugs,
		"/deployment-zones/":   entities.DeploymentZoneSlugs,
		"/components/":         entities.ComponentSlugs,
		"/releases/":           entities.ReleaseSlugs,
		"/metadata-fields/":    entities.MetadataFieldIDs,
		"/customers/":          entities.CustomerSlugs,
		"/instances/":          entities.InstanceSlugs,
		"/feature-flags/":      entities.FeatureFlagSlugs,
		"/addons/":             entities.AddonSlugs,
		"/vouchers/":           entities.VoucherIDs,
	} {
		for _, ref := range refs {
			listed = append(listed, path+ref)
		}
	}
	slices.Sort(listed)
	return listed
}

// keep is a Record that keeps the last list in place.
func keep(entities *Entities) Record {
	return func(_ context.Context, latest Entities) error {
		*entities = latest
		return nil
	}
}

// TestReseed_RecordsWhatSeedAnswers holds the record made along the way to the
// list Seed answers at the end, order included: Reset walks some of the lists
// backward.
func TestReseed_RecordsWhatSeedAnswers(t *testing.T) {
	fake := newFakeKaiten(t)
	fake.billingOn()
	server := fake.server()
	t.Cleanup(server.Close)
	core, _ := withInProcessShapes(t, fake, newSDKClient(t, server.URL))

	var kept Entities
	entities, err := Reseed(callerContext(), core, Entities{}, keep(&kept))
	require.NoError(t, err)

	kept.ServiceAccountSlug = entities.ServiceAccountSlug // never removed, so not recorded on the way
	assert.Equal(t, entities, kept)
	assert.Equal(t, fake.existing(), recorded(kept))
}

// TestReseed_AfterAFailureAtEachStage stops a seed at every stage it has. What
// it recorded is what exists, no less and no more, so a Reset empties the
// organization, and another Reseed completes.
func TestReseed_AfterAFailureAtEachStage(t *testing.T) {
	// Not in parallel: closing one test server closes the idle connections of
	// the transport they all share.
	for _, call := range []string{
		"POST /entitlement-groups delivery",
		"POST /entitlements monthly-orders",
		"POST /licenses premium",
		"POST /licenses premium-v2",
		"POST /licenses/premium/entitlements",
		"POST /licenses/premium/prices",
		"PATCH /license-families/premium",
		"POST /addons extra-delivery-drivers",
		"POST /addons/extra-delivery-drivers/entitlements",
		"POST /components api-2026-7-0",
		"POST /releases r-2026-7-0",
		"POST /metadata-fields betaAccess",
		"POST /deployment-zones " + zoneSlugSakuraDedicated,
		"POST /customers sakura-tokyo",
		"POST /instances sakura-tokyo-demo",
		"POST /instances/sakura-tokyo-prod/entitlements/menu-items/usage",
		"POST /feature-flags delivery-tracking-enabled",
		"POST /vouchers PEAK-SEASON",
		"POST /service-accounts sdk",
	} {
		t.Run(call, func(t *testing.T) {
			fake := newFakeKaiten(t)
			fake.billingOn()
			fake.fail[call] = http.StatusUnprocessableEntity
			server := fake.server()
			t.Cleanup(server.Close)
			client := newSDKClient(t, server.URL)

			var kept Entities
			_, err := Reseed(callerContext(), client, Entities{}, keep(&kept))
			require.Error(t, err)
			require.Contains(t, fake.calls, call, "the seed got to the stage")
			require.Equal(t, fake.existing(), recorded(kept))

			fake.fail = map[string]int{}
			leftover := kept
			_, err = Reseed(callerContext(), client, leftover, keep(&kept))
			require.NoError(t, err)
			assert.Equal(t, fake.existing(), recorded(kept))
			assert.Subset(t, kept.CustomerSlugs, customerSlugs())
			assert.ElementsMatch(t, instanceSlugs(), kept.InstanceSlugs)

			require.NoError(t, Reset(callerContext(), client, kept))
			assert.Empty(t, fake.existing())
		})
	}
}

// TestReset_RemovesWhatAFailedSeedLeft is the other way out: Reset, as the
// caller, of a list that stops halfway.
func TestReset_RemovesWhatAFailedSeedLeft(t *testing.T) {
	fake := newFakeKaiten(t)
	fake.billingOn()
	fake.fail["POST /instances sakura-tokyo-demo"] = http.StatusUnprocessableEntity
	server := fake.server()
	t.Cleanup(server.Close)
	client := newSDKClient(t, server.URL)

	var kept Entities
	_, err := Reseed(callerContext(), client, Entities{}, keep(&kept))
	require.Error(t, err)
	require.NotEmpty(t, fake.existing())
	fake.calls, fake.bearers, fake.bodies = nil, nil, nil

	require.NoError(t, Reset(callerContext(), client, kept))
	assert.Empty(t, fake.existing())
	for i, call := range fake.calls {
		assert.Equalf(t, callerBearer, fake.bearers[i], "%s is made as the caller", call)
	}
}

// TestReseed_KeepsACreationWhoseAnswerWasLost: a server error does not say the
// customer was not created, and it was.
func TestReseed_KeepsACreationWhoseAnswerWasLost(t *testing.T) {
	fake := newFakeKaiten(t)
	fake.lost["POST /customers sakura-tokyo"] = true
	server := fake.server()
	t.Cleanup(server.Close)
	client := newSDKClient(t, server.URL)

	var kept Entities
	_, err := Reseed(callerContext(), client, Entities{}, keep(&kept))
	require.Error(t, err)
	assert.Equal(t, []string{"sakura-tokyo"}, kept.CustomerSlugs)

	fake.lost = map[string]bool{}
	_, err = Reseed(callerContext(), client, kept, keep(&kept))
	require.NoError(t, err)
}

// TestReseed_LeavesWhatTheOrganizationHadAlone: a slug the organization uses
// itself fails the seed, and is not taken for the demo's afterwards.
func TestReseed_LeavesWhatTheOrganizationHadAlone(t *testing.T) {
	fake := newFakeKaiten(t)
	fake.plain["/customers/sakura-tokyo"] = true
	server := fake.server()
	t.Cleanup(server.Close)
	client := newSDKClient(t, server.URL)

	var kept Entities
	_, err := Reseed(callerContext(), client, Entities{}, keep(&kept))
	status, _ := Answer(err)
	require.Equal(t, http.StatusConflict, status)
	assert.Empty(t, kept.CustomerSlugs)

	require.NoError(t, Reset(callerContext(), client, kept))
	assert.Equal(t, []string{"/customers/sakura-tokyo"}, fake.existing())
}

// TestReseed_RemovesTheLeftoverAsOpsTeam pins who removes what an unfinished
// seed left, and that it is gone from the record before anything is created.
func TestReseed_RemovesTheLeftoverAsOpsTeam(t *testing.T) {
	fake := newFakeKaiten(t)
	fake.plain["/customers/sakura-tokyo"] = true
	fake.fail["POST /entitlement-groups delivery"] = http.StatusUnprocessableEntity
	server := fake.server()
	t.Cleanup(server.Close)

	leftover := Entities{CustomerSlugs: []string{"sakura-tokyo"}, VoucherIDs: []string{"gone"}}
	kept := leftover
	_, err := Reseed(callerContext(), newSDKClient(t, server.URL), leftover, keep(&kept))
	require.Error(t, err)

	removal := indexOf(t, fake.calls, "DELETE /customers/sakura-tokyo")
	opsTeam := fake.active("ops-team")
	require.Len(t, opsTeam, 1)
	assert.Equal(t, "Bearer "+opsTeam[0].Secret, fake.bearers[removal])
	assert.Contains(t, opsTeam[0].Scopes, "write:vouchers", "the leftover holds a voucher, though billing is off now")
	assert.Empty(t, recorded(kept))
}

// TestReseed_KeepsTheLeftoverWhenItsRemovalFails: nothing is created, and the
// next run starts from the same list.
func TestReseed_KeepsTheLeftoverWhenItsRemovalFails(t *testing.T) {
	fake := newFakeKaiten(t)
	fake.fail["DELETE /customers/sakura-tokyo"] = http.StatusConflict
	server := fake.server()
	t.Cleanup(server.Close)

	leftover := Entities{CustomerSlugs: []string{"sakura-tokyo"}}
	kept := leftover
	_, err := Reseed(callerContext(), newSDKClient(t, server.URL), leftover, keep(&kept))
	require.ErrorContains(t, err, "remove what an unfinished run left")
	assert.Equal(t, leftover, kept)
	assert.Empty(t, fake.callsWith("POST /entitlement-groups"))
}

// TestRecording_CreatesNothingItCannotRecord is what stops a run that lost its
// lease: the record is refused before the creation is made.
func TestRecording_CreatesNothingItCannotRecord(t *testing.T) {
	refusal := errors.New("the row belongs to another run")
	core := recording(Core{
		CreateCustomer: func(context.Context, sdk.CustomerInput) (sdk.Customer, error) {
			t.Error("created without a record")
			return sdk.Customer{}, nil
		},
	}, func(context.Context, Entities) error { return refusal })

	_, err := core.CreateCustomer(t.Context(), sdk.CustomerInput{Slug: new("sakura-tokyo")})
	require.ErrorIs(t, err, refusal)
}

// TestRecording_KeepsAPortsMissingOperationsMissing: Seed reads a nil operation
// as one the port cannot do.
func TestRecording_KeepsAPortsMissingOperationsMissing(t *testing.T) {
	core := recording(Core{}, keep(new(Entities)))
	assert.Nil(t, core.CreateShapedEntitlement)
	assert.Nil(t, core.UpdateShapedEntitlement)
	assert.Nil(t, core.UpdateLicenseEntitlementNotes)
	assert.Nil(t, core.ReportResourceUsage)
}

func TestMissingScope(t *testing.T) {
	everything := append(slices.Clone(opsTeamAccount.Token.Scopes), opsTeamBillingScopes...)
	holding := func(scopes []string) func(string) bool {
		return func(required string) bool { return slices.Contains(scopes, required) }
	}
	without := func(dropped string) func(string) bool {
		return func(required string) bool { return required != dropped && slices.Contains(everything, required) }
	}
	port := func(billing bool) Core {
		return Core{BillingCapabilities: func(context.Context) (sdk.BillingCapabilities, error) {
			if !billing {
				return sdk.BillingCapabilities{}, apierrors.NotFound("NOT_FOUND", "no such route")
			}
			return sdk.BillingCapabilities{Enabled: true}, nil
		}}
	}
	sold := Entities{AddonSlugs: []string{"extra-delivery-drivers"}}

	assert.Empty(t, MissingScope(t.Context(), port(true), Entities{}, holding(everything)))
	assert.Equal(t, "write:instances", MissingScope(t.Context(), port(true), Entities{}, holding(nil)))
	assert.Equal(t, "write:tokens", MissingScope(t.Context(), port(false), Entities{}, without("write:tokens")))
	assert.Equal(t, "write:vouchers", MissingScope(t.Context(), port(true), Entities{}, without("write:vouchers")))
	assert.Empty(t, MissingScope(t.Context(), port(false), Entities{}, without("write:vouchers")), "billing is off")
	assert.Equal(t, "write:addons", MissingScope(t.Context(), port(false), sold, without("write:addons")), "an add-on is left to remove")

	assert.Empty(t, MissingResetScope(Entities{}, without("write:tokens")), "a reset mints no token")
	assert.Empty(t, MissingResetScope(Entities{}, without("write:addons")))
	assert.Equal(t, "write:addons", MissingResetScope(sold, without("write:addons")))
	assert.Equal(t, "write:customers", MissingResetScope(Entities{}, without("write:customers")))
}
