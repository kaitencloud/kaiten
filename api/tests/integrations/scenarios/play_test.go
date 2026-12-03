package scenarios_test

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/stretchr/testify/require"

	commonfixture "github.com/kaitencloud/kaiten/api/tests/integrations"
)

// presentMarker, as a value in body or errors, matches any value that is there
// and is not null.
const presentMarker = "$present"

// player plays the steps of one scenario against the real handlers.
type player struct {
	t    *testing.T
	vars map[string]string
	// now is the clock {startAtSoon} reads: the database's, because the server
	// judges a startAt by it.
	now func() time.Time
}

// startAtSoonSeconds is how long after the step a {startAtSoon} period ends.
// The scenarios that use it wait a little longer to be past the end, and run a
// step before it: this is the margin that step has, so it is wide enough for
// a loaded machine.
const startAtSoonSeconds = 8

// databaseNow reads the clock the server judges a startAt and a period end by,
// which is the database's: on a machine that runs the database in a virtual
// machine it can drift from the host's.
func databaseNow(t *testing.T) func() time.Time {
	t.Helper()
	return func() time.Time {
		var now time.Time
		err := testDb.DbPool.QueryRow(context.Background(), "SELECT clock_timestamp()").Scan(&now)
		require.NoError(t, err)
		return now
	}
}

// play sends the step and returns how the answer differs from what it expects,
// one line per difference; empty when it is what the scenario says. The
// variables the step saves are taken from the answer whether it matched or not.
func (p *player) play(st step) []string {
	p.t.Helper()
	if st.Wait > 0 {
		time.Sleep(time.Duration(st.Wait) * time.Second)
	}
	// {startAtSoon} is read once, so every place of the step that holds it holds
	// the same instant.
	if stepUses(st, startAtSoon) {
		at, ok := startAtSoonAt(p.now())
		require.True(p.t, ok, "{%s} has no value: no start makes a monthly period end within seconds today", startAtSoon)
		p.vars[startAtSoon] = at
	}
	method, path, _ := strings.Cut(st.Call, " ")
	path, err := p.substitute(path)
	require.NoError(p.t, err, st.Call)
	var payload any
	if st.Body != nil {
		sub, err := p.substituteValue(st.Body)
		require.NoError(p.t, err, st.Call)
		payload = sub
	}
	req := commonfixture.NewJSONRequest(p.t, method, "/api"+path, payload)
	resp, err := testServer.App.Test(req, fiber.TestConfig{})
	require.NoError(p.t, err)
	raw, err := io.ReadAll(resp.Body)
	commonfixture.MustCloseBody(p.t, resp.Body)
	require.NoError(p.t, err)
	var doc any
	_ = json.Unmarshal(raw, &doc)

	// The call as sent, with its variables replaced, names the step in messages.
	label := method + " " + path
	var diffs []string
	if st.Expect != nil {
		diffs = p.compare(label, *st.Expect, resp, doc, raw)
	} else if resp.StatusCode < 200 || resp.StatusCode > 299 {
		diffs = append(diffs, fmt.Sprintf("%s answered %d, expected a 2xx: %s", label, resp.StatusCode, truncate(raw)))
	}

	for name, path := range st.Save {
		v, found := dig(doc, path)
		if !found {
			diffs = append(diffs, fmt.Sprintf("%s: cannot save %s, nothing at %q in %s", label, name, path, truncate(raw)))
			continue
		}
		if s, ok := v.(string); ok {
			p.vars[name] = s
			continue
		}
		b, _ := json.Marshal(v)
		p.vars[name] = string(b)
	}
	return diffs
}

// compare checks the status first, and only when it is the expected one the
// code, errors, body and headers: a wrong status makes the rest noise.
func (p *player) compare(label string, want expect, resp *http.Response, doc any, raw []byte) []string {
	p.t.Helper()
	if resp.StatusCode != want.Status {
		return []string{fmt.Sprintf("%s answered %d, expected %d: %s", label, resp.StatusCode, want.Status, truncate(raw))}
	}
	var diffs []string
	if want.Code != "" {
		got, _ := dig(doc, "code")
		if got != want.Code {
			diffs = append(diffs, fmt.Sprintf("%s: code is %v, expected %s", label, got, want.Code))
		}
	}
	for i, wanted := range want.Errors {
		sub, err := p.substituteValue(wanted)
		require.NoError(p.t, err, label)
		got, found := dig(doc, "errors."+strconv.Itoa(i))
		if !found {
			diffs = append(diffs, fmt.Sprintf("%s: errors[%d] is missing, expected %v", label, i, sub))
		} else if d := subsetDiff(sub, got, fmt.Sprintf("errors[%d]", i)); d != "" {
			diffs = append(diffs, label+": "+d)
		}
	}
	keys := make([]string, 0, len(want.Body))
	for k := range want.Body {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		sub, err := p.substituteValue(want.Body[k])
		require.NoError(p.t, err, label)
		got, found := dig(doc, k)
		if !found {
			diffs = append(diffs, fmt.Sprintf("%s: body.%s is missing, expected %v", label, k, sub))
		} else if d := subsetDiff(sub, got, "body."+k); d != "" {
			diffs = append(diffs, label+": "+d)
		}
	}
	names := make([]string, 0, len(want.Headers))
	for name := range want.Headers {
		names = append(names, name)
	}
	sort.Strings(names)
	for _, name := range names {
		if got := resp.Header.Get(name); got != want.Headers[name] {
			diffs = append(diffs, fmt.Sprintf("%s: header %s is %q, expected %q", label, name, got, want.Headers[name]))
		}
	}
	return diffs
}

