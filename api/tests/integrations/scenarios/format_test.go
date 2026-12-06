package scenarios_test

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

// These tests are about the runner itself: what it refuses to read, and how it
// compares. They need no server.

func decode(t *testing.T, doc string) scenario {
	t.Helper()
	sc, err := decodeScenario([]byte(doc))
	require.NoError(t, err)
	return sc
}

func TestDecodeScenario_RefusesWhatTheFormatDoesNotDefine(t *testing.T) {
	for name, doc := range map[string]string{
		"an unknown key of the scenario": `{"name":"a","doc":"d","setup":[],"steps":[],"step":[]}`,
		"an unknown key of a step":       `{"name":"a","doc":"d","steps":[{"call":"GET /x","expects":{"status":200}}]}`,
		"an unknown key of an expect":    `{"name":"a","doc":"d","steps":[{"call":"GET /x","expect":{"status":200,"header":{}}}]}`,
		"an unknown key of a deviation":  `{"name":"a","doc":"d","steps":[{"call":"GET /x","expect":{"status":200},"deviations":[{"side":"mock","why":"x"}]}]}`,
		"data after the document":        `{"name":"a","doc":"d","steps":[]} {}`,
	} {
		t.Run(name, func(t *testing.T) {
			_, err := decodeScenario([]byte(doc))
			require.Error(t, err)
		})
	}
}

func TestValidateScenario(t *testing.T) {
	const okStep = `{"call":"GET /x","expect":{"status":200}}`
	for name, tc := range map[string]struct {
		doc     string
		refused string
	}{
		"a plain scenario": {doc: `{"name":"a","doc":"d","steps":[` + okStep + `]}`},
		"no doc":           {doc: `{"name":"a","doc":" ","steps":[` + okStep + `]}`, refused: "doc is empty"},
		"no step":          {doc: `{"name":"a","doc":"d","steps":[]}`, refused: "no step"},
		"a call that is not one": {
			doc: `{"name":"a","doc":"d","steps":[{"call":"fetch /x","expect":{"status":200}}]}`, refused: "not \"METHOD /path\"",
		},
		"a step with no expect": {doc: `{"name":"a","doc":"d","steps":[{"call":"GET /x"}]}`, refused: "expect is required"},
		"a refusal with no code": {
			doc: `{"name":"a","doc":"d","steps":[{"call":"GET /x","expect":{"status":404}}]}`, refused: "names its problem code",
		},
		"a code on a success": {
			doc: `{"name":"a","doc":"d","steps":[{"call":"GET /x","expect":{"status":200,"code":"X.Y"}}]}`, refused: "belong to a refusal",
		},
		"a variable never saved": {
			doc: `{"name":"a","doc":"d","steps":[{"call":"GET /x/{nope}","expect":{"status":200}}]}`, refused: "{nope} is read before",
		},
		"a variable saved by the same step": {
			doc:     `{"name":"a","doc":"d","steps":[{"call":"POST /x","save":{"v":"id"},"expect":{"status":200,"body":{"id":"{v}"}}}]}`,
			refused: "{v} is read before",
		},
		"a variable saved earlier": {
			doc: `{"name":"a","doc":"d","setup":[{"call":"POST /x","save":{"v":"id"}}],"steps":[{"call":"GET /x/{v}","expect":{"status":200}}]}`,
		},
		"the runner's own variable": {
			doc: `{"name":"a","doc":"d","steps":[{"call":"GET /x?at={startAtSoon}","expect":{"status":200}}]}`,
		},
		"saving over the runner's own variable": {
			doc:     `{"name":"a","doc":"d","steps":[{"call":"POST /x","save":{"startAtSoon":"id"},"expect":{"status":200}}]}`,
			refused: "runner's own variable",
		},
		"an expect on a setup step": {
			doc:     `{"name":"a","doc":"d","setup":[{"call":"POST /x","expect":{"status":201}}],"steps":[` + okStep + `]}`,
			refused: "takes no expect",
		},
		"a wait too long": {
			doc: `{"name":"a","doc":"d","steps":[{"wait":31,"call":"GET /x","expect":{"status":200}}]}`, refused: "wait is 31",
		},
		"a deviation of the API's side": {
			doc:     `{"name":"a","doc":"d","steps":[{"call":"GET /x","expect":{"status":200},"deviations":[{"side":"go","expect":{"status":201},"reason":"r"}]}]}`,
			refused: "only the mock can deviate",
		},
		"a deviation with no reason": {
			doc:     `{"name":"a","doc":"d","steps":[{"call":"GET /x","expect":{"status":200},"deviations":[{"side":"mock","expect":{"status":201},"reason":""}]}]}`,
			refused: "needs a reason",
		},
		"a deviation of the mock": {
			doc: `{"name":"a","doc":"d","steps":[{"call":"GET /x","expect":{"status":200},"deviations":[{"side":"mock","expect":{"status":201},"reason":"r"}]}]}`,
		},
		"a skip of the API's side": {
			doc:     `{"name":"a","doc":"d","skip":{"side":"go","reason":"r"},"steps":[` + okStep + `]}`,
			refused: "only \"mock\" can be skipped",
		},
	} {
		t.Run(name, func(t *testing.T) {
			err := validateScenario(decode(t, tc.doc))
			if tc.refused == "" {
				require.NoError(t, err)
				return
			}
			require.ErrorContains(t, err, tc.refused)
		})
	}
}

