package account

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/google/uuid"
)

const (
	fixtureOrigin      = "https://kbk.example.invalid:8443"
	fixtureReadKey     = "kbk_pur_v1_" + "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" // Synthetic, never sent on a socket.
	fixtureTenant      = "a0000000-0000-4000-8000-000000000001"
	fixtureVendor      = "a0000000-0000-4000-8000-000000000002"
	fixtureDeployment  = "a0000000-0000-4000-8000-000000000003"
	fixtureGeneration  = "a0000000-0000-4000-8000-000000000004"
	fixtureInstance    = "a0000000-0000-4000-8000-000000000005"
	fixtureCustomer    = "a0000000-0000-4000-8000-000000000006"
	fixtureWrongID     = "a0000000-0000-4000-8000-000000000007"
	fixtureBindingJSON = `{"tenantId":"` + fixtureTenant + `","vendorOrg":"` + fixtureVendor + `","deploymentId":"` + fixtureDeployment +
		`","generation":"` + fixtureGeneration + `","instanceId":"` + fixtureInstance + `","customerId":"` + fixtureCustomer + `"}`
	fixtureMetrics = `[{"slug":"credits","limit":-1,"used":null},{"slug":"users","limit":100,"used":0.25}]`
	fixtureReply   = `{"binding":` + fixtureBindingJSON + `,"instanceSlug":"` + fixtureTenant +
		`","licenseSlug":"trial","subscriptionStatus":null,"numericUsage":` + fixtureMetrics + `}`
)

func fixtureBillingBinding() BillingBinding {
	return BillingBinding{
		TenantID: uuid.MustParse(fixtureTenant), VendorOrg: uuid.MustParse(fixtureVendor), DeploymentID: uuid.MustParse(fixtureDeployment),
		Generation: uuid.MustParse(fixtureGeneration), InstanceID: uuid.MustParse(fixtureInstance), CustomerID: uuid.MustParse(fixtureCustomer),
	}
}

func fixtureBillingConfig() KbKPlanUsageConfig {
	b := fixtureBillingBinding()
	return KbKPlanUsageConfig{Origin: fixtureOrigin, VendorOrg: b.VendorOrg, DeploymentID: b.DeploymentID}
}

type kbkRoundTripFunc func(*http.Request) (*http.Response, error)

func (f kbkRoundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func fixtureKbKSource(t *testing.T, fake kbkRoundTripFunc) *KbKPlanUsageSource {
	t.Helper()
	source, err := NewKbKPlanUsageSource(fixtureBillingConfig(), fixtureReadKey)
	if err != nil {
		t.Fatal(err)
	}
	source.client.Transport = fake
	return source
}

func fixtureKbKReply(body string) *http.Response {
	return &http.Response{
		StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(body)), ContentLength: -1,
		Header: http.Header{"Content-Type": {"application/json"}, "Cache-Control": {"no-store"}},
	}
}

func assertKbKUnverified(t *testing.T, got BillingSnapshot, err error) {
	t.Helper()
	if err != errBillingUnverified || got.Binding != (BillingBinding{}) || got.NumericUsage != nil ||
		got.InstanceSlug != "" || got.LicenseSlug != "" || got.SubscriptionStatus != "" {
		t.Fatal("failed read did not return an empty snapshot and the redacted unverified error")
	}
}