// substitute replaces the {variables} of s.
func (p *player) substitute(s string) (string, error) {
	var missing string
	out := placeholderPattern.ReplaceAllStringFunc(s, func(m string) string {
		name := m[1 : len(m)-1]
		v, ok := p.vars[name]
		if !ok {
			missing = name
			return m
		}
		return v
	})
	if missing != "" {
		return "", fmt.Errorf("{%s} has no value", missing)
	}
	return out, nil
}

// substituteValue returns a copy of v with the {variables} of its strings
// replaced. A string stays a string: a number saved from a response is sent as
// its text only where the scenario put it inside a string.
func (p *player) substituteValue(v any) (any, error) {
	switch x := v.(type) {
	case string:
		return p.substitute(x)
	case []any:
		out := make([]any, len(x))
		for i, item := range x {
			sub, err := p.substituteValue(item)
			if err != nil {
				return nil, err
			}
			out[i] = sub
		}
		return out, nil
	case map[string]any:
		out := make(map[string]any, len(x))
		for k, item := range x {
			sub, err := p.substituteValue(item)
			if err != nil {
				return nil, err
			}
			out[k] = sub
		}
		return out, nil
	}
	return v, nil
}

// startAtSoonAt is the value of the {startAtSoon} variable: a startAt for a
// MONTHLY subscription whose first period ends about eight seconds after now.
// It is now less one calendar month (same day, same time) plus eight seconds,
// in UTC, as an RFC 3339 timestamp with whole seconds. A period ends one month
// clamped to the end of the month after its start, so no start works on a day
// the previous month does not have (the 29th to the 31st): ok is then false.
// The check is the period's own: the end must fall within two to five seconds
// of now.
func startAtSoonAt(now time.Time) (value string, ok bool) {
	now = now.UTC()
	year, month, day := now.Date()
	if day > daysInMonth(year, month-1) {
		return "", false
	}
	start := time.Date(year, month-1, day, now.Hour(), now.Minute(), now.Second()+startAtSoonSeconds, 0, time.UTC)
	end := addMonthClamped(start)
	if d := end.Sub(now); d < startAtSoonSeconds*time.Second-2*time.Second || d > startAtSoonSeconds*time.Second+time.Second {
		return "", false
	}
	return start.Format(time.RFC3339), true
}

func daysInMonth(year int, month time.Month) int {
	return time.Date(year, month+1, 0, 0, 0, 0, 0, time.UTC).Day()
}

// addMonthClamped is the end of a monthly period that starts at t: a month
// later on the same day, or on the last day of that month if it has no such.
func addMonthClamped(t time.Time) time.Time {
	year, month, day := t.Date()
	if last := daysInMonth(year, month+1); day > last {
		day = last
	}
	return time.Date(year, month+1, day, t.Hour(), t.Minute(), t.Second(), t.Nanosecond(), time.UTC)
}

// dig reads a dotted path of a decoded JSON document: object keys, and indexes
// into arrays.
func dig(doc any, path string) (any, bool) {
	cur := doc
	for _, seg := range strings.Split(path, ".") {
		switch c := cur.(type) {
		case map[string]any:
			next, ok := c[seg]
			if !ok {
				return nil, false
			}
			cur = next
		case []any:
			i, err := strconv.Atoi(seg)
			if err != nil || i < 0 || i >= len(c) {
				return nil, false
			}
			cur = c[i]
		default:
			return nil, false
		}
	}
	return cur, true
}

// subsetDiff says how got differs from want, or returns "". An object holds
// the keys of want (and may hold more); an array has the length of want and
// each of its elements matches; a number matches numerically.
func subsetDiff(want, got any, path string) string {
	switch w := want.(type) {
	case string:
		if w == presentMarker {
			if got == nil {
				return path + " is null, expected a value"
			}
			return ""
		}
		if g, ok := got.(string); !ok || g != w {
			return fmt.Sprintf("%s is %s, expected %s", path, show(got), show(want))
		}
	case float64:
		if g, ok := got.(float64); !ok || g != w {
			return fmt.Sprintf("%s is %s, expected %s", path, show(got), show(want))
		}
	case bool:
		if g, ok := got.(bool); !ok || g != w {
			return fmt.Sprintf("%s is %s, expected %s", path, show(got), show(want))
		}
	case nil:
		if got != nil {
			return fmt.Sprintf("%s is %s, expected null", path, show(got))
		}
	case map[string]any:
		g, ok := got.(map[string]any)
		if !ok {
			return fmt.Sprintf("%s is %s, expected an object", path, show(got))
		}
		keys := make([]string, 0, len(w))
		for k := range w {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		for _, k := range keys {
			gv, found := g[k]
			if !found {
				return fmt.Sprintf("%s.%s is missing, expected %s", path, k, show(w[k]))
			}
			if d := subsetDiff(w[k], gv, path+"."+k); d != "" {
				return d
			}
		}
	case []any:
		g, ok := got.([]any)
		if !ok {
			return fmt.Sprintf("%s is %s, expected an array", path, show(got))
		}
		if len(g) != len(w) {
			return fmt.Sprintf("%s has %d elements, expected %d: %s", path, len(g), len(w), show(got))
		}
		for i := range w {
			if d := subsetDiff(w[i], g[i], fmt.Sprintf("%s[%d]", path, i)); d != "" {
				return d
			}
		}
	default:
		return fmt.Sprintf("%s: the scenario holds a %T, which JSON does not", path, want)
	}
	return ""
}

func show(v any) string {
	b, err := json.Marshal(v)
	if err != nil {
		return fmt.Sprint(v)
	}
	return string(b)
}

func truncate(raw []byte) string {
	const limit = 400
	if len(raw) > limit {
		return string(raw[:limit]) + "..."
	}
	return string(raw)
}
