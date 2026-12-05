// Package errorcodes reads the Go source of the API and lists the problem
// codes it can answer: the "UseCase.Reason" strings of the `code` member of an
// application/problem+json body, with the HTTP status each is answered with and
// the Retry-After some of them carry.
//
// The list is what the console's mocks and tests are checked against
// (app/error-codes.json, written by cmd/errorcodes), and what the billing
// specification's Appendix A is checked against
// (tests/architecture/appendix_a_codes_test.go). Both read the same
// inventory, so the two cannot disagree about what the API answers.
//
// The list is exact except for the session mirrors, where it is a superset: a
// session route lists every code of the Core route it mirrors, including the
// ones its handler converts before answering (see Inventory.Catalog).
//
// The reading is static and type-checked: it follows the apierrors
// constructors (NotFound, Conflict, Wrap, NewProblem, ...) and an
// &apierrors.Error literal to the code they are given, through the helpers
// that complete a code from a parameter (operation+".NotActive", a table of
// reasons, a closure shared by several use cases), through constants held in
// locals, range literals and struct fields, and through the session mirrors
// (sessions.Rename). What it cannot evaluate is reported by Inventory.Unresolved
// instead of being dropped silently.
package errorcodes

import (
	"fmt"
	"go/token"
	"go/types"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"

	"golang.org/x/tools/go/packages"
)

const (
	// ModulePath is the import path of the API module.
	ModulePath = "github.com/kaitencloud/kaiten/api"

	apierrorsPkg = ModulePath + "/pkg/apierrors"
	sessionsPkg  = ModulePath + "/internal/modules/publicsdk/sessions"
	kaitenHuma   = ModulePath + "/internal/infrastructure/http/huma"
)

var (
	// codePattern is the shape of a problem code: UseCase.Reason.
	codePattern = regexp.MustCompile(`^[A-Z][A-Za-z0-9]*\.[A-Z][A-Za-z0-9]*$`)
	// reasonPattern is the shape of the ".Reason" a helper appends to an
	// operation it does not know.
	reasonPattern = regexp.MustCompile(`^\.[A-Z][A-Za-z0-9]*$`)
)

// Inventory is what the production source can answer, as far as a static
// reading can tell. Build it with Read, list it with Catalog.
type Inventory struct {
	// full maps a code built from constants alone to the statuses it is
	// answered with (0: decided at run time) and where.
	full map[string]map[int][]string
	// renames are the prefix rewrites of the session mirrors
	// (sessions.Rename(err, core, operation)): from -> to.
	renames map[string]map[string]bool
	// renameSites lists each rewrite once, with where it is made.
	renameSites []rename
	// retries are the Retry-After each code is answered with, by code.
	retries map[string][]retry
	// generics are the constants given as a code that are not UseCase.Reason
	// (VALIDATION_FAILED, MetadataField.SchemaShape.Empty), by code.
	generics map[string]map[int][]string
	// unresolved are the places the reading could not follow.
	unresolved []Unresolved
}

// rename is one sessions.Rename: from.X becomes to.X.
type rename struct{ from, to, at string }

// Unresolved is a place where the source builds a code the reading could not
// evaluate, so the code may be missing from the inventory.
type Unresolved struct {
	// Site is "path/inside/the/module/file.go:line".
	Site string
	// Kind is "unevaluable" (a code expression that is neither a constant, a
	// concatenation of constants nor a parameter), "operation-at-runtime" (a
	// ".Reason" appended to an operation known only at run time, which no
	// caller completes) or "helper-without-caller" (a helper that builds a
	// code from a parameter and that no resolved call reaches: an interface
	// or function-value call, or dead code).
	Kind string
	// Detail says what was seen.
	Detail string
}

// Load type-checks the API module's production source (test files excluded:
// a code a test invents is not one the API answers). dir is any directory of
// the module.
func Load(dir string) ([]*packages.Package, error) {
	return load(dir, ModulePath+"/...")
}