func TestKbKPlanUsageSendsOnlyOnePurposeBoundRequest(t *testing.T) {
	type callerBearer struct{}
	ctx, cancel := context.WithTimeout(context.WithValue(t.Context(), callerBearer{}, "caller bearer"), time.Second)
	defer cancel()
	deadline, _ := ctx.Deadline()
	binding := fixtureBillingBinding()
	calls := 0
	source := fixtureKbKSource(t, func(req *http.Request) (*http.Response, error) {
		calls++
		if req.Method != "POST" || req.URL.String() != fixtureOrigin+"/internal/kbk/v1/plan-usage/read" || req.GetBody != nil {
			t.Fatal("unexpected request method, resource, or replayable body")
		}
		if req.Context().Value(callerBearer{}) != nil {
			t.Fatal("caller context authority reached the KbK transport")
		}
		if actual, ok := req.Context().Deadline(); !ok || !actual.Equal(deadline) {
			t.Fatal("request did not preserve the shorter caller deadline")
		}
		if len(req.Header) != 5 || req.Header.Get("X-Kaiten-Kbk-Plan-Usage-Key") != fixtureReadKey ||
			req.Header.Get("Content-Type") != "application/json" || req.Header.Get("Accept") != "application/json" ||
			req.Header.Get("Cache-Control") != "no-store" || req.Header.Get("Accept-Encoding") != "identity" {
			t.Fatal("request carried unexpected headers or lacked the dedicated key")
		}
		defer req.Body.Close()
		body, err := io.ReadAll(req.Body)
		if err != nil || string(body) != fixtureBindingJSON {
			t.Fatal("request body was not the exact installation and registry binding")
		}
		return fixtureKbKReply(fixtureReply), nil
	})
	got, err := source.ReadBoundBilling(ctx, binding)
	if err != nil || calls != 1 || got.Binding != binding || got.InstanceSlug != fixtureTenant || got.LicenseSlug != "trial" ||
		got.SubscriptionStatus != "" || len(got.NumericUsage) != 2 {
		t.Fatalf("valid proof and display snapshot not accepted: %#v, %v", got, err)
	}
	if m := got.NumericUsage[0]; m.Slug != "credits" || m.Limit == nil || *m.Limit != -1 || m.Used != nil {
		t.Fatal("did not preserve unlimited limit and unobserved usage")
	}
	if m := got.NumericUsage[1]; m.Slug != "users" || m.Limit == nil || *m.Limit != 100 || m.Used == nil || *m.Used != 0.25 {
		t.Fatal("did not preserve numeric usage")
	}
}

func TestKbKPlanUsageAcceptsEmptyMetricsAndActiveSubscription(t *testing.T) {
	body := strings.Replace(fixtureReply, fixtureMetrics, "[]", 1)
	body = strings.Replace(body, `"subscriptionStatus":null`, `"subscriptionStatus":"ACTIVE"`, 1)
	source := fixtureKbKSource(t, func(*http.Request) (*http.Response, error) { return fixtureKbKReply(body), nil })
	got, err := source.ReadBoundBilling(t.Context(), fixtureBillingBinding())
	if err != nil || got.SubscriptionStatus != "ACTIVE" || got.NumericUsage == nil || len(got.NumericUsage) != 0 {
		t.Fatalf("valid empty usage snapshot not accepted: %#v, %v", got, err)
	}
}

func TestKbKPlanUsageWithAuthoritativeRegistry(t *testing.T) {
	for _, tc := range []struct {
		name                   string
		absent, rebound        bool
		wantReads, wantLookups int
		wantErr                error
	}{
		{name: "exact current proof", wantReads: 1, wantLookups: 2},
		{name: "away and back uses new generation", rebound: true, wantReads: 1, wantLookups: 2, wantErr: errBillingUnverified},
		{name: "confirmed absence skips KbK", absent: true, wantLookups: 1, wantErr: ErrNoBinding},
	} {
		t.Run(tc.name, func(t *testing.T) {
			binding := fixtureBillingBinding()
			lookupCalls, kbkCalls := 0, 0
			registry, err := NewSourceBillingRegistry(binding.VendorOrg, binding.DeploymentID, authoritativeBindingFunc(func(_ context.Context, key BillingRegistryKey) (BillingRegistryRecord, error) {
				lookupCalls++
				if key.TenantID != binding.TenantID || key.VendorOrg != binding.VendorOrg || key.DeploymentID != binding.DeploymentID {
					t.Fatal("unexpected scope in registry lookup")
				}
				if tc.absent {
					return BillingRegistryRecord{Key: key, State: BillingBindingAbsent}, nil
				}
				current := BillingRegistryRecord{Key: key, State: BillingBindingCurrent,
					Generation: binding.Generation, InstanceID: binding.InstanceID, CustomerID: binding.CustomerID}
				if tc.rebound && lookupCalls == 2 {
					current.Generation = uuid.MustParse(fixtureWrongID)
				}
				return current, nil
			}))
			if err != nil {
				t.Fatal(err)
			}
			reader := ScopedBillingReader{
				VendorOrg: binding.VendorOrg, DeploymentID: binding.DeploymentID, Registry: registry,
				Source: fixtureKbKSource(t, func(req *http.Request) (*http.Response, error) {
					kbkCalls++
					defer req.Body.Close()
					return fixtureKbKReply(fixtureReply), nil
				}),
			}
			out, err := reader.ReadPlanUsage(t.Context(), binding.TenantID)
			if lookupCalls != tc.wantLookups || kbkCalls != tc.wantReads || err != tc.wantErr {
				t.Fatalf("unexpected registry/KbK calls or error: %d/%d; %v", lookupCalls, kbkCalls, err)
			}
			if tc.wantErr != nil {
				if out.TenantID != uuid.Nil || out.NumericUsage != nil {
					t.Fatal("unverified read returned a partial snapshot")
				}
			} else if display, ok := project(binding.TenantID, out); !ok || display.LicenseSlug != "trial" || len(display.Metrics) != 2 {
				t.Fatal("the exact owned relationship did not produce a display snapshot")
			}
		})
	}
}

