package errorcodes

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"
)

const fixtures = ModulePath + "/internal/errorcodes/testdata/"

// readFixture reads one package of testdata.
func readFixture(t *testing.T, name string) *Inventory {
	t.Helper()
	pkgs, err := load(".", fixtures+name)
	if err != nil {
		t.Fatal(err)
	}
	return Read(pkgs)
}

func TestCatalogReadsEveryShapeOfCode(t *testing.T) {
	t.Parallel()
	inv := readFixture(t, "readable")
	catalog, err := inv.Catalog()
	if err != nil {
		t.Fatal(err)
	}

	tests := []struct {
		code     string
		status   int
		retry    int
		computed bool
	}{
		// Constructors, a constant concatenation, Wrap's kind, NewProblem's
		// status, an &apierrors.Error literal.
		{code: "Readable.NotFound", status: 404},
		{code: "Readable.Taken", status: 409},
		{code: "Readable.Wrapped", status: 503},
		{code: "Readable.Teapot", status: 418},
		{code: "Readable.Literal", status: 403},
		// A closure and a function that complete a code from a parameter.
		{code: "Readable.Empty", status: 422},
		{code: "Readable.TooLong", status: 422},
		{code: "Readable.Locked", status: 409},
		// One parameter, two codes, two callers.
		{code: "Readable.NotActive", status: 409},
		{code: "Readable.Missing", status: 404},
		{code: "Readable2.NotActive", status: 409},
		{code: "Readable2.Missing", status: 404},
		// A local assigned constants, a range over a literal, a field.
		{code: "Readable.Local", status: 400},
		{code: "Readable.LocalOther", status: 400},
		{code: "Readable.RangeA", status: 409},
		{code: "Readable.RangeB", status: 409},
		{code: "Archive.WrongState", status: 409},
		{code: "Unarchive.WrongState", status: 409},
		// Retry-After.
		{code: "Readable.Later", status: 503, retry: 90},
		{code: "Readable.Sooner", status: 503, computed: true},
		{code: "Readable.Slow", status: 429, computed: true},
		{code: "Readable.Steady", status: 429, retry: 10},
		// Session mirrors, twice over, with the Retry-After they inherit.
		{code: "ReadableSession.NotFound", status: 404},
		{code: "ReadableSessionTwice.NotFound", status: 404},
		{code: "ReadableSessionTwice.Later", status: 503, retry: 90},
		{code: "ReadableSessionTwice.Slow", status: 429, computed: true},
	}
	for _, tt := range tests {
		t.Run(tt.code, func(t *testing.T) {
			t.Parallel()
			got, ok := catalog.Lookup(tt.code)
			if !ok {
				t.Fatalf("%s is not in the catalog", tt.code)
			}
			if got.Status != tt.status || got.RetryAfterSeconds != tt.retry || got.RetryAfterComputed != tt.computed {
				t.Errorf("got status %d, Retry-After %ds (computed %v); want %d, %ds (computed %v)",
					got.Status, got.RetryAfterSeconds, got.RetryAfterComputed, tt.status, tt.retry, tt.computed)
			}
		})
	}

	t.Run("a code only named as the value of an error detail is not listed", func(t *testing.T) {
		t.Parallel()
		if _, ok := catalog.Lookup("Readable.OnlyAValue"); ok {
			t.Error("Readable.OnlyAValue is listed: it is the value of a \"code\" entry, not an answer")
		}
	})

	t.Run("generic codes are the error kinds and the constants that are not UseCase.Reason", func(t *testing.T) {
		t.Parallel()
		for code, status := range map[string]int{"NOT_FOUND": 404, "TOO_MANY_REQUESTS": 429, "UNKNOWN": 500, "READABLE_GENERIC": 400} {
			got, ok := catalog.Lookup(code)
			if !ok || got.Status != status {
				t.Errorf("%s = %+v (found %v); want status %d", code, got, ok, status)
			}
			if _, listed := find(catalog.Generic, code); !listed {
				t.Errorf("%s is not among the generic codes", code)
			}
		}
	})

	t.Run("every code is read, none is left unresolved", func(t *testing.T) {
		t.Parallel()
		for _, u := range inv.Unresolved() {
			t.Errorf("%s: %s: %s", u.Site, u.Kind, u.Detail)
		}
	})
}

func find(list []Code, code string) (Code, bool) {
	for _, c := range list {
		if c.Code == code {
			return c, true
		}
	}
	return Code{}, false
}

