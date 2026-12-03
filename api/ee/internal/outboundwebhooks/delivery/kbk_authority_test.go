package delivery

import (
	"context"
	"encoding/base64"
	json "encoding/json/v2"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

type authorityReadFunc func(context.Context, Binding, Effect) (Snapshot, error)

func (f authorityReadFunc) ReadCurrentWebhookAuthority(ctx context.Context, binding Binding, effect Effect) (Snapshot, error) {
	return f(ctx, binding, effect)
}

type authorityRoundTrip func(*http.Request) (*http.Response, error)

func (f authorityRoundTrip) RoundTrip(req *http.Request) (*http.Response, error) { return f(req) }

type authorityTestKey struct{}

func fixtureAuthority(t *testing.T) (InstallationAuthority, Binding, Snapshot, time.Time, string) {
	t.Helper()
	now := time.Date(2026, 12, 2, 9, 0, 0, 0, time.UTC)
	installation := InstallationAuthority{uuid.New(), uuid.New()}
	binding := Binding{VendorOrganization: installation.VendorOrg, Instance: uuid.New(), Deployment: installation.Deployment,
		Entitlement: uuid.New(), ProviderApp: uuid.NewString()}
	grant := int64(120)
	snapshot := Snapshot{Binding: binding, Effect: Debit, AssignmentID: uuid.New(), Revision: 2, State: CommercialActive,
		StartsAt: now.Add(-time.Hour), EndsAt: now.Add(time.Hour), ObservedAt: now, Grant: &grant}
	key := webhookAuthorityPrefix + base64.RawURLEncoding.EncodeToString(make([]byte, 32))
	return installation, binding, snapshot, now, key
}

func fixtureAuthorityReply(t *testing.T, s Snapshot) string {
	t.Helper()
	body, err := json.Marshal(map[string]any{
		"binding": wireAuthorityBinding(s.Binding), "effect": s.Effect, "assignmentId": s.AssignmentID,
		"revision": s.Revision, "state": s.State, "startsAt": s.StartsAt,
		"endsAt": s.EndsAt, "observedAt": s.ObservedAt, "grant": s.Grant,
	}, json.Deterministic(true))
	require.NoError(t, err)
	return string(body)
}

func fixtureHTTPReply(status int, body string) *http.Response {
	return &http.Response{StatusCode: status, Header: http.Header{
		"Content-Type": {"application/json"}, "Cache-Control": {"no-store"},
	}, ContentLength: int64(len(body)), Body: io.NopCloser(strings.NewReader(body))}
}

func TestLocalKbKAuthorityReadsAgainForSeparateEffectAndStripsCaller(t *testing.T) {
	installation, binding, snapshot, now, _ := fixtureAuthority(t)
	ctx := context.WithValue(t.Context(), authorityTestKey{}, "caller-bearer")
	var effects []Effect
	local, err := NewLocalKbKAuthority(installation, authorityReadFunc(func(ctx context.Context, b Binding, effect Effect) (Snapshot, error) {
		require.Nil(t, ctx.Value(authorityTestKey{}))
		require.Equal(t, binding, b)
		deadline, bounded := ctx.Deadline()
		require.True(t, bounded)
		require.LessOrEqual(t, time.Until(deadline), readDeadline)
		effects = append(effects, effect)
		s := snapshot
		s.Effect = effect
		if effect == Send {
			s.State, s.Revision = Revoked, snapshot.Revision+1
		}
		return s, nil
	}))
	require.NoError(t, err)
	clock := func() time.Time { return now }
	first, reject := ReadAdmission(ctx, local, clock, binding, Debit)
	require.Empty(t, reject)
	require.True(t, first.After(now))
	second, reject := ReadAdmission(ctx, local, clock, binding, Send)
	require.Equal(t, AdmissionIneligible, reject)
	require.True(t, second.IsZero())
	require.Equal(t, []Effect{Debit, Send}, effects)
}

func TestLocalKbKAuthorityRefusesMismatchLateSourceAndUnconfigured(t *testing.T) {
	installation, binding, snapshot, _, _ := fixtureAuthority(t)
	_, err := NewLocalKbKAuthority(installation, nil)
	require.ErrorIs(t, err, errKbKAuthority)
	ctx, cancel := context.WithCancel(t.Context())
	calls := 0
	local, err := NewLocalKbKAuthority(installation, authorityReadFunc(func(_ context.Context, _ Binding, _ Effect) (Snapshot, error) {
		calls++
		wrong := snapshot
		if calls == 1 {
			wrong.Instance = uuid.New()
		} else {
			cancel()
		}
		return wrong, nil
	}))
	require.NoError(t, err)
	for _, b := range []Binding{{}, {VendorOrganization: installation.VendorOrg, Deployment: uuid.New()}} {
		_, err := local.Read(ctx, b, Debit)
		require.ErrorIs(t, err, errKbKAuthority)
	}
	_, err = local.Read(ctx, binding, "vendor_cleanup")
	require.ErrorIs(t, err, errKbKAuthority)
	require.Zero(t, calls)
	for range 2 {
		out, err := local.Read(ctx, binding, Debit)
		require.ErrorIs(t, err, errKbKAuthority)
		require.Zero(t, out)
	}
	require.Equal(t, 2, calls)
}

func TestFleetKbKAuthorityUsesDedicatedScopedRequest(t *testing.T) {
	installation, binding, snapshot, now, key := fixtureAuthority(t)
	fleet, err := NewFleetKbKAuthority(installation, "https://kbk.invalid:8443/", key)
	require.NoError(t, err)
	t.Setenv("HTTPS_PROXY", "https://do-not-use.invalid")
	transport := fleet.client.Transport.(*http.Transport)
	require.Nil(t, transport.Proxy)
	require.False(t, transport.TLSClientConfig.InsecureSkipVerify)
	require.Nil(t, fleet.client.Jar)
	calls := 0
	fleet.client.Transport = authorityRoundTrip(func(req *http.Request) (*http.Response, error) {
		calls++
		require.Equal(t, "https://kbk.invalid:8443"+webhookAuthorityPath, req.URL.String())
		require.Equal(t, http.MethodPost, req.Method)
		require.Nil(t, req.GetBody)
		require.Nil(t, req.Context().Value(authorityTestKey{}))
		require.Equal(t, key, req.Header.Get(webhookAuthorityHeader))
		require.Empty(t, req.Header.Get("Authorization"))
		require.Empty(t, req.Header.Get("Cookie"))
		body, err := io.ReadAll(req.Body)
		require.NoError(t, req.Body.Close())
		require.NoError(t, err)
		var got struct {
			Binding webhookAuthorityBinding `json:"binding"`
			Effect  Effect                  `json:"effect"`
		}
		require.NoError(t, json.Unmarshal(body, &got, json.RejectUnknownMembers(true)))
		require.Equal(t, wireAuthorityBinding(binding), got.Binding)
		require.Equal(t, Debit, got.Effect)
		return fixtureHTTPReply(http.StatusOK, fixtureAuthorityReply(t, snapshot)), nil
	})
	ctx := context.WithValue(t.Context(), authorityTestKey{}, "tenant session")
	deadline, reject := ReadAdmission(ctx, fleet, func() time.Time { return now }, binding, Debit)
	require.Equal(t, now.Add(maxTransit-clockSkew), deadline)
	require.Empty(t, reject)
	require.Equal(t, 1, calls)
}

func TestFleetKbKAuthorityRejectsUnverifiedRepliesAndNeverFollowsRedirects(t *testing.T) {
	installation, binding, snapshot, _, key := fixtureAuthority(t)
	body := fixtureAuthorityReply(t, snapshot)
	for _, tc := range []struct {
		name  string
		reply func() (*http.Response, error)
	}{
		{"different instance", func() (*http.Response, error) {
			return fixtureHTTPReply(200, strings.Replace(body, binding.Instance.String(), uuid.NewString(), 1)), nil
		}},
		{"different effect", func() (*http.Response, error) {
			return fixtureHTTPReply(200, strings.Replace(body, `"effect":"debit"`, `"effect":"send"`, 1)), nil
		}},
		{"duplicate grant", func() (*http.Response, error) {
			return fixtureHTTPReply(200, `{"grant":120,`+body[1:]), nil
		}},
		{"missing grant", func() (*http.Response, error) {
			return fixtureHTTPReply(200, strings.Replace(body, `"grant":120,`, "", 1)), nil
		}},
		{"negative beyond unlimited", func() (*http.Response, error) {
			return fixtureHTTPReply(200, strings.Replace(body, `"grant":120`, `"grant":-2`, 1)), nil
		}},
		{"unknown field", func() (*http.Response, error) {
			return fixtureHTTPReply(200, `{"unused":42,`+body[1:]), nil
		}},
		{"oversized streaming", func() (*http.Response, error) {
			r := fixtureHTTPReply(200, body+strings.Repeat(" ", maxAuthorityReply))
			r.ContentLength = -1
			return r, nil
		}},
		{"invalid cache policy", func() (*http.Response, error) {
			r := fixtureHTTPReply(200, body)
			r.Header.Add("Cache-Control", "public")
			return r, nil
		}},
		{"redirect", func() (*http.Response, error) {
			r := fixtureHTTPReply(307, body)
			r.Header.Set("Location", "https://other-fleet.invalid/redirect")
			return r, nil
		}},
		{"no transport details escape", func() (*http.Response, error) { return nil, errors.New("private transport error " + key) }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			fleet, err := NewFleetKbKAuthority(installation, "https://kbk.invalid", key)
			require.NoError(t, err)
			calls := 0
			fleet.client.Transport = authorityRoundTrip(func(*http.Request) (*http.Response, error) { calls++; return tc.reply() })
			got, err := fleet.Read(t.Context(), binding, Debit)
			require.EqualError(t, err, errKbKAuthority.Error())
			require.Zero(t, got)
			require.Equal(t, 1, calls)
		})
	}
}

