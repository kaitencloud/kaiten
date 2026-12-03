package errorcodes

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"sort"
	"strings"

	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// Code is a problem code the API answers.
type Code struct {
	Code   string
	Status int
	// RetryAfterSeconds is the Retry-After the API sets, when it sets one
	// literal duration; 0 otherwise.
	RetryAfterSeconds int
	// RetryAfterComputed is true when the API sets a Retry-After that is not
	// one literal duration: computed at run time, or different where the code
	// is answered.
	RetryAfterComputed bool
}

// Catalog is the list of the codes the API can answer.
type Catalog struct {
	// Codes are the UseCase.Reason codes, sorted by code.
	Codes []Code
	// Generic are the codes that are not UseCase.Reason: the ones derived
	// from the error kind of a failure that carries no code of its own
	// (NOT_FOUND, VALIDATION, ...), and the odd constant (VALIDATION_FAILED).
	// Sorted by code.
	Generic []Code
}

// Catalog lists the codes of the inventory, with the session mirrors applied:
// when sessions.Rename turns A.X into B.X, B.X is answered with the status and
// the Retry-After of A.X.
//
// For a session route the catalog is a superset. The reading is static and
// cannot follow a switch: a mirror lists every code of the Core route it
// mirrors, including the ones its handler intercepts and converts to a code of
// its own before they reach the caller (ConfirmCheckoutSession.PriceDeprecated
// is listed although the handler answers .PriceNotPublic in its place). A code
// of the catalog is one the API may answer; the converse holds for every other
// route, where each listed code is answered. It fails when a code is answered with two statuses
// or with none, because the list could not say which is right.
func (inv *Inventory) Catalog() (*Catalog, error) {
	statuses := map[string]map[int]bool{}
	retries := map[string][]retry{}
	for code, byStatus := range inv.full {
		for status := range byStatus {
			if status != 0 {
				if statuses[code] == nil {
					statuses[code] = map[int]bool{}
				}
				statuses[code][status] = true
			}
		}
		if _, ok := statuses[code]; !ok {
			statuses[code] = map[int]bool{}
		}
	}
	for code, rs := range inv.retries {
		retries[code] = slices.Clone(rs)
	}

	// A mirror of a mirror settles in a few rounds; the sets only grow, so the
	// loop ends.
	for changed := true; changed; {
		changed = false
		for _, e := range inv.sortedRenames() {
			for _, code := range sortedKeys(statuses) {
				rest, ok := strings.CutPrefix(code, e.from+".")
				if !ok {
					continue
				}
				derived := e.to + "." + rest
				if statuses[derived] == nil {
					statuses[derived] = map[int]bool{}
					changed = true
				}
				for status := range statuses[code] {
					if !statuses[derived][status] {
						statuses[derived][status] = true
						changed = true
					}
				}
				for _, r := range retries[code] {
					if !slices.Contains(retries[derived], r) {
						retries[derived] = append(retries[derived], r)
						changed = true
					}
				}
			}
		}
	}

	var problems []error
	out := &Catalog{}
	for _, code := range sortedKeys(statuses) {
		status, err := single(code, statuses[code], inv.sitesOf(code))
		if err != nil {
			problems = append(problems, err)
			continue
		}
		c := Code{Code: code, Status: status}
		c.RetryAfterSeconds, c.RetryAfterComputed = collapse(retries[code])
		out.Codes = append(out.Codes, c)
	}

	generic := map[string]map[int]bool{}
	for k := kaitenerrors.KindUnknown; k <= kaitenerrors.KindTooManyRequests; k++ {
		e := &kaitenerrors.Error{Kind: k}
		generic[e.ErrorCode()] = map[int]bool{e.HTTPStatus(): true}
	}
	for code, byStatus := range inv.generics {
		for status := range byStatus {
			if generic[code] == nil {
				generic[code] = map[int]bool{}
			}
			if status != 0 {
				generic[code][status] = true
			}
		}
	}
	for _, code := range sortedKeys(generic) {
		status, err := single(code, generic[code], inv.genericSites(code))
		if err != nil {
			problems = append(problems, err)
			continue
		}
		out.Generic = append(out.Generic, Code{Code: code, Status: status})
	}
	if len(problems) > 0 {
		return nil, errors.Join(problems...)
	}
	return out, nil
}