func TestCatalogRefusesACodeWithTwoStatuses(t *testing.T) {
	t.Parallel()
	_, err := readFixture(t, "conflicting").Catalog()
	if err == nil {
		t.Fatal("Catalog() succeeded; want an error for Conflicting.Twice")
	}
	for _, want := range []string{"Conflicting.Twice", "404", "409", "conflicting.go"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("the error %q does not mention %q", err, want)
		}
	}
}

func TestSitesAreFileAndLineInsideTheModule(t *testing.T) {
	t.Parallel()
	inv := readFixture(t, "readable")
	var sites []string
	for _, ats := range inv.full["Readable.NotFound"] {
		sites = append(sites, ats...)
	}
	if len(sites) != 1 || !strings.HasPrefix(sites[0], "internal/errorcodes/testdata/readable/readable.go:") {
		t.Errorf("sites = %v; want one site in internal/errorcodes/testdata/readable/readable.go", sites)
	}
}

func TestCollapse(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name     string
		in       []retry
		seconds  int
		computed bool
	}{
		{name: "none"},
		{name: "one literal", in: []retry{{30, true}}, seconds: 30},
		{name: "the same literal twice", in: []retry{{30, true}, {30, true}}, seconds: 30},
		{name: "two literals", in: []retry{{30, true}, {60, true}}, computed: true},
		{name: "a literal and a computed one", in: []retry{{30, true}, {}}, computed: true},
		{name: "computed", in: []retry{{}}, computed: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			seconds, computed := collapse(tt.in)
			if seconds != tt.seconds || computed != tt.computed {
				t.Errorf("collapse(%v) = %d, %v; want %d, %v", tt.in, seconds, computed, tt.seconds, tt.computed)
			}
		})
	}
}

func TestJSONIsStableAndSorted(t *testing.T) {
	t.Parallel()
	catalog, err := readFixture(t, "readable").Catalog()
	if err != nil {
		t.Fatal(err)
	}
	first, err := catalog.JSON()
	if err != nil {
		t.Fatal(err)
	}
	second, err := catalog.JSON()
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(first, second) {
		t.Error("two renderings of one catalog differ")
	}
	if !bytes.HasSuffix(first, []byte("}\n")) || bytes.HasSuffix(first, []byte("\n\n")) {
		t.Errorf("the output must end with one newline, ends with %q", first[len(first)-3:])
	}

	var doc struct {
		Comment string `json:"$comment"`
		Codes   []struct {
			Code              string `json:"code"`
			Status            int    `json:"status"`
			RetryAfterSeconds int    `json:"retryAfterSeconds"`
			RetryAfter        string `json:"retryAfter"`
		} `json:"codes"`
		Generic []struct {
			Code   string `json:"code"`
			Status int    `json:"status"`
		} `json:"generic"`
	}
	if err := json.Unmarshal(first, &doc); err != nil {
		t.Fatalf("the output is not JSON: %v", err)
	}
	if !strings.Contains(doc.Comment, "generate:oas") || !strings.Contains(doc.Comment, "Do not edit") {
		t.Errorf("$comment = %q; want it to say it is generated and not to be edited", doc.Comment)
	}
	for i := 1; i < len(doc.Codes); i++ {
		if doc.Codes[i-1].Code >= doc.Codes[i].Code {
			t.Errorf("codes are not sorted: %s before %s", doc.Codes[i-1].Code, doc.Codes[i].Code)
		}
	}
	for i := 1; i < len(doc.Generic); i++ {
		if doc.Generic[i-1].Code >= doc.Generic[i].Code {
			t.Errorf("generic codes are not sorted: %s before %s", doc.Generic[i-1].Code, doc.Generic[i].Code)
		}
	}
	for _, c := range doc.Codes {
		switch c.Code {
		case "Readable.Later":
			if c.RetryAfterSeconds != 90 || c.RetryAfter != "" {
				t.Errorf("Readable.Later = %+v; want retryAfterSeconds 90", c)
			}
		case "Readable.Slow":
			if c.RetryAfterSeconds != 0 || c.RetryAfter != "computed" {
				t.Errorf("Readable.Slow = %+v; want retryAfter \"computed\"", c)
			}
		case "Readable.NotFound":
			if c.RetryAfterSeconds != 0 || c.RetryAfter != "" {
				t.Errorf("Readable.NotFound = %+v; want no Retry-After", c)
			}
		}
	}
}
