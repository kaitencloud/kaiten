// Package kbk is the control plane's instances as this deployment's own
// dogfooding credential reads and writes them: the KbK instance an organization
// of this fleet is (the one whose slug is the organization's id,
// externalid.DeriveOrganizationID) and its neighbours.
//
// The credential needs write:instances, which includes the reads. A fleet's zone
// credential holds it, and it reaches every instance of the KbK organization:
// which one to write is each caller's responsibility, from the principal of the
// request and never from what the request says.
package kbk

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"net/http"
	"strings"
	"time"

	sdk "github.com/kaitencloud/sdk-go"

	"github.com/kaitencloud/kaiten/api/pkg/secretfile"
)

const callTimeout = 10 * time.Second

// Instances reads and writes them through sdk-go. The client is built per call
// from the credential as it is on disk, as every reader of that credential
// does, so a rotation needs no restart.
type Instances struct {
	apiURL    string
	tokenFile string
	http      *http.Client
}

// New targets the control plane at apiURL, with the credential at tokenFile.
func New(apiURL, tokenFile string) *Instances {
	return &Instances{
		apiURL:    strings.TrimSuffix(strings.TrimSpace(apiURL), "/"),
		tokenFile: strings.TrimSpace(tokenFile),
		http:      &http.Client{Timeout: callTimeout},
	}
}

func (i *Instances) Get(ctx context.Context, slug string) (sdk.Instance, error) {
	client, err := i.client()
	if err != nil {
		return sdk.Instance{}, err
	}
	return client.Instances.Get(ctx, slug)
}

// Update replaces the instance whole; see InputFrom.
func (i *Instances) Update(ctx context.Context, slug string, input sdk.InstanceInput) error {
	client, err := i.client()
	if err != nil {
		return err
	}
	return client.Instances.Update(ctx, slug, input)
}

func (i *Instances) Create(ctx context.Context, input sdk.InstanceInput) (sdk.Instance, error) {
	client, err := i.client()
	if err != nil {
		return sdk.Instance{}, err
	}
	return client.Instances.Create(ctx, input)
}

// List reads every page of them.
func (i *Instances) List(ctx context.Context) ([]sdk.Instance, error) {
	client, err := i.client()
	if err != nil {
		return nil, err
	}
	return client.Instances.List(ctx, nil)
}

// IsNotFound and IsConflict read the control plane's answer in an error of any
// of the calls.
func IsNotFound(err error) bool { return answered(err, http.StatusNotFound) }
func IsConflict(err error) bool { return answered(err, http.StatusConflict) }

func answered(err error, status int) bool {
	var apiErr *sdk.Error
	return errors.As(err, &apiErr) && apiErr.StatusCode == status
}

func (i *Instances) client() (*sdk.Client, error) {
	if i.tokenFile == "" {
		return nil, errors.New("no dogfooding credential configured (SAAS_API_DOGFOODING_TOKEN_FILE)")
	}
	token, err := secretfile.Read(i.tokenFile)
	if err != nil {
		return nil, fmt.Errorf("read the dogfooding credential: %w", err)
	}
	if strings.TrimSpace(token) == "" {
		return nil, errors.New("the dogfooding credential is empty")
	}
	client, err := sdk.NewClient(i.apiURL, sdk.WithBearerToken(token), sdk.WithHTTPClient(i.http))
	if err != nil {
		return nil, fmt.Errorf("build the kbk client: %w", err)
	}
	return client, nil
}

// InputFrom copies every field PUT /instances/{instanceSlug} replaces out of the
// instance the API just returned: name, description, customer id, license id,
// deployment zone id, metadata, both license dates, and the slug itself. A
// caller then changes the one it means to, which is the single deliberate
// difference from "the instance as it is".
//
// All of them, because the body is a full replace and additionalProperties is
// false on it -- a field this input leaves at its zero value is a field the
// write clears. metadata in particular carries "owner" and "demo" (the sandbox
// marker the demo gate reads); the license dates decide where a usage window
// that follows the license starts, so moving one would open a fresh window.
//
// The fields the body does not publish -- status, lifecycle stage,
// integrations, the audit columns -- are untouched by the write and so are
// deliberately absent here; PATCH is the only way to reach the first two.
func InputFrom(inst sdk.Instance) sdk.InstanceInput {
	metadata := map[string]any{}
	if inst.Metadata != nil {
		metadata = maps.Clone(*inst.Metadata)
	}

	return sdk.InstanceInput{
		Name:             inst.Name,
		Description:      inst.Description,
		CustomerID:       inst.CustomerId,
		LicenseID:        inst.LicenseId,
		DeploymentZoneID: inst.DeploymentZoneId,
		Metadata:         metadata,
		StartLicenseDate: inst.StartLicenseDate,
		EndLicenseDate:   inst.EndLicenseDate,
		Slug:             inst.Slug,
	}
}
