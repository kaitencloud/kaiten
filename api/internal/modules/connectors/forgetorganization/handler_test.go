package forgetorganization_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/connectorhooks"
	"github.com/kaitencloud/kaiten/api/internal/modules/connectors/forgetorganization"
	"github.com/kaitencloud/kaiten/api/internal/modules/connectors/infrastructure/db"
	connectorsettings "github.com/kaitencloud/kaiten/api/internal/modules/connectors/settings"
)

const (
	basePath = "kaiten/connectors"
	attio    = "kaiten.integration.crm.attio"
	stripe   = "kaiten.integration.billing.stripe"
	// hookOnly has hooks and no registration, as a connector whose row a
	// database reset removed would.
	hookOnly = "kaiten.integration.other"
)

type lister struct {
	names []string
	err   error
	calls int
}

func (l *lister) ListConnectors(context.Context) ([]db.Connector, error) {
	l.calls++
	if l.err != nil {
		return nil, l.err
	}
	out := make([]db.Connector, 0, len(l.names))
	for _, name := range l.names {
		out = append(out, db.Connector{Name: name})
	}
	return out, nil
}

// deletedHooks records what SettingsDeleted is asked to forget, and fails
// when told to.
type deletedHooks struct {
	forgotten []uuid.UUID
	err       error
}

func (h *deletedHooks) PrepareSettings(_ context.Context, _ uuid.UUID, merged, _ map[string]any) (map[string]any, error) {
	return merged, nil
}

func (h *deletedHooks) ValidateSettings(context.Context, uuid.UUID, map[string]any, map[string]any) error {
	return nil
}

func (h *deletedHooks) SettingsStored(context.Context, uuid.UUID, map[string]any) error { return nil }

func (h *deletedHooks) SettingsDeleted(_ context.Context, organizationID uuid.UUID) error {
	h.forgotten = append(h.forgotten, organizationID)
	return h.err
}

func (h *deletedHooks) CanDeactivate(context.Context, uuid.UUID, string) error { return nil }

func (h *deletedHooks) Activated(context.Context, uuid.UUID, map[string]any) error { return nil }

func (h *deletedHooks) Deactivated(context.Context, uuid.UUID, map[string]any) error { return nil }

func fakeVault(t *testing.T) string {
	t.Helper()
	file := filepath.Join(t.TempDir(), "vault.json")
	t.Setenv("VAULT_ADDR", "")
	t.Setenv("VAULT_FAKE_FILE_PATH", file)
	return file
}

func storedPaths(t *testing.T, file string) []string {
	t.Helper()
	raw, err := os.ReadFile(file)
	require.NoError(t, err)
	var store map[string]any
	require.NoError(t, json.Unmarshal(raw, &store))
	paths := make([]string, 0, len(store))
	for path := range store {
		paths = append(paths, path)
	}
	slices.Sort(paths)
	return paths
}

type fixture struct {
	file       string
	org, other uuid.UUID
	connectors *lister
	stripe     *deletedHooks
	hookOnly   *deletedHooks
	useCase    *forgetorganization.UseCase
}

// newFixture stores settings of every connector for the organization and for
// a neighbour.
func newFixture(t *testing.T) *fixture {
	t.Helper()
	f := &fixture{
		file: fakeVault(t), org: uuid.New(), other: uuid.New(),
		connectors: &lister{names: []string{attio, stripe}},
		stripe:     &deletedHooks{}, hookOnly: &deletedHooks{},
	}
	store := connectorsettings.NewStore(basePath)
	for _, org := range []uuid.UUID{f.org, f.other} {
		for _, name := range []string{attio, stripe, hookOnly} {
			require.NoError(t, store.Replace(t.Context(), org, name, map[string]any{"apiKey": "secret-" + name}))
		}
	}
	f.useCase = forgetorganization.NewUseCase(forgetorganization.Deps{
		ConnectorsVaultBasePath: basePath,
		Connectors:              f.connectors,
		Hooks:                   connectorhooks.Registry{stripe: f.stripe, hookOnly: f.hookOnly},
		VaultConfigured:         nil,
	})
	return f
}

func (f *fixture) left(t *testing.T, org uuid.UUID) []string {
	t.Helper()
	var out []string
	for _, path := range storedPaths(t, f.file) {
		if strings.HasPrefix(path, basePath+"/"+org.String()+"/") {
			out = append(out, path)
		}
	}
	return out
}