func TestKbKPlanUsageRejectsBadConfig(t *testing.T) {
	for _, origin := range []string{
		"", "https://", "http://kbk.example.invalid", "https://example.invalid/api", "https://example.invalid/%2f",
		"https://operator:secret@example.invalid", "https://example.invalid/?tenant=foreign", "https://example.invalid?",
		"https://example.invalid#", "https://example.invalid//", "https://example.invalid:65536", "https://example.invalid:",
		"https://example.invalid:0", "https://bad-host-.invalid", "https://[example.invalid]:8443", " https://example.invalid",
		"https://kbk_example.invalid", "https://kbk..example.invalid",
	} {
		cfg := fixtureBillingConfig()
		cfg.Origin = origin
		if got, err := NewKbKPlanUsageSource(cfg, fixtureReadKey); got != nil || err == nil || err.Error() != "invalid KbK Plan & usage HTTPS origin" {
			t.Fatalf("accepted or leaked the rejected origin %q", origin)
		}
	}
	for _, key := range []string{
		"", "Bearer fake-organization-token", "jwt.parts.signature", "fake-fleet-token", fixtureReadKey + "\n", fixtureReadKey + "=",
		" " + fixtureReadKey, fixtureReadKey[:len(fixtureReadKey)-1] + "B", "kbk_pur_v1_" + strings.Repeat("*", 43),
	} {
		if got, err := NewKbKPlanUsageSource(fixtureBillingConfig(), key); got != nil || err == nil || err.Error() != "invalid dedicated KbK Plan & usage credential" {
			t.Fatal("accepted or leaked a rejected key")
		}
	}
	cfg := fixtureBillingConfig()
	cfg.VendorOrg = uuid.Nil
	if got, err := NewKbKPlanUsageSource(cfg, fixtureReadKey); got != nil || err == nil {
		t.Fatal("accepted missing installation pins")
	}

	cfg = fixtureBillingConfig()
	cfg.Origin += "/"
	got, err := NewKbKPlanUsageSource(cfg, fixtureReadKey)
	if err != nil {
		t.Fatal(err)
	}
	tr, ok := got.client.Transport.(*http.Transport)
	if !ok || tr.Proxy != nil || !tr.DisableCompression || tr.MaxResponseHeaderBytes != 8<<10 ||
		tr.TLSClientConfig == nil || tr.TLSClientConfig.InsecureSkipVerify || got.client.Timeout != 5*time.Second {
		t.Fatal("unexpected transport proxy, compression, bound or TLS policy")
	}
	if strings.Contains(fmt.Sprintf("%+v %#v", got, got), fixtureReadKey) {
		t.Fatal("the adapter's representation leaks the key")
	}
}

