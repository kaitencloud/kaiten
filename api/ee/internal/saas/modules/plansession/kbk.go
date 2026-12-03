package plansession

import (
	"context"
	"errors"
	"fmt"
	"math"
	"net/http"
	"strings"
	"time"

	"github.com/kaitencloud/kaiten/api/pkg/secretfile"
	sdk "github.com/kaitencloud/sdk-go"
)

// kbkClient is kbk on the control plane, through sdk-go: the instance read, and
// the customer session (Billing.CustomerSessions, from sdk-go v0.2.0). The
// client is built per call from the dogfooding credential as it is on disk, as
// every reader of that credential does, so a rotation needs no restart.
type kbkClient struct {
	apiURL    string
	tokenFile string
	http      *http.Client
}

func (k *kbkClient) instanceCustomer(ctx context.Context, instanceSlug string) (string, error) {
	client, err := k.client()
	if err != nil {
		return "", err
	}

	instance, err := client.Instances.Get(ctx, instanceSlug)
	if err != nil {
		return "", notFound(err)
	}
	if instance.CustomerSlug == nil || *instance.CustomerSlug == "" {
		return "", fmt.Errorf("kbk instance %s names no customer", instanceSlug)
	}

	return *instance.CustomerSlug, nil
}

func (k *kbkClient) createSession(ctx context.Context, customerSlug, instanceSlug string, ttl time.Duration) (Session, error) {
	client, err := k.client()
	if err != nil {
		return Session{}, err
	}

	seconds := int64(ttl / time.Second)
	if seconds < 1 || seconds > math.MaxInt32 {
		return Session{}, fmt.Errorf("session ttl %s is out of range", ttl)
	}
	ttlSeconds := int32(seconds)
	created, err := client.Billing.CustomerSessions.Create(ctx, sdk.CustomerSessionDraft{
		CustomerSlug: customerSlug,
		InstanceSlug: &instanceSlug,
		TtlSeconds:   &ttlSeconds,
	})
	if err != nil {
		return Session{}, notFound(err)
	}
	if created.Token == "" {
		return Session{}, errors.New("kbk answered a customer session without a token")
	}

	return Session{Token: created.Token, ExpiresAt: created.ExpiresAt}, nil
}

// client authenticates with the dogfooding credential as it is on disk now.
func (k *kbkClient) client() (*sdk.Client, error) {
	if k.tokenFile == "" {
		return nil, errors.New("no dogfooding credential configured (SAAS_API_DOGFOODING_TOKEN_FILE)")
	}
	token, err := secretfile.Read(k.tokenFile)
	if err != nil {
		return nil, fmt.Errorf("read the dogfooding credential: %w", err)
	}
	if strings.TrimSpace(token) == "" {
		return nil, errors.New("the dogfooding credential is empty")
	}

	client, err := sdk.NewClient(k.apiURL, sdk.WithBearerToken(token), sdk.WithHTTPClient(k.http))
	if err != nil {
		return nil, fmt.Errorf("build the kbk client: %w", err)
	}

	return client, nil
}

// notFound is errNotFound for a 404, and err otherwise.
func notFound(err error) error {
	var apiErr *sdk.Error
	if errors.As(err, &apiErr) && apiErr.StatusCode == http.StatusNotFound {
		return errNotFound
	}

	return err
}
