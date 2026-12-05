package scenarios_test

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

// The scenario files are read by this test and by the console's. Both refuse
// a key they do not know, so a misspelled "expect" cannot quietly disarm a
// check, and both compare every field of an expectation they accept. The
// format is in api/tests/scenarios/README.md.

type scenario struct {
	Name  string `json:"name"`
	Doc   string `json:"doc"`
	Skip  *skip  `json:"skip"`
	Setup []step `json:"setup"`
	Steps []step `json:"steps"`
}

// skip keeps a scenario from running on one side. Only the mock's side can be
// skipped: the API always plays every scenario.
type skip struct {
	Side   string `json:"side"`
	Reason string `json:"reason"`
}

type step struct {
	// Call is "METHOD /path": the path is relative to /api and may carry
	// {variables}.
	Call string `json:"call"`
	Body any    `json:"body"`
	// Save maps a variable to the dotted path, in the response body, of the
	// value it takes.
	Save   map[string]string `json:"save"`
	Expect *expect           `json:"expect"`
	// Wait is a number of seconds that pass before the call.
	Wait       int         `json:"wait"`
	Note       string      `json:"note"`
	Deviations []deviation `json:"deviations"`
}

type expect struct {
	Status int `json:"status"`
	// Code is the problem code of a refusal.
	Code string `json:"code"`
	// Errors lists, by position, a subset of each of the first errors[] the
	// response carries.
	Errors []map[string]any `json:"errors"`
	// Body maps a dotted path of the response body to what it holds.
	Body    map[string]any    `json:"body"`
	Headers map[string]string `json:"headers"`
}

// deviation is where the console's mock knowingly answers otherwise than the
// API. The API never reads it.
type deviation struct {
	Side   string `json:"side"`
	Expect expect `json:"expect"`
	Reason string `json:"reason"`
}

const (
	mockSide = "mock"
	// startAtSoon is the one variable the runner provides: see startAtSoonAt.
	startAtSoon = "startAtSoon"
	maxWait     = 30
)

var (
	callPattern        = regexp.MustCompile(`^(GET|POST|PUT|PATCH|DELETE) (/\S*)$`)
	placeholderPattern = regexp.MustCompile(`\{([A-Za-z0-9_.-]+)\}`)
)

// loadScenarios reads and validates every scenario file of dir, in name order.
func loadScenarios(dir string) ([]scenario, error) {
	files, err := filepath.Glob(filepath.Join(dir, "*.json"))
	if err != nil {
		return nil, err
	}
	if len(files) == 0 {
		return nil, fmt.Errorf("no scenario file in %s", dir)
	}
	out := make([]scenario, 0, len(files))
	for _, file := range files {
		raw, err := os.ReadFile(file) //nolint:gosec // G703: file is an entry of the scenarios folder the test was pointed at
		if err != nil {
			return nil, err
		}
		sc, err := decodeScenario(raw)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", filepath.Base(file), err)
		}
		if want := strings.TrimSuffix(filepath.Base(file), ".json"); sc.Name != want {
			return nil, fmt.Errorf("%s: name %q must be the file name %q", filepath.Base(file), sc.Name, want)
		}
		if err := validateScenario(sc); err != nil {
			return nil, fmt.Errorf("%s: %w", filepath.Base(file), err)
		}
		out = append(out, sc)
	}
	return out, nil
}

// decodeScenario refuses any key the format does not define, at every depth of
// the typed parts, and anything after the document.
func decodeScenario(raw []byte) (scenario, error) {
	var sc scenario
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&sc); err != nil {
		return scenario{}, err
	}
	if _, err := dec.Token(); !errors.Is(err, io.EOF) {
		return scenario{}, errors.New("unexpected data after the scenario")
	}
	return sc, nil
}

