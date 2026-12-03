package onboarding

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	sdk "github.com/kaitencloud/sdk-go"

	"github.com/kaitencloud/kaiten/api/pkg/secretfile"
)

// kbkCheckoutCore is checkoutCore on KbK, with the onboarding writer's
// credential, re-read per call (coreCredential).
//
// Instances, zones and customers go through sdk-go. The checkout sessions and
// the subscription's cancel are billing routes sdk-go does not map yet (its
// v0.1.0 predates billing), so those three calls are made here, against the
// same base URL and with the same bearer: KAITEN_API_URL ends in /api, and the
// paths below are relative to it as sdk-go's are.
type kbkCheckoutCore struct {
	credential coreCredential
	http       *http.Client
}

func newCheckoutCore(apiURL, tokenFile string) *kbkCheckoutCore {
	return &kbkCheckoutCore{credential: newCoreCredential(apiURL, tokenFile), http: &http.Client{Timeout: 30 * time.Second}}
}

// checkoutSessionPageSize is the most GET /checkout-sessions answers at once.
const checkoutSessionPageSize = 200

func (c *kbkCheckoutCore) checkoutSession(ctx context.Context, sessionID string) (checkoutSession, error) {
	var session checkoutSession
	_, err := c.call(ctx, http.MethodGet, "/checkout-sessions/"+url.PathEscape(sessionID), nil, &session)

	return session, err
}

func (c *kbkCheckoutCore) completedCheckoutSessions(ctx context.Context) ([]checkoutSession, error) {
	var out []checkoutSession
	cursor := ""
	for {
		query := url.Values{"status": {checkoutStatusCompleted}, "limit": {fmt.Sprint(checkoutSessionPageSize)}}
		if cursor != "" {
			query.Set("cursor", cursor)
		}
		var page struct {
			Items      []checkoutSession `json:"items"`
			NextCursor *string           `json:"nextCursor"`
			HasMore    bool              `json:"hasMore"`
		}
		if _, err := c.call(ctx, http.MethodGet, "/checkout-sessions?"+query.Encode(), nil, &page); err != nil {
			return nil, err
		}
		out = append(out, page.Items...)
		if !page.HasMore || page.NextCursor == nil || *page.NextCursor == "" {
			return out, nil
		}
		cursor = *page.NextCursor
	}
}

func (c *kbkCheckoutCore) instance(ctx context.Context, slug string) (sdk.Instance, error) {
	client, err := c.credential.client()
	if err != nil {
		return sdk.Instance{}, err
	}
	inst, err := client.Instances.Get(ctx, slug)
	if isCoreNotFound(err) {
		return sdk.Instance{}, errCoreNotFound
	}

	return inst, err
}

func (c *kbkCheckoutCore) zone(ctx context.Context, slug string) (sdk.DeploymentZone, error) {
	client, err := c.credential.client()
	if err != nil {
		return sdk.DeploymentZone{}, err
	}

	return client.DeploymentZones.Get(ctx, slug)
}

func (c *kbkCheckoutCore) updateInstance(ctx context.Context, slug string, input sdk.InstanceInput) error {
	client, err := c.credential.client()
	if err != nil {
		return err
	}

	return client.Instances.Update(ctx, slug, input)
}

// cancelSubscription cancels at once (§9.3): a trial ends with nothing
// charged, a live period with its FINAL invoice. An instance never subscribed
// (404) or already canceled (409 .NotActive) has nothing to cancel.
func (c *kbkCheckoutCore) cancelSubscription(ctx context.Context, instanceSlug string) error {
	status, err := c.call(ctx, http.MethodPost, "/instances/"+url.PathEscape(instanceSlug)+"/billing/cancel",
		map[string]any{"mode": "IMMEDIATE"}, nil)
	var refusal *coreRefusal
	switch {
	case errors.Is(err, errCoreNotFound):
		return nil
	case status == http.StatusConflict && errors.As(err, &refusal) && refusal.Code == "CancelSubscription.NotActive":
		return nil
	}

	return err
}

func (c *kbkCheckoutCore) deleteInstance(ctx context.Context, slug string) error {
	client, err := c.credential.client()
	if err != nil {
		return err
	}
	if err := client.Instances.Delete(ctx, slug); err != nil && !isCoreNotFound(err) {
		return err
	}

	return nil
}

func (c *kbkCheckoutCore) deleteCustomer(ctx context.Context, slug string) error {
	client, err := c.credential.client()
	if err != nil {
		return err
	}
	if err := client.Customers.Delete(ctx, slug); err != nil && !isCoreNotFound(err) {
		return err
	}

	return nil
}

// coreRefusal is a Core problem answer: its status and its domain code.
type coreRefusal struct {
	Status int    `json:"status"`
	Code   string `json:"code"`
	Detail string `json:"detail"`
}

func (r *coreRefusal) Error() string {
	return fmt.Sprintf("kbk answered %d %s: %s", r.Status, r.Code, r.Detail)
}

// call makes one request to KbK and decodes its answer into out. A 404 is
// errCoreNotFound; any other answer from 300 up is a *coreRefusal.
func (c *kbkCheckoutCore) call(ctx context.Context, method, path string, body, out any) (int, error) {
	if c.credential.tokenFile == "" {
		return 0, errors.New("no kbk credential configured (SAAS_API_ONBOARDING_KBK_TOKEN_FILE)")
	}
	token, err := secretfile.Read(c.credential.tokenFile)
	if err != nil {
		return 0, fmt.Errorf("read kbk credential from %s: %w", c.credential.tokenFile, err)
	}
	if strings.TrimSpace(token) == "" {
		return 0, fmt.Errorf("kbk credential at %s is empty", c.credential.tokenFile)
	}

	var reader io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			return 0, err
		}
		reader = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, c.credential.apiURL+path, reader)
	if err != nil {
		return 0, err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}

	resp, err := c.http.Do(req)
	if err != nil {
		return 0, fmt.Errorf("%s %s: %w", method, path, err)
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode == http.StatusNotFound {
		return resp.StatusCode, errCoreNotFound
	}
	if resp.StatusCode >= http.StatusMultipleChoices {
		refusal := &coreRefusal{Status: resp.StatusCode}
		raw, _ := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
		if json.Unmarshal(raw, refusal) != nil || refusal.Status == 0 {
			refusal.Status = resp.StatusCode
		}

		return resp.StatusCode, refusal
	}
	if out == nil {
		return resp.StatusCode, nil
	}
	if err := json.NewDecoder(resp.Body).Decode(out); err != nil {
		return resp.StatusCode, fmt.Errorf("decode %s %s: %w", method, path, err)
	}

	return resp.StatusCode, nil
}
