// Appendix A of the billing specification is the normative list of the error
// codes the billing routes answer: "a code listed here that the API never
// answers is a defect of the code, not of this appendix". This file checks the
// code against that list, statically, so a refusal cannot be renamed, dropped
// or retired back into the API without a test saying so.
//
// What the code answers is read by internal/errorcodes, the package that also
// writes app/error-codes.json for the console's tests.
package architecture_test

import (
	_ "embed"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"testing"

	"github.com/kaitencloud/kaiten/api/internal/errorcodes"
)

// appendixA is Appendix A as data: one "<status> <code> [tag]" line per code
// of A.1 and A.2, then one "retired <code>" line per code of A.4. Regenerate it
// from the specification when Appendix A changes; it is the list, not a copy
// of what the code does.
//
//go:embed testdata/appendix_a.txt
var appendixA string

// knownGaps are the places where the code and Appendix A disagree and the
// disagreement is known. Each is a code, with what is wrong. The tests below
// stay green on these and fail on any other, so a new gap cannot slip in under
// them; and fail when a gap listed here is gone, so the list cannot go stale.
// testdata/appendix_a.txt mirrors the specification and is not edited to hide
// one.
var knownGaps = map[string]struct {
	kind   gapKind
	reason string
}{
	"CreateVoucher.UnsupportedType":       {retiredStillAnswered, "vouchers/catalogue/draft.go rejects an unsupported voucher type with it"},
	"UpdateVoucher.UnsupportedType":       {retiredStillAnswered, "vouchers/catalogue/draft.go rejects an unsupported voucher type with it"},
	"ConfirmCheckoutSession.NotFound":     {retiredStillAnswered, "by mirror only: confirmcheckoutsession renames the .NotFound of SubscribeInstance, CreateCustomer and CreateInstance under its own name (the mirror lists every code of the Core route, so this one may be unreachable through the handler)"},
	"CreateAddonPrice.OverageUnreachable": {listedNeverAnswered, "only prices.Meters answers it, for the licence price routes; CreateAddonPrice never calls it"},
}

// gapKind is which way the code and Appendix A disagree.
type gapKind string

const (
	listedNeverAnswered  gapKind = "is listed by Appendix A, and no production code answers it"
	retiredStillAnswered gapKind = "is retired by Appendix A (A.4) and still answered"
)

var (
	inventoryOnce sync.Once
	inventory     *errorcodes.Inventory
	catalog       *errorcodes.Catalog
	catalogErr    error
)

// answeredCodes reads the module once for the tests of this file.
func answeredCodes(t *testing.T) (*errorcodes.Inventory, *errorcodes.Catalog) {
	t.Helper()
	pkgs := loadModule(t)
	inventoryOnce.Do(func() {
		inventory = errorcodes.Read(pkgs)
		catalog, catalogErr = inventory.Catalog()
	})
	if catalogErr != nil {
		t.Fatalf("the inventory of the codes the API answers is inconsistent:\n%v", catalogErr)
	}
	return inventory, catalog
}

var appendixCodePattern = regexp.MustCompile(`^[A-Z][A-Za-z0-9]*\.[A-Z][A-Za-z0-9]*$`)

type appendixCode struct {
	status int
	code   string
	tag    string
}

func parseAppendixA(t *testing.T) (codes []appendixCode, retired []string) {
	t.Helper()
	for i, line := range strings.Split(appendixA, "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		fields := strings.Fields(line)
		if fields[0] == "retired" {
			retired = append(retired, fields[1])
			continue
		}
		status, err := strconv.Atoi(fields[0])
		if err != nil || len(fields) < 2 || !appendixCodePattern.MatchString(fields[1]) {
			t.Fatalf("testdata/appendix_a.txt:%d: %q is not \"<status> <code> [tag]\"", i+1, line)
		}
		c := appendixCode{status: status, code: fields[1]}
		if len(fields) > 2 {
			c.tag = fields[2]
		}
		codes = append(codes, c)
	}
	return codes, retired
}

func TestAppendixACodesAreAnswered(t *testing.T) {
	codes, retired := parseAppendixA(t)
	_, catalog := answeredCodes(t)

	var missing []string
	for _, c := range codes {
		if c.tag == "V2" {
			continue
		}
		if _, ok := catalog.Lookup(c.code); !ok {
			missing = append(missing, c.code)
		}
	}
	checkGaps(t, listedNeverAnswered, missing)

	declared := map[string]bool{}
	for _, c := range codes {
		declared[c.code] = true
	}
	var stillAnswered []string
	for _, code := range retired {
		if declared[code] {
			continue // retired for one condition only, still answered for another
		}
		if _, ok := catalog.Lookup(code); ok {
			stillAnswered = append(stillAnswered, code)
		}
	}
	checkGaps(t, retiredStillAnswered, stillAnswered)
}

func TestAppendixACodesAnswerTheirStatus(t *testing.T) {
	codes, _ := parseAppendixA(t)
	_, catalog := answeredCodes(t)
	for _, c := range codes {
		if got, ok := catalog.Lookup(c.code); ok && got.Status != c.status {
			t.Errorf("%s answers %d; Appendix A says %d", c.code, got.Status, c.status)
		}
	}
}

// TestAppendixAKnownGapsAreCurrent keeps knownGaps honest: each entry must
// still be a code Appendix A lists or retires.
func TestAppendixAKnownGapsAreCurrent(t *testing.T) {
	codes, retired := parseAppendixA(t)
	mentioned := map[string]bool{}
	for _, c := range codes {
		mentioned[c.code] = true
	}
	for _, code := range retired {
		mentioned[code] = true
	}
	for code := range knownGaps {
		if !mentioned[code] {
			t.Errorf("knownGaps lists %s, which Appendix A no longer mentions: drop the entry", code)
		}
	}
}

// checkGaps fails the test for each code that is not a known gap of this kind,
// and for each known gap of this kind that is gone.
func checkGaps(t *testing.T, kind gapKind, found []string) {
	t.Helper()
	sort.Strings(found)
	seen := map[string]bool{}
	for _, code := range found {
		seen[code] = true
		if gap, known := knownGaps[code]; known && gap.kind == kind {
			t.Logf("known gap: %s %s (%s)", code, kind, gap.reason)
			continue
		}
		t.Errorf("%s %s", code, kind)
	}
	for code, gap := range knownGaps {
		if gap.kind == kind && !seen[code] {
			t.Errorf("%s is listed in knownGaps (%s) and no longer disagrees with Appendix A: drop the entry", code, gap.reason)
		}
	}
}