// validateScenario refuses what a scenario may not say. Every rule here is
// also checked by the console's runner.
func validateScenario(sc scenario) error {
	if strings.TrimSpace(sc.Doc) == "" {
		return errors.New("doc is empty: say what the scenario anchors")
	}
	if sc.Skip != nil {
		if sc.Skip.Side != mockSide {
			return fmt.Errorf("skip.side is %q: only %q can be skipped", sc.Skip.Side, mockSide)
		}
		if strings.TrimSpace(sc.Skip.Reason) == "" {
			return errors.New("skip.reason is empty")
		}
	}
	if len(sc.Steps) == 0 {
		return errors.New("no step")
	}
	known := map[string]bool{startAtSoon: true}
	for i, st := range sc.Setup {
		where := fmt.Sprintf("setup %d", i+1)
		if st.Expect != nil || st.Wait != 0 || len(st.Deviations) > 0 {
			return fmt.Errorf("%s: a setup step takes no expect, wait or deviations: any 2xx passes", where)
		}
		if err := validateStep(st, known); err != nil {
			return fmt.Errorf("%s: %w", where, err)
		}
	}
	for i, st := range sc.Steps {
		where := fmt.Sprintf("step %d", i+1)
		if st.Expect == nil {
			return fmt.Errorf("%s: expect is required", where)
		}
		if err := validateExpect(*st.Expect, known); err != nil {
			return fmt.Errorf("%s: %w", where, err)
		}
		if st.Wait < 0 || st.Wait > maxWait {
			return fmt.Errorf("%s: wait is %d seconds, between 0 and %d", where, st.Wait, maxWait)
		}
		if len(st.Deviations) > 1 {
			return fmt.Errorf("%s: one deviation at most, for the mock", where)
		}
		for _, d := range st.Deviations {
			if d.Side != mockSide {
				return fmt.Errorf("%s: deviation.side is %q: only the mock can deviate, the API is right by definition", where, d.Side)
			}
			if strings.TrimSpace(d.Reason) == "" {
				return fmt.Errorf("%s: a deviation needs a reason", where)
			}
			if err := validateExpect(d.Expect, known); err != nil {
				return fmt.Errorf("%s: deviation: %w", where, err)
			}
		}
		if err := validateStep(st, known); err != nil {
			return fmt.Errorf("%s: %w", where, err)
		}
	}
	return nil
}

// validateStep checks the call, and that every variable the step reads was
// saved by an earlier one. It records the variables the step saves.
func validateStep(st step, known map[string]bool) error {
	if !callPattern.MatchString(st.Call) {
		return fmt.Errorf("call %q is not \"METHOD /path\"", st.Call)
	}
	used := placeholders(st.Call, nil)
	used = placeholders(st.Body, used)
	if st.Expect != nil {
		used = expectPlaceholders(*st.Expect, used)
	}
	for _, d := range st.Deviations {
		used = expectPlaceholders(d.Expect, used)
	}
	for _, name := range used {
		if !known[name] {
			return fmt.Errorf("{%s} is read before any step saves it", name)
		}
	}
	for name, path := range st.Save {
		if name == startAtSoon {
			return fmt.Errorf("save: %s is the runner's own variable", name)
		}
		if strings.TrimSpace(path) == "" {
			return fmt.Errorf("save: %s has no path", name)
		}
		known[name] = true
	}
	return nil
}

func validateExpect(e expect, known map[string]bool) error {
	if e.Status < 100 || e.Status > 599 {
		return fmt.Errorf("status %d is not an HTTP status", e.Status)
	}
	if e.Status >= 400 && e.Code == "" {
		return fmt.Errorf("a refusal (%d) names its problem code", e.Status)
	}
	if e.Status < 400 && (e.Code != "" || len(e.Errors) > 0) {
		return fmt.Errorf("code and errors belong to a refusal, not to a %d", e.Status)
	}
	for name := range e.Headers {
		if name == "" {
			return errors.New("a header has no name")
		}
	}
	for _, name := range expectPlaceholders(e, nil) {
		if !known[name] {
			return fmt.Errorf("{%s} is read before any step saves it", name)
		}
	}
	return nil
}

func expectPlaceholders(e expect, into []string) []string {
	for _, errorValue := range e.Errors {
		into = placeholders(errorValue, into)
	}
	for _, value := range e.Body {
		into = placeholders(value, into)
	}
	return into
}

// placeholders appends the names of the {variables} found in the strings of v.
func placeholders(v any, into []string) []string {
	switch x := v.(type) {
	case string:
		for _, m := range placeholderPattern.FindAllStringSubmatch(x, -1) {
			into = append(into, m[1])
		}
	case []any:
		for _, item := range x {
			into = placeholders(item, into)
		}
	case map[string]any:
		for _, item := range x {
			into = placeholders(item, into)
		}
	}
	return into
}
