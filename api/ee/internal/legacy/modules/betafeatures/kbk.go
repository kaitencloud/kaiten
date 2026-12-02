package betafeatures

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/kaitencloud/kaiten/api/pkg/secretfile"
	sdk "github.com/kaitencloud/sdk-go"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/beta"
)

// kbkClient is kbk on the control plane, through sdk-go: the flag read, the
// instance read, and the metadata merge (Instances.PatchMetadata). The client is
// built per call from the dogfooding credential as it is on disk, as every
// reader of that credential does, so a rotation needs no restart.
type kbkClient struct {
	apiURL    string
	tokenFile string
	http      *http.Client
}

func (k *kbkClient) flagStage(ctx context.Context, flagSlug string) (string, error) {
	client, err := k.client()
	if err != nil {
		return "", err
	}

	flag, err := client.FeatureFlags.Get(ctx, flagSlug)
	if err != nil {
		return "", classify(err)
	}

	// A stage that is not a string is no stage.
	stage, _ := flag.Metadata[beta.StageMetadataKey].(string)

	return stage, nil
}

func (k *kbkClient) betaLists(ctx context.Context, instanceSlug string) (betaLists, error) {
	client, err := k.client()
	if err != nil {
		return betaLists{}, err
	}

	instance, err := client.Instances.Get(ctx, instanceSlug)
	if err != nil {
		return betaLists{}, classify(err)
	}

	var metadata map[string]any
	if instance.Metadata != nil {
		metadata = *instance.Metadata
	}
	optIn, err := slugList(metadata, beta.OptInMetadataKey)
	if err != nil {
		return betaLists{}, fmt.Errorf("kbk instance %s: %w", instanceSlug, err)
	}
	optOut, err := slugList(metadata, beta.OptOutMetadataKey)
	if err != nil {
		return betaLists{}, fmt.Errorf("kbk instance %s: %w", instanceSlug, err)
	}

	return betaLists{optIn: optIn, optOut: optOut}, nil
}

func (k *kbkClient) writeBetaLists(ctx context.Context, instanceSlug string, lists betaLists) error {
	client, err := k.client()
	if err != nil {
		return err
	}

	// Both keys in one merge, each list whole: an empty list is written as []
	// rather than removed, a nil value being what removes a key.
	err = client.Instances.PatchMetadata(ctx, instanceSlug, map[string]any{
		beta.OptInMetadataKey:  nonNil(lists.optIn),
		beta.OptOutMetadataKey: nonNil(lists.optOut),
	})
	if err != nil {
		return classify(err)
	}

	return nil
}

// slugList reads the list key of metadata: empty when absent or null, an error
// when it holds anything but a list of strings.
func slugList(metadata map[string]any, key string) ([]string, error) {
	value, ok := metadata[key]
	if !ok || value == nil {
		return nil, nil
	}

	items, ok := value.([]any)
	if !ok {
		return nil, fmt.Errorf("metadata %s is a %T, not a list", key, value)
	}
	slugs := make([]string, 0, len(items))
	for _, item := range items {
		slug, ok := item.(string)
		if !ok {
			return nil, fmt.Errorf("metadata %s holds a %T, not a flag slug", key, item)
		}
		slugs = append(slugs, slug)
	}

	return slugs, nil
}

func nonNil(list []string) []string {
	if list == nil {
		return []string{}
	}

	return list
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

// classify is errNotFound for a 404, errRefused (wrapping err) for a metadata
// validation refusal, and err otherwise.
func classify(err error) error {
	var apiErr *sdk.Error
	if !errors.As(err, &apiErr) {
		return err
	}
	switch {
	case apiErr.StatusCode == http.StatusNotFound:
		return errNotFound
	case apiErr.StatusCode == http.StatusUnprocessableEntity && apiErr.Code == "MetadataValidation.Failed":
		return fmt.Errorf("%w: %w", errRefused, err)
	default:
		return err
	}
}
