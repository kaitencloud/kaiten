// The list of problem codes the API answers is read from the source by
// internal/errorcodes and published as app/error-codes.json, which the
// console's tests are checked against. A static reading can miss a code it
// cannot follow; these tests make that visible instead of leaving a hole in
// the list.
package architecture_test

import (
	"path"
	"strings"
	"testing"
)

// unfollowedCodeSites are the places the reading cannot follow, by file, with
// why that is harmless. Anything else it cannot follow fails the test: either
// teach internal/errorcodes the new shape, or write the code in one it reads
// (a constant, a concatenation of constants, a parameter completed by callers
// that pass constants).
var unfollowedCodeSites = map[string]string{
	"internal/modules/publicsdk/createsessioncheckout/handler.go": "userFacingQuota hands on a refusal's own code; the code, operation+\".QuotaExceeded\", is read where it is made",
}

func TestErrorCodeInventoryFollowsEveryCode(t *testing.T) {
	inv, _ := answeredCodes(t)
	for _, u := range inv.Unresolved() {
		file, _, _ := strings.Cut(u.Site, ":")
		if _, known := unfollowedCodeSites[file]; known {
			continue
		}
		t.Errorf("%s: the inventory of answered codes cannot follow this (%s): %s", u.Site, u.Kind, u.Detail)
	}
	for file := range unfollowedCodeSites {
		found := false
		for _, u := range inv.Unresolved() {
			if strings.HasPrefix(u.Site, file+":") {
				found = true
			}
		}
		if !found {
			t.Errorf("%s is listed in unfollowedCodeSites and the inventory follows it now: drop the entry", path.Clean(file))
		}
	}
}

// TestErrorCodeCatalogKnownCodes pins a few codes of each way the inventory
// reads one, so a change to how it reads them shows up here before it shows up
// as a diff of app/error-codes.json.
func TestErrorCodeCatalogKnownCodes(t *testing.T) {
	_, catalog := answeredCodes(t)
	for _, want := range []struct {
		code    string
		status  int
		retry   int
		runtime bool
	}{
		{code: "AckHandoff.NotFound", status: 404},                                       // a constructor and a constant
		{code: "AttachInstanceAddon.BoundaryPending", status: 409, retry: 60},            // a literal Retry-After
		{code: "ConfirmCheckoutSession.ProviderUnavailable", status: 503, runtime: true}, // a computed Retry-After
		{code: "CreateSessionPaymentMethodSession.CurrencyRequired", status: 422},        // a session mirror (sessions.Rename)
		{code: "ValidateVoucher.RateLimited", status: 429, runtime: true},                // TooManyRequests
		{code: "ArchiveAddon.NotPublished", status: 409},                                 // a code named in a struct field
		{code: "CreateLicensePrice.OverageUnreachable", status: 422},                     // a helper completed by its callers
		{code: "CreateVoucher.UnsupportedType", status: 422},                             // a table of reasons, one closure for many routes
	} {
		got, ok := catalog.Lookup(want.code)
		if !ok {
			t.Errorf("%s is not in the catalog", want.code)
			continue
		}
		if got.Status != want.status || got.RetryAfterSeconds != want.retry || got.RetryAfterComputed != want.runtime {
			t.Errorf("%s = status %d, Retry-After %ds (computed %v); want %d, %ds (computed %v)",
				want.code, got.Status, got.RetryAfterSeconds, got.RetryAfterComputed, want.status, want.retry, want.runtime)
		}
	}
	for _, generic := range []struct {
		code   string
		status int
	}{{"NOT_FOUND", 404}, {"VALIDATION", 400}, {"VALIDATION_FAILED", 400}, {"MetadataField.SchemaShape.Empty", 422}} {
		got, ok := catalog.Lookup(generic.code)
		if !ok || got.Status != generic.status {
			t.Errorf("%s = %+v (found %v); want status %d among the generic codes", generic.code, got, ok, generic.status)
		}
	}
}
