// Package entitlementcheck spends and returns an organization's allowance on the KbK:
// whether its licence lets it have one more of something, enforced by the KbK as the
// usage is reported.
//
// This is Kaiten Cloud using Kaiten the way a customer's product does. Its customers
// are the KbK's customers, their organizations its instances, and what they bought
// their licences; this service, the product, reports to the KbK through the SDK what
// it is about to spend for the organization, and the KbK refuses the report when the
// licence's allowance is used up. What each licence allows is data in the KbK,
// managed in its console, and nothing here decides it. It is the report Core's own
// dogfooding Reporter makes before every create it gates.
//
// # The same credential, against the same kaiten, as flagcheck
//
// The licences live in the KbK's Dogfooding organization, beside the flags flagcheck
// evaluates, so the report goes to the same place (config.Kaiten.ControlPlaneAPIURL)
// with the same Dogfooding-scoped credential (SAAS_API_DOGFOODING_TOKEN_FILE). On a
// fleet that credential is the fleet's zone token, whose write:instances is what a
// usage report needs. On the vendor deployment it is saas-api's own, minted with
// write:instances for the same reason.
//
// The organization is named by its internal id: the KbK slugs the instance that
// fronts an organization with that UUID, which is what kaiten's reporter meters by
// and what onboarding renames the instance to. The vendor's own organization is no
// exception: the KbK bootstrap registers it as an instance on the Kaiten licence,
// like any customer.
//
// # Three answers, not two
//
// Consume answers allowed, refused, or an error. Refused is the licence saying no,
// and comes in two kinds the caller tells apart with errors.Is: the allowance is used
// up (sdk.ErrThresholdExceeded), or the organization has none at all
// (ErrNotLicensed) -- the KbK has no instance for it, or its licence does not grant
// the entitlement. Anything else that keeps the KbK from answering is an error, never
// a refusal: a caller fails closed on it and retries, and only ever acts on a "no"
// the licence actually said.
//
// Entitled reads rather than spends: whether the licence grants any of the
// entitlement at all, a grant of 0 or none being a no. The same KbK failures are
// errors there too.
//
// # The credential is re-read per call
//
// The token file is read on every call rather than once at startup, as onboarding
// reads its own. The credential is a child of the platform token: rotating the parent
// cascade-revokes it, the bootstrap writes a replacement into the same file, and a
// value captured at startup would keep presenting the revoked one.
package entitlementcheck

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/dogfooding"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"
	"github.com/kaitencloud/kaiten/api/pkg/secretfile"
	sdk "github.com/kaitencloud/sdk-go"
)

// ErrNotLicensed is the KbK answering that the organization has no allowance of the
// entitlement at all: no instance fronts it, or its licence does not grant the slug.
var ErrNotLicensed = errors.New("entitlementcheck: the organization's licence grants no such entitlement")

// readTimeout bounds one report. A request waits on it, so it is short: the KbK being
// slow is answered like the KbK being down, by the caller's fail-closed path.
const readTimeout = 5 * time.Second

// LocalUsage is the vendor role's in-process authority. The same Dogfooding
// credential is read by Checker and resolved independently at each operation.
type LocalUsage interface {
	ReportUsage(ctx context.Context, bearer, instance, entitlement string, delta float64, key string) (string, error)
	UsageLimit(ctx context.Context, bearer, instance, entitlement string) (*float64, error)
}

// Checker spends and returns an organization's quota on the KbK.
type Checker struct {
	local     LocalUsage
	apiURL    string
	tokenFile string

	// One client for the process, so every read reuses the connection pool; only the
	// credential is re-read.
	httpClient *http.Client
}

// New builds a Checker that reports to the kaiten at apiURL, with the credential
// stored at tokenFile.
//
// A missing file is not an error here, as in flagcheck: the bootstrap that writes it
// can lag this process, and every report until it lands fails as one that could not
// reach the licence. Having no path at all is an error, because then nothing ever will.
func New(apiURL, tokenFile string) (*Checker, error) {
	apiURL = strings.TrimSpace(apiURL)
	if apiURL == "" {
		return nil, errors.New("entitlementcheck: kaiten API URL is required")
	}

	return newChecker(apiURL, tokenFile, nil)
}

func NewLocal(tokenFile string, usage LocalUsage) (*Checker, error) {
	return newChecker("", tokenFile, usage)
}

func newChecker(apiURL, tokenFile string, local LocalUsage) (*Checker, error) {
	tokenFile = strings.TrimSpace(tokenFile)
	if tokenFile == "" {
		return nil, errors.New("entitlementcheck: dogfooding token file is required")
	}

	return &Checker{
		local:      local,
		apiURL:     apiURL,
		tokenFile:  tokenFile,
		httpClient: &http.Client{Timeout: readTimeout},
	}, nil
}

// WebhookEventKey names an effect identically in both delivery roles. The
// effect prefix separates meter debits from provider requests.
func WebhookEventKey(effect, organizationID, eventID string) string {
	identity := fmt.Appendf(nil, "%q:%q", strings.TrimSpace(organizationID), eventID)
	return fmt.Sprintf("webhook-delivery:%s:%x", effect, sha256.Sum256(identity))
}

