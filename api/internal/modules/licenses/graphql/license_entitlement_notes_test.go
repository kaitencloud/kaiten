package graphql

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	dataloaderLib "github.com/graph-gophers/dataloader/v7"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/http/graphql/dataloader"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/licenses/schema"
	"github.com/kaitencloud/kaiten/api/internal/platform/principal"
	"github.com/kaitencloud/kaiten/api/internal/shared/aiusage"
	"github.com/kaitencloud/kaiten/api/internal/shared/aiusage/aitest"
)

// noteRow is a row of GetLicenseEntitlementNotesByLicenseIDs.
type noteRow struct {
	licenseID uuid.UUID
	slug      string
	note      string
	toDecide  bool
}

// notesDBTX records every statement's arguments and answers the rows it holds.
type notesDBTX struct {
	mu   sync.Mutex
	rows []noteRow
	args [][]any
}

func (f *notesDBTX) Exec(context.Context, string, ...any) (pgconn.CommandTag, error) {
	return pgconn.CommandTag{}, errors.New("notesDBTX: Exec not supported")
}

func (f *notesDBTX) Query(_ context.Context, _ string, args ...any) (pgx.Rows, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.args = append(f.args, args)
	return &noteRows{notes: f.rows}, nil
}

func (f *notesDBTX) QueryRow(context.Context, string, ...any) pgx.Row { return nil }

func (f *notesDBTX) queries() [][]any {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.args
}

// noteRows is fakeRows over notes: the same no-op methods, its own cursor and
// columns.
type noteRows struct {
	fakeRows
	notes []noteRow
}

func (r *noteRows) Next() bool {
	r.next++
	return r.next <= len(r.notes)
}

func (r *noteRows) Scan(dest ...any) error {
	row := r.notes[r.next-1]
	at := pgtype.Timestamp{Time: time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC), Valid: true}
	*dest[0].(*uuid.UUID) = row.licenseID
	*dest[1].(*string) = row.slug
	*dest[2].(*db.EntitlementType) = db.EntitlementTypeNUMBER
	*dest[3].(*string) = row.note
	*dest[4].(*bool) = row.toDecide
	*dest[5].(*uuid.UUID) = uuid.Nil
	*dest[6].(*string) = "Ada"
	*dest[7].(*pgtype.Timestamp) = at
	*dest[8].(*uuid.UUID) = uuid.Nil
	*dest[9].(*string) = "Ada"
	*dest[10].(*pgtype.Timestamp) = at
	return nil
}

// TestLicenseEntitlementNotesOfAPageAreOneStatement is what the matrix's page of
// versions asking for their notes costs: one statement, not one per version.
func TestLicenseEntitlementNotesOfAPageAreOneStatement(t *testing.T) {
	organizationID := uuid.New()
	pro, enterprise, starter := uuid.New(), uuid.New(), uuid.New()
	fake := &notesDBTX{rows: []noteRow{
		{licenseID: pro, slug: "seats", note: "ask sales"},
		{licenseID: pro, slug: "sso", toDecide: true},
		{licenseID: enterprise, slug: "seats", note: "unlimited?", toDecide: true},
	}}

	loaders := dataloader.NewLoaders()
	loaders.Register(LicenseEntitlementNotesLoaderName, dataloaderLib.NewBatchedLoader(
		newLicenseEntitlementNotesBatchFn(db.New(fake), aiusage.Policy{}),
		dataloaderLib.WithBatchCapacity[uuid.UUID, []schema.LicenseEntitlementNote](3),
		dataloaderLib.WithWait[uuid.UUID, []schema.LicenseEntitlementNote](time.Second),
	))
	ctx := principal.ContextWithPrincipal(t.Context(), &principal.Principal{OrganizationID: organizationID})
	ctx = dataloader.ContextWithLoaders(ctx, loaders)

	byLicense := map[uuid.UUID][]schema.LicenseEntitlementNote{}
	var mu sync.Mutex
	var wg sync.WaitGroup
	for _, id := range []uuid.UUID{pro, enterprise, starter} {
		wg.Go(func() {
			list, err := LoadLicenseEntitlementNotes(ctx, id)
			require.NoError(t, err)
			mu.Lock()
			byLicense[id] = list
			mu.Unlock()
		})
	}
	wg.Wait()

	require.Len(t, fake.queries(), 1, "one statement for the notes of every version of the page")
	query := fake.queries()[0]
	assert.Equal(t, organizationID, query[0])
	assert.ElementsMatch(t, []uuid.UUID{pro, enterprise, starter}, query[1])
	assert.Equal(t, true, query[2], "AI credit notes are hidden while AI is off, as their grants are")

	require.Len(t, byLicense[pro], 2)
	assert.Equal(t, "seats", byLicense[pro][0].EntitlementSlug)
	assert.Equal(t, "ask sales", byLicense[pro][0].Note)
	assert.False(t, byLicense[pro][0].ToDecide)
	assert.True(t, byLicense[pro][1].ToDecide)
	assert.Equal(t, "Ada", byLicense[pro][1].UpdatedBy.Name)

	require.Len(t, byLicense[enterprise], 1)
	assert.True(t, byLicense[enterprise][0].ToDecide)

	// A version with no note has an empty list, never a missing one.
	assert.NotNil(t, byLicense[starter])
	assert.Empty(t, byLicense[starter])
}

// TestLicenseEntitlementNotesShowAINotesWhileAIIsOn is the other side of the
// hide_ai argument above: with AI on for the organization, the loader asks
// for every note, those of AI credit entitlements included.
func TestLicenseEntitlementNotesShowAINotesWhileAIIsOn(t *testing.T) {
	organizationID := uuid.New()
	pro := uuid.New()
	fake := &notesDBTX{rows: []noteRow{{licenseID: pro, slug: "ai-credits", note: "ask finance"}}}
	policy := aiusage.Policy{Flags: aitest.Flags(true)}

	loaders := dataloader.NewLoaders()
	loaders.Register(LicenseEntitlementNotesLoaderName, dataloaderLib.NewBatchedLoader(
		newLicenseEntitlementNotesBatchFn(db.New(fake), policy),
	))
	ctx := principal.ContextWithPrincipal(t.Context(), &principal.Principal{OrganizationID: organizationID})
	// What the GraphQL handler does for each operation.
	ctx = policy.Resolve(ctx, organizationID)
	ctx = dataloader.ContextWithLoaders(ctx, loaders)

	list, err := LoadLicenseEntitlementNotes(ctx, pro)

	require.NoError(t, err)
	require.Len(t, fake.queries(), 1)
	assert.Equal(t, false, fake.queries()[0][2], "AI credit notes are read while AI is on")
	require.Len(t, list, 1)
	assert.Equal(t, "ai-credits", list[0].EntitlementSlug)
}