func TestEveryConnectorsSettingsLeaveVault(t *testing.T) {
	f := newFixture(t)

	require.NoError(t, f.useCase.Execute(t.Context(), f.org))

	require.Empty(t, f.left(t, f.org), "the settings of every connector known or hooked")
	require.Len(t, f.left(t, f.other), 3, "the neighbour's are kept")
	require.Equal(t, []uuid.UUID{f.org}, f.stripe.forgotten, "what a connector keeps beside its settings, once")
	require.Equal(t, []uuid.UUID{f.org}, f.hookOnly.forgotten)

	require.NoError(t, f.useCase.Execute(t.Context(), f.org), "nothing left to delete is no error")
}

func TestAFailureDoesNotStopTheOthers(t *testing.T) {
	f := newFixture(t)
	f.stripe.err = errors.New("vault: connection refused")

	err := f.useCase.Execute(t.Context(), f.org)

	require.ErrorIs(t, err, f.stripe.err)
	require.ErrorContains(t, err, "connector "+stripe)
	require.ErrorContains(t, err, "under "+basePath+"/"+f.org.String()+":", "the path to delete by hand")
	require.NotContains(t, err.Error(), "secret-", "no value is said")
	require.Empty(t, f.left(t, f.org))
	require.Equal(t, []uuid.UUID{f.org}, f.hookOnly.forgotten)
}

func TestAListingThatFailsStillForgetsTheHookedConnectors(t *testing.T) {
	f := newFixture(t)
	f.connectors.err = errors.New("database unavailable")

	err := f.useCase.Execute(t.Context(), f.org)

	require.ErrorIs(t, err, f.connectors.err)
	require.Equal(t, []string{
		basePath + "/" + f.org.String() + "/" + attio + "/settings",
	}, f.left(t, f.org), "only the connector known from the database alone is left")
	require.Equal(t, []uuid.UUID{f.org}, f.stripe.forgotten)
}

func TestAVaultDownFailsEveryConnectorAndStillRunsTheHooks(t *testing.T) {
	f := newFixture(t)
	t.Setenv("VAULT_FAKE_FILE_PATH", t.TempDir()) // a directory: every read and write fails

	err := f.useCase.Execute(t.Context(), f.org)

	require.Error(t, err)
	for _, name := range []string{attio, stripe, hookOnly} {
		require.ErrorContains(t, err, "connector "+name+": delete the settings")
	}
	require.Equal(t, []uuid.UUID{f.org}, f.stripe.forgotten)
}

// captureLogs sends the default logger's records to a buffer for the test.
func captureLogs(t *testing.T) *bytes.Buffer {
	t.Helper()
	var buf bytes.Buffer
	previous := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&buf, &slog.HandlerOptions{Level: slog.LevelDebug})))
	t.Cleanup(func() { slog.SetDefault(previous) })
	return &buf
}

// A process with no Vault (an operator's admin CLI without VAULT_ADDR)
// deletes nothing, and says what it left and where.
func TestWithoutVaultNothingIsDeletedAndThePathIsNamed(t *testing.T) {
	f := newFixture(t)
	logs := captureLogs(t)
	useCase := forgetorganization.NewUseCase(forgetorganization.Deps{
		ConnectorsVaultBasePath: "acme/connectors/",
		Connectors:              f.connectors,
		Hooks:                   connectorhooks.Registry{stripe: f.stripe},
		VaultConfigured:         func() bool { return false },
	})

	require.NoError(t, useCase.Execute(t.Context(), f.org))

	require.Empty(t, f.stripe.forgotten)
	require.Len(t, f.left(t, f.org), 3)
	require.Contains(t, logs.String(), "level=WARN")
	require.Contains(t, logs.String(), "no Vault configured")
	require.Contains(t, logs.String(), "vault_path=acme/connectors/"+f.org.String())
	require.Contains(t, logs.String(), attio)
	require.Contains(t, logs.String(), stripe)
}

func TestWithoutVaultOrConnectorsNothingIsSaid(t *testing.T) {
	f := newFixture(t)
	logs := captureLogs(t)
	useCase := forgetorganization.NewUseCase(forgetorganization.Deps{
		ConnectorsVaultBasePath: basePath,
		Connectors:              &lister{},
		Hooks:                   nil,
		VaultConfigured:         func() bool { return false },
	})

	require.NoError(t, useCase.Execute(t.Context(), f.org))

	require.Empty(t, logs.String())
}