// sitesOf is where a code is named, for a message.
func (inv *Inventory) sitesOf(code string) []string {
	var sites []string
	for _, ats := range inv.full[code] {
		sites = append(sites, ats...)
	}
	sort.Strings(sites)
	if len(sites) == 0 {
		for _, r := range inv.renameSites {
			if strings.HasPrefix(code, r.to+".") {
				sites = append(sites, r.at+" (mirror of "+r.from+")")
			}
		}
	}
	return sites
}

func (inv *Inventory) genericSites(code string) []string {
	var sites []string
	for _, ats := range inv.generics[code] {
		sites = append(sites, ats...)
	}
	sort.Strings(sites)
	return sites
}

// single is the one status of a code, or an error naming where the reading
// found none or several.
func single(code string, statuses map[int]bool, sites []string) (int, error) {
	switch len(statuses) {
	case 1:
		for status := range statuses {
			return status, nil
		}
	case 0:
		return 0, fmt.Errorf("%s: no site states its HTTP status (%s): the constructor leaves the kind to a variable", code, strings.Join(sites, ", "))
	}
	var list []int
	for status := range statuses {
		list = append(list, status)
	}
	sort.Ints(list)
	return 0, fmt.Errorf("%s is answered with several statuses %v (%s): a code must mean one status", code, list, strings.Join(sites, ", "))
}

// collapse is the Retry-After of a code from what each of its sites sets: one
// literal when they all agree, computed otherwise.
func collapse(rs []retry) (seconds int, computed bool) {
	if len(rs) == 0 {
		return 0, false
	}
	for _, r := range rs {
		if !r.literal || r.seconds != rs[0].seconds {
			return 0, true
		}
	}
	return rs[0].seconds, false
}

func (inv *Inventory) sortedRenames() []rename {
	edges := dedupe(inv.renameSites)
	sort.Slice(edges, func(i, j int) bool {
		if edges[i].from != edges[j].from {
			return edges[i].from < edges[j].from
		}
		return edges[i].to < edges[j].to
	})
	return edges
}

func sortedKeys[V any](m map[string]V) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

// Lookup is the code's entry among Codes or Generic.
func (c *Catalog) Lookup(code string) (Code, bool) {
	for _, list := range [][]Code{c.Codes, c.Generic} {
		if i, ok := slices.BinarySearchFunc(list, code, func(c Code, code string) int { return strings.Compare(c.Code, code) }); ok {
			return list[i], true
		}
	}
	return Code{}, false
}

// comment is the "$comment" of the generated file.
const comment = "Generated by `task generate:oas` from api/cmd/errorcodes: the problem codes the Go API can answer, with their HTTP status. For the routes that mirror another (the checkout session routes) the list also holds the codes of the mirrored route that the handler converts before answering. Do not edit."

type entry struct {
	Code              string `json:"code"`
	Status            int    `json:"status"`
	RetryAfterSeconds int    `json:"retryAfterSeconds,omitempty"`
	RetryAfter        string `json:"retryAfter,omitempty"`
}

func (c Code) entry() entry {
	e := entry{Code: c.Code, Status: c.Status, RetryAfterSeconds: c.RetryAfterSeconds}
	if c.RetryAfterComputed {
		e.RetryAfter = "computed"
	}
	return e
}

// JSON is the catalog as app/error-codes.json: a "$comment", the sorted
// "codes" and the "generic" ones, one entry per line, with a trailing
// newline. The output is a function of the catalog alone, so regenerating it
// from the same source changes nothing.
func (c *Catalog) JSON() ([]byte, error) {
	var buf bytes.Buffer
	text, err := json.Marshal(comment)
	if err != nil {
		return nil, err
	}
	buf.WriteString("{\n  \"$comment\": ")
	buf.Write(text)
	buf.WriteString(",\n")
	for i, section := range []struct {
		name  string
		codes []Code
	}{{"codes", c.Codes}, {"generic", c.Generic}} {
		fmt.Fprintf(&buf, "  %q: [\n", section.name)
		for j, code := range section.codes {
			line, err := json.Marshal(code.entry())
			if err != nil {
				return nil, err
			}
			buf.WriteString("    ")
			buf.Write(line)
			if j < len(section.codes)-1 {
				buf.WriteString(",")
			}
			buf.WriteString("\n")
		}
		buf.WriteString("  ]")
		if i == 0 {
			buf.WriteString(",")
		}
		buf.WriteString("\n")
	}
	buf.WriteString("}\n")
	return buf.Bytes(), nil
}