func TestKbKPlanUsageRejectsUnscopedRequestsBeforeTransport(t *testing.T) {
	source := fixtureKbKSource(t, func(*http.Request) (*http.Response, error) {
		t.Fatal("unscoped request was sent")
		return nil, nil
	})
	for _, change := range []func(*BillingBinding){
		func(b *BillingBinding) { b.VendorOrg = uuid.New() }, func(b *BillingBinding) { b.DeploymentID = uuid.New() },
		func(b *BillingBinding) { b.Generation = uuid.Nil }, func(b *BillingBinding) { b.TenantID = uuid.Nil },
		func(b *BillingBinding) { b.InstanceID = uuid.Nil }, func(b *BillingBinding) { b.CustomerID = uuid.Nil },
	} {
		b := fixtureBillingBinding()
		change(&b)
		got, err := source.ReadBoundBilling(t.Context(), b)
		assertKbKUnverified(t, got, err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	got, err := source.ReadBoundBilling(ctx, fixtureBillingBinding())
	assertKbKUnverified(t, got, err)
}

func TestKbKPlanUsageRejectsInexactOrMalformedReplies(t *testing.T) {
	for _, tc := range []struct{ name, old, new string }{
		{"wrong tenant despite correct slug", `"tenantId":"` + fixtureTenant, `"tenantId":"` + fixtureWrongID},
		{"wrong vendor", fixtureVendor, fixtureWrongID},
		{"wrong deployment", fixtureDeployment, fixtureWrongID},
		{"stale generation", fixtureGeneration, fixtureWrongID},
		{"wrong instance", fixtureInstance, fixtureWrongID},
		{"wrong customer", fixtureCustomer, fixtureWrongID},
		{"missing proof", `"binding":` + fixtureBindingJSON + ",", ""},
		{"missing generation", `"generation":"` + fixtureGeneration + `",`, ""},
		{"null generation", `"` + fixtureGeneration + `"`, "null"},
		{"noncanonical UUID", fixtureInstance, strings.ToUpper(fixtureInstance)},
		{"wrong slug despite correct IDs", `"instanceSlug":"` + fixtureTenant, `"instanceSlug":"` + fixtureWrongID},
		{"unknown account data", `"licenseSlug":`, `"cardToken":"never expose","licenseSlug":`},
		{"case alias", `"customerId"`, `"CustomerId"`},
		{"duplicate exact key", `"customerId":`, `"customerId":null,"customerId":`},
		{"trailing JSON", fixtureMetrics + "}", fixtureMetrics + "} {}"},
		{"invalid UTF-8", "trial", "tri\xffal"},
		{"missing status", `"subscriptionStatus":null,`, ""},
		{"empty status", `"subscriptionStatus":null`, `"subscriptionStatus":""`},
		{"unknown status", `"subscriptionStatus":null`, `"subscriptionStatus":"PAID"`},
		{"null metrics", fixtureMetrics, "null"},
		{"missing metrics", `,"numericUsage":` + fixtureMetrics, ""},
		{"more than 64 metrics", fixtureMetrics, "[" + strings.Repeat(`{"slug":"s","limit":1,"used":null},`, 64) + `{"slug":"s","limit":1,"used":null}]`},
		{"duplicate metric", `"slug":"users"`, `"slug":"credits"`},
		{"unknown metric data", `"slug":"users"`, `"slug":"users","labels":{}`},
		{"invalid license slug", "trial", "https://example.invalid"},
		{"missing used", `,"used":null`, ""},
		{"missing limit", `"limit":-1,`, ""},
		{"null limit", `"limit":-1`, `"limit":null`},
		{"quoted quantity", `"limit":100`, `"limit":"100"`},
		{"unsafe quantity", `"limit":100`, `"limit":9007199254740992`},
		{"unsafe before rounding", `"limit":100`, `"limit":9007199254740991.01`},
		{"invalid unlimited sentinel", `"limit":-1`, `"limit":-1.000000000000000001`},
		{"negative used", `"used":0.25`, `"used":-1`},
		{"exponent", `"used":0.25`, `"used":1e100`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			body := strings.Replace(fixtureReply, tc.old, tc.new, 1)
			if body == fixtureReply {
				t.Fatal("test did not change the reply")
			}
			source := fixtureKbKSource(t, func(*http.Request) (*http.Response, error) { return fixtureKbKReply(body), nil })
			got, err := source.ReadBoundBilling(t.Context(), fixtureBillingBinding())
			assertKbKUnverified(t, got, err)
		})
	}
}

type kbkTestBody struct {
	io.Reader
	closed bool
}

func (b *kbkTestBody) Close() error {
	b.closed = true
	return nil
}

type kbkTestReadFunc func([]byte) (int, error)

func (f kbkTestReadFunc) Read(b []byte) (int, error) { return f(b) }

func TestKbKPlanUsageRedactsTransportFailuresWithoutRedirectOrFallback(t *testing.T) {
	for _, tc := range []struct {
		name   string
		change func(*http.Response)
	}{
		{"other origin", func(r *http.Response) {
			r.StatusCode = 303
			r.Header.Set("Location", "https://other.example.invalid/internal/kbk/v1/plan-usage/read")
		}},
		{"body-preserving redirect", func(r *http.Response) {
			r.StatusCode = 307
			r.Header.Set("Location", "/internal/kbk/v1/plan-usage/read-again")
		}},
		{"same origin redirect", func(r *http.Response) { r.StatusCode = 302; r.Header.Set("Location", "/api/plan/session") }},
		{"404 is not absence", func(r *http.Response) { r.StatusCode = 404 }},
		{"credential rejected", func(r *http.Response) { r.StatusCode = 401 }},
		{"planned unavailable", func(r *http.Response) { r.StatusCode = 503 }},
		{"no content type", func(r *http.Response) { r.Header.Del("Content-Type") }},
		{"wrong content type", func(r *http.Response) { r.Header.Set("Content-Type", "text/html") }},
		{"conflicting content type", func(r *http.Response) { r.Header.Add("Content-Type", "text/html") }},
		{"compressed", func(r *http.Response) { r.Header.Set("Content-Encoding", "gzip") }},
		{"cacheable", func(r *http.Response) { r.Header.Set("Cache-Control", "public") }},
		{"large declared length", func(r *http.Response) { r.ContentLength = maxKBKResponseBody + 1 }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			body := &kbkTestBody{Reader: strings.NewReader("private provider body")}
			calls := 0
			source := fixtureKbKSource(t, func(*http.Request) (*http.Response, error) {
				calls++
				r := fixtureKbKReply("")
				r.Body = body
				tc.change(r)
				return r, nil
			})
			got, err := source.ReadBoundBilling(t.Context(), fixtureBillingBinding())
			assertKbKUnverified(t, got, err)
			if calls != 1 || !body.closed {
				t.Fatal("repeated a failing request or did not close the body")
			}
		})
	}
	source := fixtureKbKSource(t, func(*http.Request) (*http.Response, error) { return nil, errors.New("provider connection details") })
	got, err := source.ReadBoundBilling(t.Context(), fixtureBillingBinding())
	assertKbKUnverified(t, got, err)
}

