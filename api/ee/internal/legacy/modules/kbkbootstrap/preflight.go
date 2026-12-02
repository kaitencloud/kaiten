package kbkbootstrap

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
)

// ErrCoreTooOld is returned when the Core this bootstrap would converge cannot delete
// an entitlement that has been reported against. Converging against it would fail
// partway through: the grants and the unused entitlements would be gone, the rest
// would not, and an older Core would still be gating creates on what was deleted.
var ErrCoreTooOld = errors.New("the Core API cannot retire a reported-against entitlement yet: upgrade kaiten before running this bootstrap")

// entitlementDeletePath is the operation whose contract says whether Core deletes an
// entitlement's usage with it: the Core that does also answers 409 for one a licence
// still grants, and declares it. Before that, the delete failed on a foreign key and
// declared no 409.
const entitlementDeletePath = "/entitlements/{entitlementSlug}"

// RequireConvergenceSupport reads the running Core's own OpenAPI contract and refuses
// to let the convergence start unless that Core can carry it through.
//
// This is what makes the order of two Helm releases safe to get wrong. The saas-api
// release's bootstrap Job runs pre-upgrade, against whatever kaiten is serving at
// that moment, and nothing in Helm guarantees kaiten was upgraded first. A bootstrap
// that checks before its first write fails the upgrade with nothing changed; one that
// does not finds out on the first entitlement with usage, halfway through.
//
// The contract rather than a version: Core publishes no version, and the contract is
// exactly the statement of what the running binary does. It is public -- the gateway
// serves it unauthenticated in every deployment -- so this needs no credential.
func RequireConvergenceSupport(ctx context.Context, httpClient *http.Client, coreAPIURL string) error {
	url := strings.TrimSuffix(strings.TrimSpace(coreAPIURL), "/") + "/openapi.json"

	request, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return fmt.Errorf("build the Core contract request: %w", err)
	}

	response, err := httpClient.Do(request)
	if err != nil {
		return fmt.Errorf("read the Core contract at %s: %w", url, err)
	}
	defer func() { _ = response.Body.Close() }()

	if response.StatusCode != http.StatusOK {
		return fmt.Errorf("read the Core contract at %s: status %d", url, response.StatusCode)
	}

	var contract struct {
		Paths map[string]map[string]struct {
			Responses map[string]json.RawMessage `json:"responses"`
		} `json:"paths"`
	}
	if err := json.NewDecoder(response.Body).Decode(&contract); err != nil {
		return fmt.Errorf("decode the Core contract at %s: %w", url, err)
	}

	operation, ok := contract.Paths[entitlementDeletePath]["delete"]
	if !ok {
		return fmt.Errorf("the Core contract at %s declares no DELETE %s", url, entitlementDeletePath)
	}

	statuses := make([]string, 0, len(operation.Responses))
	for status := range operation.Responses {
		statuses = append(statuses, status)
	}
	if !slices.Contains(statuses, "409") {
		return ErrCoreTooOld
	}

	return nil
}