// load is Load for any pattern.
func load(dir, pattern string) ([]*packages.Package, error) {
	cfg := &packages.Config{
		Mode: packages.NeedName | packages.NeedFiles | packages.NeedCompiledGoFiles |
			packages.NeedImports | packages.NeedTypes | packages.NeedTypesInfo | packages.NeedSyntax,
		Dir:   dir,
		Tests: false,
	}
	// A module that does not build would give an inventory that silently
	// misses the code it could not check: type-checking errors are errors.
	pkgs, err := packages.Load(cfg, pattern)
	if err != nil {
		return nil, fmt.Errorf("packages.Load(%q): %w", pattern, err)
	}
	if len(pkgs) == 0 {
		return nil, fmt.Errorf("packages.Load(%q) returned no packages", pattern)
	}
	var problems []string
	packages.Visit(pkgs, nil, func(pkg *packages.Package) {
		for _, e := range pkg.Errors {
			problems = append(problems, fmt.Sprintf("%s: %s", pkg.PkgPath, e))
		}
	})
	if len(problems) > 0 {
		sort.Strings(problems)
		return nil, fmt.Errorf("errors loading %s (fix the build first):\n%s", pattern, strings.Join(problems, "\n"))
	}
	return pkgs, nil
}

// Read builds the inventory of the code of pkgs, which must come from Load or
// from a packages.Load with the same mode.
func Read(pkgs []*packages.Package) *Inventory {
	b := &builder{
		inv: &Inventory{
			full:     map[string]map[int][]string{},
			renames:  map[string]map[string]bool{},
			retries:  map[string][]retry{},
			generics: map[string]map[int][]string{},
		},
		helpers:     map[types.Object][]helper{},
		fieldConsts: map[*types.Var][]string{},
		helperCalls: map[types.Object]int{},
	}
	b.collectFieldConsts(pkgs)
	walkAll := func(pass int) {
		for _, pkg := range pkgs {
			for _, file := range pkg.Syntax {
				b.walk(pkg, file, pass)
			}
		}
	}
	// The first pass reads the constructors and finds the helpers; the next
	// ones follow a code through helpers that hand it on, until none is new.
	// Their calls are read once the set is complete.
	walkAll(0)
	for range 8 {
		before := helperCount(b.helpers)
		walkAll(1)
		if helperCount(b.helpers) == before {
			break
		}
	}
	walkAll(2)
	b.reportOrphanHelpers()
	b.inv.sortUnresolved()
	return b.inv
}

// Unresolved lists what the reading could not follow, sorted by site.
func (inv *Inventory) Unresolved() []Unresolved { return inv.unresolved }

func (inv *Inventory) addFull(code string, status int, at string) {
	if inv.full[code] == nil {
		inv.full[code] = map[int][]string{}
	}
	if !slices.Contains(inv.full[code][status], at) {
		inv.full[code][status] = append(inv.full[code][status], at)
	}
}

func (inv *Inventory) addGeneric(code string, status int, at string) {
	if code == "" || strings.HasPrefix(code, ".") {
		// A helper completed with the empty operation of a system read: the
		// callers pass "" and the helper's guard never refuses it.
		return
	}
	if inv.generics[code] == nil {
		inv.generics[code] = map[int][]string{}
	}
	if !slices.Contains(inv.generics[code][status], at) {
		inv.generics[code][status] = append(inv.generics[code][status], at)
	}
}

func (inv *Inventory) addRetry(code string, r *retry) {
	if r != nil && !slices.Contains(inv.retries[code], *r) {
		inv.retries[code] = append(inv.retries[code], *r)
	}
}

func (inv *Inventory) addUnresolved(at, kind, detail string) {
	if isFramework(at) {
		return
	}
	inv.unresolved = append(inv.unresolved, Unresolved{Site: at, Kind: kind, Detail: detail})
}

func (inv *Inventory) sortUnresolved() {
	sort.SliceStable(inv.unresolved, func(i, j int) bool {
		if inv.unresolved[i].Site != inv.unresolved[j].Site {
			return inv.unresolved[i].Site < inv.unresolved[j].Site
		}
		return inv.unresolved[i].Kind < inv.unresolved[j].Kind
	})
	inv.unresolved = dedupe(inv.unresolved)
}

// site is "path/inside/the/module/file.go:line" for pos.
func site(pkg *packages.Package, pos token.Pos) string {
	p := pkg.Fset.Position(pos)
	return strings.TrimPrefix(pkg.PkgPath, ModulePath+"/") + "/" + filepath.Base(p.Filename) + ":" + strconv.Itoa(p.Line)
}

func dedupe[T comparable](s []T) []T {
	var out []T
	for _, v := range s {
		if !slices.Contains(out, v) {
			out = append(out, v)
		}
	}
	return out
}
