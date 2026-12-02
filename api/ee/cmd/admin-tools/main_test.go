package main

import (
	"bytes"
	"os"
	"os/exec"
	"strings"
	"testing"
)

// Exercise the production main in a subprocess, including its exit codes and
// stderr handling. The subprocess receives no ambient credentials or service
// endpoints, and the only DSNs it receives cannot connect to Postgres.
func TestCloudAdminMain(t *testing.T) {
	const invalidDSN = "postgres://%zz/synthetic-not-a-dsn"
	const coreEnv = "KAITEN_DATABASE_CONNECTION_STRING"
	const saasEnv = "SAAS_API_DATABASE_CONNECTION_STRING"
	const journalEnv = "KAITEN_EE_JOURNAL_INSPECTION_DSN"
	const reconcileEnv = "KAITEN_EE_JOURNAL_RECONCILIATION_DSN"
	for _, tt := range []struct {
		args      string
		core      string
		saas      string
		journal   string
		want      string
		wantError bool
	}{
		{args: "--help", want: "kaiten-admin-tools"},
		{args: "migrate --help", want: "Manage the retained SaaS database schema"},
		{args: "migrate core --help", want: "down-to"},
		{args: "migrate saas --help", core: invalidDSN, saas: invalidDSN, want: saasEnv},
		{args: "migrate saas up --help", core: invalidDSN, saas: invalidDSN, want: "Apply pending SaaS migrations"},
		{args: "migrate saas status --help", core: invalidDSN, saas: invalidDSN, want: "Print applied and pending"},
		{args: "migrate saas version --help", core: invalidDSN, saas: invalidDSN, want: "Print current and expected"},
		{args: "migrate saas up", core: invalidDSN, want: saasEnv + " is required", wantError: true},
		{args: "migrate saas status", core: invalidDSN, want: saasEnv + " is required", wantError: true},
		{args: "migrate saas version", core: invalidDSN, want: saasEnv + " is required", wantError: true},
		{args: "migrate saas up", core: invalidDSN, saas: " \t", want: saasEnv + " is required", wantError: true},
		{args: "migrate saas version", saas: invalidDSN, want: "invalid SaaS PostgreSQL connection string", wantError: true},
		{args: "migrate core up", saas: invalidDSN, want: coreEnv + " is required", wantError: true},
		{args: "migrate version", saas: invalidDSN, want: coreEnv + " is required", wantError: true},
		{args: "migrate saas down-to 2", want: "unknown command", wantError: true},
		{args: "migrate saas up unexpected", want: "unknown command", wantError: true},
		{args: "svix-plan-event-types --help", want: "local OpenAPI release contract"},
		{args: "svix-plan-event-types", want: "required flag", wantError: true},
		{args: "svix-import-event-types", want: "--apply is required", wantError: true},
		{args: "svix-import-event-types-legacy --help", want: "archiving"},
		{args: "svix-import-event-types-legacy", want: "SVIX_API_KEY and SVIX_OPENAPI_SPEC_URL are both required", wantError: true},
		{args: "kbk-bootstrap --help", want: "svix-bootstrap"},
		{args: "kbk-bootstrap", want: "KBK_CLERK_SECRET_KEY_FILE", wantError: true},
		{args: "svix-bootstrap", want: "KBK_CLERK_SECRET_KEY_FILE", wantError: true},
		{args: "kbk-bootstrap-local --help", want: "--only-tracked-instances"},
		{args: "kbk-bootstrap-local", want: "KAITEN_METERED_TOKEN_FILE", wantError: true},
		{args: "register-fleet --help", want: "--external-organization-id"},
		{args: "register-fleet", want: "KAITEN_PLATFORM_TOKEN_FILE", wantError: true},
		{args: "rotate-token --help", want: "--skip-revoke"},
		{args: "rotate-token --token saas-api", want: "KAITEN_PLATFORM_TOKEN_FILE", wantError: true},
		{args: "revoke-token --help", want: "--slug"},
		{args: "revoke-token", want: "--slug is required", wantError: true},
		{args: "wait-for-api --help", want: "--interval"},
		{args: "wait-for-api", want: "--url is required", wantError: true},
		{args: "wait-for-api --url http://fixture.invalid/api --timeout 0s", want: "--timeout must be in", wantError: true},
		{args: "webhook-journal-unresolved --help", journal: invalidDSN, want: reconcileEnv},
		{args: "webhook-journal-unresolved --limit 101", want: "--limit must be between 1 and 100", wantError: true},
		{args: "webhook-journal-unresolved --database fixture_saas --store-id 0ca85e3e-d834-42ca-9793-97e55a7f67bc", core: invalidDSN, saas: invalidDSN, journal: invalidDSN, want: reconcileEnv + " is required", wantError: true},
		{args: "webhook-journal-check --help", journal: invalidDSN, want: journalEnv},
		{args: "webhook-journal-check", want: "--database", wantError: true},
		{args: "webhook-journal-check --database fixture_saas", want: "--store-id", wantError: true},
		{args: "webhook-journal-check --database fixture_saas --store-id 0ca85e3e-d834-42ca-9793-97e55a7f67bc", core: invalidDSN, saas: invalidDSN, want: journalEnv + " is required", wantError: true},
		{args: "webhook-journal-check --database fixture_saas --store-id 0ca85e3e-d834-42ca-9793-97e55a7f67bc", journal: invalidDSN, want: "invalid SaaS PostgreSQL connection string", wantError: true},
		{args: "webhook-journal-status --help", want: journalEnv},
		{args: "webhook-journal-status", want: "--store-id", wantError: true},
		{args: "webhook-journal-status --store-id 0ca85e3e-d834-42ca-9793-97e55a7f67bc", core: invalidDSN, saas: invalidDSN, want: journalEnv + " is required", wantError: true},
		{args: "webhook-journal-status --store-id 0ca85e3e-d834-42ca-9793-97e55a7f67bc", journal: invalidDSN, want: "invalid SaaS PostgreSQL connection string", wantError: true},
	} {
		t.Run(tt.args, func(t *testing.T) {
			args := append([]string{"-test.run=^TestCloudAdminProcess$", "--"}, strings.Fields(tt.args)...)
			cmd := exec.CommandContext(t.Context(), os.Args[0], args...)
			cmd.Env = []string{"CLOUD_ADMIN_TEST_HELPER=1", coreEnv + "=" + tt.core, saasEnv + "=" + tt.saas, journalEnv + "=" + tt.journal, reconcileEnv + "="}
			var stderr bytes.Buffer
			cmd.Stderr = &stderr
			stdout, err := cmd.Output()
			if tt.wantError {
				exit, ok := err.(*exec.ExitError)
				if !ok || exit.ExitCode() != 1 || len(stdout) != 0 || !strings.Contains(stderr.String(), tt.want) {
					t.Fatalf("want exit 1 and stderr containing %q; got %v, stdout %q, stderr %q", tt.want, err, stdout, stderr.String())
				}
			} else if err != nil || stderr.Len() != 0 || !bytes.Contains(stdout, []byte(tt.want)) {
				t.Fatalf("want successful stdout containing %q; got %v, stdout %q, stderr %q", tt.want, err, stdout, stderr.String())
			}
			if strings.Contains(stderr.String(), invalidDSN) || bytes.Contains(stdout, []byte(invalidDSN)) {
				t.Fatal("command output exposed the supplied DSN")
			}
		})
	}
}

func TestCloudAdminProcess(t *testing.T) {
	if os.Getenv("CLOUD_ADMIN_TEST_HELPER") != "1" {
		return
	}
	os.Args = append([]string{"kaiten-admin-tools"}, os.Args[3:]...)
	main()
	os.Exit(0)
}
