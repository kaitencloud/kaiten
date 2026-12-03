package svixcatalog

import (
	"bytes"
	"context"
	"crypto/sha256"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"regexp"
	"slices"
	"time"

	"github.com/spf13/cobra"

	"github.com/kaitencloud/kaiten/api/pkg/secretfile"
)

const (
	importPath   = "/api/v1/event-type/import/openapi"
	importBudget = 15 * time.Second
	maxReply     = 128 << 10
)

var (
	lowerSHA256 = regexp.MustCompile(`^[0-9a-f]{64}$`)
	svixToken   = regexp.MustCompile(`^[A-Za-z0-9._~+/-]+=*$`)
	errUnknown  = errors.New("Svix catalogue outcome unknown; inspect the bound environment before retrying")
)

// NewImportCommand is operator-only. It has no automatic callers or fallback
// to a management credential. Pin the environment key fingerprint out of band
// and run only after the previous catalogue owner has been fenced.
func NewImportCommand() *cobra.Command {
	return newImportCommand(&http.Client{
		Timeout: importBudget,
		Transport: &http.Transport{
			DialContext:            (&net.Dialer{Timeout: importBudget}).DialContext,
			TLSClientConfig:        &tls.Config{MinVersion: tls.VersionTLS12},
			TLSHandshakeTimeout:    importBudget,
			ResponseHeaderTimeout:  importBudget,
			DisableKeepAlives:      true,
			DisableCompression:     true,
			MaxResponseHeaderBytes: 16 << 10,
		},
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	})
}

func newImportCommand(client *http.Client) *cobra.Command {
	var path, pin, origin, keyFile, keyPin string
	var apply bool
	cmd := &cobra.Command{
		Use:   "svix-import-event-types",
		Short: "Upsert declared event types without archiving other types",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			if !apply {
				return errors.New("--apply is required; use svix-plan-event-types to inspect without writing")
			}
			if !supportedOrigin(origin) || !lowerSHA256.MatchString(pin) || !lowerSHA256.MatchString(keyPin) {
				return errors.New("supply an allowed Svix HTTPS API origin and two exact SHA-256 pins")
			}
			data, err := readLocalSpec(path)
			if err != nil {
				return err
			}
			if fmt.Sprintf("%x", sha256.Sum256(data)) != pin {
				return errors.New("OpenAPI release contract does not match approved SHA-256")
			}
			plan, err := decodeCatalog(data)
			if err != nil {
				return err
			}
			key, err := secretfile.Read(keyFile)
			if err != nil || len(key) < 16 || len(key) > 4096 || !svixToken.MatchString(key) || fmt.Sprintf("%x", sha256.Sum256([]byte(key))) != keyPin {
				return errors.New("Svix environment credential does not match approved key fingerprint")
			}
			changed, err := importCatalog(cmd.Context(), client, origin, key, data, plan.Names)
			if err != nil {
				return err
			}
			_, err = fmt.Fprintf(cmd.OutOrStdout(), "Svix catalogue updated: %d of %d declared event types modified; no replace-all\n", changed, len(plan.Names))
			return err
		},
	}
	cmd.Flags().BoolVar(&apply, "apply", false, "perform the operator-approved catalogue import")
	cmd.Flags().StringVar(&path, "spec", "", "local OpenAPI 3.1 release contract")
	cmd.Flags().StringVar(&pin, "spec-sha256", "", "SHA-256 of the exact release contract bytes")
	cmd.Flags().StringVar(&origin, "origin", "", "approved regional Svix HTTPS API origin")
	cmd.Flags().StringVar(&keyFile, "key-file", "", "mounted dedicated environment catalogue credential")
	cmd.Flags().StringVar(&keyPin, "key-sha256", "", "approved SHA-256 of the trimmed high-entropy environment key")
	return cmd
}

func supportedOrigin(origin string) bool {
	switch origin {
	case "https://api.svix.com", "https://api.us.svix.com", "https://api.eu.svix.com", "https://api.in.svix.com", "https://api.ca.svix.com", "https://api.au.svix.com":
		return true
	default:
		return false
	}
}

func importCatalog(ctx context.Context, client *http.Client, origin, key string, data []byte, names []string) (int, error) {
	body, err := json.Marshal(struct {
		SpecRaw    string `json:"specRaw"`
		ReplaceAll bool   `json:"replaceAll"`
	}{SpecRaw: string(data), ReplaceAll: false})
	if err != nil {
		return 0, err
	}
	ctx, cancel := context.WithTimeout(ctx, importBudget)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, origin+importPath, bytes.NewReader(body))
	if err != nil {
		return 0, errUnknown
	}
	req.Header.Set("Authorization", "Bearer "+key)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return 0, errUnknown
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusCreated {
		return 0, fmt.Errorf("Svix catalogue import returned HTTP %d; inspect the bound environment before retrying", resp.StatusCode)
	}
	reply, err := io.ReadAll(io.LimitReader(resp.Body, maxReply+1))
	if err != nil || len(reply) > maxReply || ctx.Err() != nil {
		return 0, errUnknown
	}
	var result struct {
		Data struct {
			Modified []string `json:"modified"`
		} `json:"data"`
	}
	if json.Unmarshal(reply, &result) != nil || result.Data.Modified == nil || len(result.Data.Modified) > len(names) {
		return 0, errUnknown
	}
	seen := make(map[string]bool, len(result.Data.Modified))
	for _, event := range result.Data.Modified {
		if _, known := slices.BinarySearch(names, event); !known || seen[event] {
			return 0, errUnknown
		}
		seen[event] = true
	}
	return len(seen), nil
}
