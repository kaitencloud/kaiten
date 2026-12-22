package main

import (
	"bytes"
	"errors"
	"log/slog"
	"strings"
	"testing"

	"github.com/spf13/cobra"
)

// commandTree is the shape of Core's tree that noteStripeAppTokens finds:
// organization delete, which fails when told to.
func commandTree(fail error, ran *[]string) *cobra.Command {
	root := &cobra.Command{Use: "kaiten-admin-tools", SilenceUsage: true, SilenceErrors: true}
	organization := &cobra.Command{Use: "organization"}
	del := &cobra.Command{
		Use:     "delete",
		Long:    "Delete an organization.",
		RunE:    func(*cobra.Command, []string) error { return fail },
		PostRun: func(*cobra.Command, []string) { *ran = append(*ran, "core") },
	}
	organization.AddCommand(del)
	root.AddCommand(organization)
	return root
}

func captureWarnings(t *testing.T) *bytes.Buffer {
	t.Helper()
	var buf bytes.Buffer
	previous := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&buf, nil)))
	t.Cleanup(func() { slog.SetDefault(previous) })
	return &buf
}

func TestOrganizationDeleteSaysTheStripeAppTokensAreLeft(t *testing.T) {
	logs := captureWarnings(t)
	var ran []string
	root := commandTree(nil, &ran)
	noteStripeAppTokens(root)
	root.SetArgs([]string{"organization", "delete"})

	if err := root.Execute(); err != nil {
		t.Fatal(err)
	}

	del, _, _ := root.Find([]string{"organization", "delete"})
	if !strings.HasPrefix(del.Long, "Delete an organization.") || !strings.Contains(del.Long, stripeAppTokensPath) {
		t.Fatalf("the help keeps Core's text and names the tokens' path; got %q", del.Long)
	}
	if len(ran) != 1 {
		t.Fatalf("Core's own PostRun still runs; got %v", ran)
	}
	for _, want := range []string{"level=WARN", "Stripe App's OAuth tokens", "kaiten.integration.billing.stripe/oauth"} {
		if !strings.Contains(logs.String(), want) {
			t.Fatalf("want %q in the logs; got %q", want, logs.String())
		}
	}
}

func TestAFailedOrganizationDeleteSaysNothingOfTheTokens(t *testing.T) {
	logs := captureWarnings(t)
	var ran []string
	root := commandTree(errors.New("organization not found"), &ran)
	noteStripeAppTokens(root)
	root.SetArgs([]string{"organization", "delete"})

	if err := root.Execute(); err == nil {
		t.Fatal("want the deletion's error")
	}

	if logs.Len() != 0 {
		t.Fatalf("nothing was deleted, nothing is said; got %q", logs.String())
	}
}

func TestATreeWithoutOrganizationDeleteIsLeftAlone(t *testing.T) {
	root := &cobra.Command{Use: "kaiten-admin-tools"}
	root.AddCommand(&cobra.Command{Use: "organization"})

	noteStripeAppTokens(root)

	organization, _, _ := root.Find([]string{"organization"})
	if organization.Long != "" || organization.PostRun != nil {
		t.Fatal("only organization delete is noted")
	}
}
