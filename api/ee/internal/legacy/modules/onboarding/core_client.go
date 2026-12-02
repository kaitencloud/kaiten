package onboarding

import (
	"errors"
	"fmt"
	"strings"

	"github.com/kaitencloud/kaiten/api/pkg/secretfile"
	sdk "github.com/kaitencloud/sdk-go"
)

// coreCredential names kaiten's Core API and the file holding the credential
// this module authenticates to it with.
//
// # The credential is re-read, not captured
//
// The token is named by a path and read on every call, the same contract
// svixVerifier has with its signing secret and flagcheck has with its own
// credential. This one is a child of the platform credential, so rotating the
// parent cascade-revokes it and kbk-bootstrap mints a replacement into the same
// file; a process holding the old string would present a revoked credential
// until it restarted, and every call would 401.
//
// Shared by the two readers that need Core -- the rename in
// instance_service.go and the zone lookup in routing.go -- so that "how this
// module talks to Core" is stated once. Two copies of it would be two chances
// to forget the re-read.
type coreCredential struct {
	apiURL    string
	tokenFile string
}

func newCoreCredential(apiURL, tokenFile string) coreCredential {
	return coreCredential{
		apiURL:    strings.TrimSuffix(strings.TrimSpace(apiURL), "/"),
		tokenFile: strings.TrimSpace(tokenFile),
	}
}

// client builds a Core client against a freshly read credential.
func (c coreCredential) client() (*sdk.Client, error) {
	if c.tokenFile == "" {
		return nil, errors.New("no kbk credential configured (SAAS_API_ONBOARDING_KBK_TOKEN_FILE)")
	}

	token, err := secretfile.Read(c.tokenFile)
	if err != nil {
		return nil, fmt.Errorf("read kbk credential from %s: %w", c.tokenFile, err)
	}
	if token == "" {
		return nil, fmt.Errorf("kbk credential at %s is empty", c.tokenFile)
	}

	client, err := sdk.NewClient(c.apiURL, sdk.WithBearerToken(token))
	if err != nil {
		return nil, fmt.Errorf("build kaiten core client for %s: %w", c.apiURL, err)
	}

	return client, nil
}