func TestKbKPlanUsageBoundsStreamedReply(t *testing.T) {
	underlying := strings.NewReader(fixtureReply + strings.Repeat(" ", 2*maxKBKResponseBody))
	body := &kbkTestBody{Reader: underlying}
	source := fixtureKbKSource(t, func(*http.Request) (*http.Response, error) {
		r := fixtureKbKReply("")
		r.Body = body
		return r, nil
	})
	got, err := source.ReadBoundBilling(t.Context(), fixtureBillingBinding())
	assertKbKUnverified(t, got, err)
	if !body.closed || int(underlying.Size())-underlying.Len() != maxKBKResponseBody+1 {
		t.Fatal("oversized streamed reply was not bounded and closed")
	}
}

func TestKbKPlanUsageDeadlineCoversBody(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		started := time.Now()
		var body *kbkTestBody
		source := fixtureKbKSource(t, func(req *http.Request) (*http.Response, error) {
			if d, ok := req.Context().Deadline(); !ok || !d.Equal(started.Add(5*time.Second)) {
				t.Fatal("missing adapter deadline")
			}
			r := fixtureKbKReply("")
			body = &kbkTestBody{Reader: kbkTestReadFunc(func(p []byte) (int, error) {
				<-req.Context().Done()
				// A late response that appears valid must still be unusable.
				return copy(p, fixtureReply), io.EOF
			})}
			r.Body = body
			return r, nil
		})
		got, err := source.ReadBoundBilling(t.Context(), fixtureBillingBinding())
		assertKbKUnverified(t, got, err)
		if body == nil || !body.closed || time.Since(started) != 5*time.Second {
			t.Fatal("deadline did not bound the streamed read and close the body")
		}
	})
}
