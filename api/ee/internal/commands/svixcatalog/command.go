// Package svixcatalog manages a Cloud release’s Svix catalogue from its local OpenAPI contract.
package svixcatalog

import (
	"bufio"
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"regexp"
	"slices"
	"strings"

	"github.com/goccy/go-yaml"
	"github.com/spf13/cobra"
)

const maxSpecBytes = 16 << 20

var eventType = regexp.MustCompile(`^com[.]kaiten[.][a-z][a-z0-9_]*([.][a-z][a-z0-9_]*)*[.]v[1-9][0-9]*[.][a-z][a-z0-9_]*$`)

type catalog struct {
	SHA256 string   `json:"specSha256"`
	Names  []string `json:"eventTypes"`
}

// NewCommand is offline-only. It does not configure Svix or read credentials.
func NewCommand() *cobra.Command {
	var path string
	cmd := &cobra.Command{
		Use:   "svix-plan-event-types",
		Short: "Inspect the webhook event types of a local OpenAPI release contract (offline only)",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			plan, err := readCatalog(path)
			if err != nil {
				return err
			}
			out := json.NewEncoder(cmd.OutOrStdout())
			out.SetIndent("", "  ")
			return out.Encode(plan)
		},
	}
	cmd.Flags().StringVar(&path, "spec", "", "local OpenAPI 3.1 JSON or YAML file (optionally gzipped)")
	_ = cmd.MarkFlagRequired("spec")
	return cmd
}

func readCatalog(path string) (catalog, error) {
	data, err := readLocalSpec(path)
	if err != nil {
		return catalog{}, err
	}
	return decodeCatalog(data)
}

func readLocalSpec(path string) ([]byte, error) {
	info, err := os.Stat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() > maxSpecBytes {
		return nil, errors.New("spec must be a local regular file no larger than 16 MiB")
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, errors.New("could not open the local OpenAPI file")
	}
	defer f.Close()
	opened, err := f.Stat()
	if err != nil || !os.SameFile(info, opened) {
		return nil, errors.New("the local OpenAPI file changed before it was opened")
	}
	in := bufio.NewReader(f)
	var reader io.Reader = in
	if magic, _ := in.Peek(2); len(magic) == 2 && magic[0] == 0x1f && magic[1] == 0x8b {
		gz, err := gzip.NewReader(in)
		if err != nil {
			return nil, errors.New("could not decompress the local OpenAPI file")
		}
		defer gz.Close()
		reader = gz
	}
	data, err := io.ReadAll(io.LimitReader(reader, maxSpecBytes+1))
	if err != nil || len(data) > maxSpecBytes {
		return nil, errors.New("could not read a bounded OpenAPI file")
	}
	return data, nil
}

func decodeCatalog(data []byte) (catalog, error) {
	var spec struct {
		Version  string                    `yaml:"openapi"`
		Webhooks map[string]map[string]any `yaml:"webhooks"`
	}
	decoder := yaml.NewDecoder(bytes.NewReader(data))
	if err := decoder.Decode(&spec); err != nil || !strings.HasPrefix(spec.Version, "3.1.") {
		return catalog{}, errors.New("expected an OpenAPI 3.1 document")
	}
	var extra any
	if err := decoder.Decode(&extra); !errors.Is(err, io.EOF) {
		return catalog{}, errors.New("expected a single OpenAPI document")
	}
	if len(spec.Webhooks) == 0 {
		return catalog{}, errors.New("OpenAPI document declares no webhook event types")
	}
	names := make([]string, 0, len(spec.Webhooks))
	for name, path := range spec.Webhooks {
		// Validate only the event catalog projection, not an entire OpenAPI
		// document. Do not resolve references or accept opaque external inputs.
		operation, ok := path["post"].(map[string]any)
		if !eventType.MatchString(name) || !ok || len(operation) == 0 {
			return catalog{}, errors.New("webhook event types must have a Kaiten name and a local POST operation")
		}
		names = append(names, name)
	}
	slices.Sort(names)
	return catalog{SHA256: fmt.Sprintf("%x", sha256.Sum256(data)), Names: names}, nil
}