// ConsumeWebhookEvent debits one logical event, not one delivery attempt.
// The local or remote usage authority must support keyed numeric usage reports.
func (c *Checker) ConsumeWebhookEvent(ctx context.Context, organizationID, eventID string) error {
	if strings.TrimSpace(eventID) == "" {
		return errors.New("entitlementcheck: webhook event ID is required")
	}
	key := WebhookEventKey("debit", organizationID, eventID)
	// Nothing acting for no organization has a licence to count against.
	organizationID = strings.TrimSpace(organizationID)
	if organizationID == "" {
		return errors.New("entitlementcheck: no organization to report usage for")
	}

	token, err := c.credential()
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, readTimeout)
	defer cancel()

	confirmed, err := c.reportWebhookUsage(ctx, token, organizationID, key)
	if err == nil && confirmed != key {
		return errors.New("entitlementcheck: usage authority did not confirm the webhook idempotency key")
	}
	if err == nil {
		return nil
	}

	if status, code := refusal(err); status == http.StatusNotFound &&
		code == "ReportEntitlementUsageMetric.ContextNotFound" {
		return fmt.Errorf("report webhook usage: %w: %w", ErrNotLicensed, err)
	}

	return fmt.Errorf("report webhook usage: %w", err)
}

func (c *Checker) reportWebhookUsage(ctx context.Context, token, organizationID, key string) (string, error) {
	if c.local != nil {
		return c.local.ReportUsage(ctx, token, organizationID, dogfooding.WebhookEntitlementSlug, 1, key)
	}
	client, err := c.client(token)
	if err != nil {
		return "", err
	}
	result, err := client.Instances.ReportEntitlementUsage(ctx, organizationID, dogfooding.WebhookEntitlementSlug, sdk.UsageReportInput{
		Value: 1, TransactionID: key,
	})
	return result.TransactionID, err
}

func refusal(err error) (int, string) {
	var remote *sdk.Error
	if errors.As(err, &remote) {
		return remote.StatusCode, remote.Code
	}
	return apierrors.GetHTTPStatus(err), apierrors.GetCode(err)
}

// Entitled reports whether the licence of the organization the identity provider
// names externalOrganizationID grants it any of entitlementSlug -- see Granted.
func (c *Checker) Entitled(ctx context.Context, externalOrganizationID, entitlementSlug string) (bool, error) {
	// A caller acting for no organization has no licence to read.
	if strings.TrimSpace(externalOrganizationID) == "" {
		return false, nil
	}

	return c.Granted(ctx, externalid.DeriveOrganizationID(externalOrganizationID).String(), entitlementSlug)
}

// Granted reports whether the licence of the organization whose internal id is
// organizationID grants it any of entitlementSlug: a grant other than 0, the
// unlimited -1 included. Reading it spends nothing.
//
// No grant is a no as well as a 0: the KbK answers 404 for an organization it has no
// instance for and for a licence that does not grant the slug, and a grant with no
// value comes back with no limit. Anything else that keeps the KbK from answering is
// an error, never a no.
func (c *Checker) Granted(ctx context.Context, organizationID, entitlementSlug string) (bool, error) {
	return c.granted(ctx, organizationID, entitlementSlug, false)
}

// GrantedForReplay accepts only the usage API's typed missing-instance and
// missing-grant errors as no allowance. A routing error is not a licence decision.
func (c *Checker) GrantedForReplay(ctx context.Context, organizationID, entitlementSlug string) (bool, error) {
	return c.granted(ctx, organizationID, entitlementSlug, true)
}

func (c *Checker) granted(ctx context.Context, organizationID, entitlementSlug string, strict bool) (bool, error) {
	organizationID = strings.TrimSpace(organizationID)
	if organizationID == "" {
		return false, nil
	}

	token, err := c.credential()
	if err != nil {
		return false, err
	}

	ctx, cancel := context.WithTimeout(ctx, readTimeout)
	defer cancel()

	limit, err := c.usageLimit(ctx, token, organizationID, entitlementSlug)
	if err != nil {
		if status, code := refusal(err); status == http.StatusNotFound &&
			(!strict || code == "GetEntitlementUsageMetrics.InstanceNotFound" || code == "GetEntitlementUsageMetrics.EntitlementNotAssigned") {
			return false, nil
		}

		return false, fmt.Errorf("read %q entitlement: %w", entitlementSlug, err)
	}

	return limit != nil && *limit != 0, nil
}

func (c *Checker) usageLimit(ctx context.Context, token, organizationID, entitlementSlug string) (*float64, error) {
	if c.local != nil {
		return c.local.UsageLimit(ctx, token, organizationID, entitlementSlug)
	}
	client, err := c.client(token)
	if err != nil {
		return nil, err
	}
	usage, err := client.Instances.GetEntitlementUsageMetric(ctx, organizationID, entitlementSlug)
	if err != nil || usage.Limit == nil {
		return nil, err
	}

	// A quota read as anything but a number is a catalogue mistake, refused rather
	// than coerced into a yes or a no nobody configured.
	limit, err := usage.Limit.AsNumberEntitlementValue()
	if err != nil {
		return nil, fmt.Errorf("entitlement %q is not a NUMBER entitlement: %w", entitlementSlug, err)
	}

	return &limit.Value, nil
}

func (c *Checker) credential() (string, error) {
	token, err := secretfile.Read(c.tokenFile)
	if err != nil {
		return "", fmt.Errorf("read dogfooding credential from %s: %w", c.tokenFile, err)
	}
	if token == "" {
		return "", fmt.Errorf("dogfooding credential at %s is empty", c.tokenFile)
	}

	return token, nil
}

func (c *Checker) client(token string) (*sdk.Client, error) {
	client, err := sdk.NewClient(c.apiURL, sdk.WithBearerToken(token), sdk.WithHTTPClient(c.httpClient))
	if err != nil {
		return nil, fmt.Errorf("build kaiten client: %w", err)
	}

	return client, nil
}