func TestSubsetDiff(t *testing.T) {
	doc := func(s string) any {
		var v any
		require.NoError(t, json.Unmarshal([]byte(s), &v))
		return v
	}
	for name, tc := range map[string]struct {
		want, got string
		ok        bool
	}{
		"an object holds more than asked":    {`{"a":1}`, `{"a":1,"b":2}`, true},
		"an object misses a key":             {`{"a":1,"b":2}`, `{"a":1}`, false},
		"a number is compared as a number":   {`2900`, `2900.0`, true},
		"a number differs":                   {`2900`, `2901`, false},
		"a string is not a number":           {`"2900"`, `2900`, false},
		"an array has the length asked":      {`[1,2]`, `[1,2]`, true},
		"an array is longer than asked":      {`[]`, `[1]`, false},
		"an array differs in an element":     {`[{"a":1}]`, `[{"a":2}]`, false},
		"an array element is a subset":       {`[{"a":1}]`, `[{"a":1,"b":2}]`, true},
		"null is asked and is there":         {`null`, `null`, true},
		"null is asked and a value is there": {`null`, `0`, false},
		"a boolean differs":                  {`true`, `false`, false},
		"present, with a value":              {`"$present"`, `"x"`, true},
		"present, with null":                 {`"$present"`, `null`, false},
	} {
		t.Run(name, func(t *testing.T) {
			diff := subsetDiff(doc(tc.want), doc(tc.got), "body")
			require.Equal(t, tc.ok, diff == "", diff)
		})
	}
}

func TestDig(t *testing.T) {
	doc := map[string]any{"lines": []any{map[string]any{"type": "BASE"}}, "a": map[string]any{"b": nil}}
	got, ok := dig(doc, "lines.0.type")
	require.True(t, ok)
	require.Equal(t, "BASE", got)
	_, ok = dig(doc, "lines.1.type")
	require.False(t, ok)
	got, ok = dig(doc, "a.b")
	require.True(t, ok, "a null is there")
	require.Nil(t, got)
	_, ok = dig(doc, "a.c")
	require.False(t, ok)
}

func TestStartAtSoonAt(t *testing.T) {
	at := func(s string) time.Time {
		v, err := time.Parse(time.RFC3339, s)
		require.NoError(t, err)
		return v
	}
	for name, tc := range map[string]struct {
		now  string
		want string
	}{
		"a month earlier, plus eight seconds":   {"2026-06-15T10:20:30.7Z", "2026-05-15T10:20:38Z"},
		"across midnight":                       {"2026-06-15T23:59:58Z", "2026-05-16T00:00:06Z"},
		"the 28th, a month of 31 days before":   {"2026-02-28T12:00:00Z", "2026-01-28T12:00:08Z"},
		"the 31st, a month with 30 days before": {"2026-05-31T12:00:00Z", ""},
		"the 30th of March, February before":    {"2026-03-30T12:00:00Z", ""},
		"the last second before the 1st":        {"2026-03-28T23:59:58Z", ""},
		"the 29th of March of a leap year":      {"2028-03-29T12:00:00Z", "2028-02-29T12:00:08Z"},
	} {
		t.Run(name, func(t *testing.T) {
			got, ok := startAtSoonAt(at(tc.now))
			require.Equal(t, tc.want != "", ok)
			require.Equal(t, tc.want, got)
			if ok {
				end := addMonthClamped(at(got))
				require.InDelta(t, 8, end.Sub(at(tc.now)).Seconds(), 1.01, "the period ends about eight seconds from now")
			}
		})
	}
}
