package updatelicenseentitlementnotes

import (
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/modules/entitlements/licenseview"
	entitlementsschema "github.com/kaitencloud/kaiten/api/internal/modules/entitlements/schema"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/schema"
	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	"github.com/kaitencloud/kaiten/api/internal/shared/aiusage"
	"github.com/kaitencloud/kaiten/api/internal/shared/aiusage/aitest"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

func TestResolve_RefusesEveryUnknownEntitlementAtOnce(t *testing.T) {
	bySlug := map[string]*licenseview.Entitlement{
		"seats": {ID: uuid.New(), Slug: "seats", Type: entitlementsschema.Number},
	}

	_, err := resolve(t.Context(), aiusage.Policy{}, []schema.LicenseEntitlementNoteEntry{
		{EntitlementSlug: "nope"},
		{EntitlementSlug: "seats"},
		{EntitlementSlug: "gone\x00"},
	}, bySlug)

	appErr := appError(t, err)
	require.True(t, kaitenerrors.IsNotFound(err))
	require.Equal(t, "UpdateLicenseEntitlementNotes.EntitlementNotFound", appErr.Code)
	require.Len(t, appErr.Errors, 2)
	require.Equal(t, "body.entries[0].entitlementSlug", appErr.Errors[0].Location)
	require.Equal(t, "nope", appErr.Errors[0].Value)
	require.Equal(t, "body.entries[2].entitlementSlug", appErr.Errors[1].Location)
}

func TestResolve_PairsEachEntryWithItsEntitlementAndPlace(t *testing.T) {
	seats := &licenseview.Entitlement{ID: uuid.New(), Slug: "seats", Type: entitlementsschema.Number}
	sso := &licenseview.Entitlement{ID: uuid.New(), Slug: "sso", Type: entitlementsschema.Boolean}

	out, err := resolve(t.Context(), aiusage.Policy{}, []schema.LicenseEntitlementNoteEntry{
		{EntitlementSlug: "sso", Note: "a"}, {EntitlementSlug: "seats"},
	}, map[string]*licenseview.Entitlement{"seats": seats, "sso": sso})

	require.NoError(t, err)
	require.Len(t, out, 2)
	require.Equal(t, 0, out[0].index)
	require.Same(t, sso, out[0].entitlement)
	require.Equal(t, "a", out[0].entry.Note)
	require.Equal(t, 1, out[1].index)
	require.Same(t, seats, out[1].entitlement)
}

// While AI is off, an AI credit entitlement is refused as the policy refuses
// it everywhere, naming nothing; with AI on it is a cell like any other.
func TestResolve_AnAICreditEntitlementFollowsThePolicy(t *testing.T) {
	bySlug := map[string]*licenseview.Entitlement{
		"credits": {ID: uuid.New(), Slug: "credits", Type: entitlementsschema.NumberAICredit},
	}
	entries := []schema.LicenseEntitlementNoteEntry{{EntitlementSlug: "credits", Note: "x"}}

	_, err := resolve(t.Context(), aiusage.Policy{}, entries, bySlug)
	require.Equal(t, "AIUsage.Disabled", kaitenerrors.GetCode(err))
	require.True(t, kaitenerrors.IsForbidden(err))
	require.Empty(t, appError(t, err).Errors)

	organizationID := uuid.New()
	on := aiusage.Policy{Flags: aitest.Flags(true)}
	ctx := principal.ContextWithPrincipal(t.Context(), &principal.Principal{OrganizationID: organizationID})
	ctx = on.Resolve(ctx, organizationID)
	out, err := resolve(ctx, on, entries, bySlug)
	require.NoError(t, err)
	require.Len(t, out, 1)
}