func TestFleetKbKAuthorityRefusesCanceledAndStaleReads(t *testing.T) {
	installation, binding, snapshot, now, key := fixtureAuthority(t)
	fleet, err := NewFleetKbKAuthority(installation, "https://kbk.invalid", key)
	require.NoError(t, err)
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	fleet.client.Transport = authorityRoundTrip(func(*http.Request) (*http.Response, error) {
		cancel()
		return fixtureHTTPReply(200, fixtureAuthorityReply(t, snapshot)), nil
	})
	got, err := fleet.Read(ctx, binding, Debit)
	require.ErrorIs(t, err, errKbKAuthority)
	require.Zero(t, got)

	snapshot.ObservedAt = now.Add(-2 * time.Second)
	fleet.client.Transport = authorityRoundTrip(func(*http.Request) (*http.Response, error) {
		return fixtureHTTPReply(200, fixtureAuthorityReply(t, snapshot)), nil
	})
	_, reject := ReadAdmission(t.Context(), fleet, func() time.Time { return now }, binding, Debit)
	require.Equal(t, AdmissionUnavailable, reject)
}

func TestFleetKbKAuthorityDistinguishesNoGrantAndRejectsBadInputs(t *testing.T) {
	installation, binding, snapshot, now, key := fixtureAuthority(t)
	for _, origin := range []string{"http://kbk.invalid", "https://user@kbk.invalid", "https://kbk.invalid/prefix", "https://kbk.invalid?", "https://kbk.invalid#", "https://kbk.invalid:0"} {
		_, err := NewFleetKbKAuthority(installation, origin, key)
		require.ErrorIs(t, err, errKbKAuthority)
	}
	_, err := NewFleetKbKAuthority(installation, "https://kbk.invalid", "legacy-or-account-credential")
	require.ErrorIs(t, err, errKbKAuthority)
	fleet, err := NewFleetKbKAuthority(installation, "https://kbk.invalid", key)
	require.NoError(t, err)
	calls := 0
	snapshot.Grant = nil
	fleet.client.Transport = authorityRoundTrip(func(*http.Request) (*http.Response, error) {
		calls++
		return fixtureHTTPReply(200, fixtureAuthorityReply(t, snapshot)), nil
	})
	other := binding
	other.Deployment = uuid.New()
	_, err = fleet.Read(t.Context(), other, Debit)
	require.ErrorIs(t, err, errKbKAuthority)
	require.Zero(t, calls)
	_, reject := ReadAdmission(t.Context(), fleet, func() time.Time { return now }, binding, Debit)
	require.Equal(t, AdmissionIneligible, reject)
	require.Equal(t, 1, calls)
}
