// Package catalogue is what the Feature use cases share: the caller and the
// queries, the clock and the locks, reading and presenting a Feature,
// recording its history, and the rules a Feature follows -- its target
// period and its tags (target.go, tags.go), when it can be deleted (Get's
// Deletable), and what a change of stage warns about (rules.go).
//
// A Feature runs in every edition, on Postgres alone: no billing gate and no
// plan limit stand in front of it.
package catalogue

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	kaitenevents "github.com/kaitencloud/kaiten/api/internal/infrastructure/events"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/outbox"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/uow"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/platform/currentuser"
	"github.com/kaitencloud/kaiten/api/internal/shared/aiusage"
	shared "github.com/kaitencloud/kaiten/api/internal/shared/user"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// SlugConstraint is the key that keeps a slug unique in its organization.
// Its name is part of the contract with the use cases: a create that races
// another to the same slug is refused by it, and answered as the slug
// conflict it is.
const SlugConstraint = "feature_organization_id_slug_key"

// Deps is what every Feature use case needs.
type Deps struct {
	UserProvider currentuser.Provider
	Uof          *uow.UnitOfWork
	// AIPolicy says whether AI credit entitlements are offered to the
	// organization. The zero value is closed.
	AIPolicy aiusage.Policy
}

// Caller is the user a request acts for, in its organization.
func (d Deps) Caller(ctx context.Context) (*currentuser.User, error) {
	return d.UserProvider.GetUser(ctx)
}

// Queries binds to the transaction ctx carries, or the pool.
func (d Deps) Queries(ctx context.Context) *db.Queries {
	return db.New(d.Uof.DBTX(ctx))
}

// Now is the database's clock, in UTC, to the millisecond. A write reads it
// once it holds the Feature's lock, and dates everything it writes with it:
// the row, its history entries and its event.
func Now(ctx context.Context, q *db.Queries) (time.Time, error) {
	clock, err := q.FeatureClock(ctx)
	if err != nil {
		return time.Time{}, err
	}
	return clock.Time.UTC(), nil
}

// Timestamp is t as a TIMESTAMP(3) parameter.
func Timestamp(t time.Time) pgtype.Timestamp {
	return pgtype.Timestamp{Time: t, InfinityModifier: pgtype.Finite, Valid: true}
}

// Lock locks a Feature for a write that keeps it; <operation>.NotFound when
// the organization has none by that slug.
func Lock(ctx context.Context, q *db.Queries, organizationID uuid.UUID, slug, operation string) (db.Feature, error) {
	row, err := q.LockFeature(ctx, db.LockFeatureParams{OrganizationID: organizationID, Slug: slug})
	if errors.Is(err, pgx.ErrNoRows) {
		return row, notFound(operation, slug)
	}
	return row, err
}

// LockForDelete is Lock for the deletion, which takes the stronger lock.
func LockForDelete(ctx context.Context, q *db.Queries, organizationID uuid.UUID, slug, operation string) (db.Feature, error) {
	row, err := q.LockFeatureForDelete(ctx, db.LockFeatureForDeleteParams{OrganizationID: organizationID, Slug: slug})
	if errors.Is(err, pgx.ErrNoRows) {
		return row, notFound(operation, slug)
	}
	return row, err
}

// Get reads a Feature by its slug; <operation>.NotFound when the
// organization has none.
//
// Its Deletable is the deletion rule: a Feature can be deleted while no STAGE
// entry of its history has ever moved it to another stage than PLANNED. A
// write that decides on it reads it after taking the Feature's lock, in a
// statement of its own, so the history it reads is complete.
func Get(ctx context.Context, q *db.Queries, organizationID uuid.UUID, slug, operation string) (*schema.Feature, error) {
	row, err := q.GetFeature(ctx, db.GetFeatureParams{OrganizationID: organizationID, Slug: slug})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, notFound(operation, slug)
	}
	if err != nil {
		return nil, err
	}
	return ToFeature(row.Feature, Joined{Deletable: row.Deletable, CreatedByName: row.CreatedByName, UpdatedByName: row.UpdatedByName})
}

func notFound(operation, slug string) error {
	return apierrors.NotFoundf(operation+".NotFound", "Feature %q not found", slug)
}

// Joined is what the read queries compute beside a Feature's row: the
// deletion rule's answer and its two authors' names.
type Joined struct {
	Deletable     bool
	CreatedByName string
	UpdatedByName string
}

// ToFeature presents a Feature row with what its read joined to it.
func ToFeature(row db.Feature, joined Joined) (*schema.Feature, error) {
	target, err := StoredTarget(row)
	if err != nil {
		return nil, err
	}
	presented, err := target.Schema()
	if err != nil {
		return nil, err
	}
	tags := row.Tags
	if tags == nil {
		tags = []string{}
	}
	return &schema.Feature{
		ID:          row.ID,
		Slug:        row.Slug,
		Name:        row.Name,
		Description: row.Description,
		Stage:       schema.Stage(row.Stage),
		StageSince:  row.StageSince.Time,
		Target:      presented,
		Tags:        tags,
		Deletable:   joined.Deletable,
		CreatedBy:   shared.User{ID: row.CreatedByID, Name: joined.CreatedByName},
		CreatedAt:   row.CreatedAt.Time,
		UpdatedBy:   shared.User{ID: row.UpdatedByID, Name: joined.UpdatedByName},
		UpdatedAt:   row.UpdatedAt.Time,
	}, nil
}

// WriteError maps what a write's statement can refuse for the actor: no row
// from its membership join means the actor is no longer an active member of
// the organization. Every other error is returned as it is.
func WriteError(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return apierrors.Forbidden("CurrentUser.NotInOrganization", "actor is not an active member of this organization")
	}
	return err
}

// Announce records a Feature event in the outbox, in the write's transaction,
// dated at the instant the write read after its lock -- the instant its
// history entry carries.
func Announce(ctx context.Context, box *outbox.ScopedRepository, organizationID uuid.UUID, event kaitenevents.Metadata, payload any, at time.Time) error {
	return box.CreateOutboxEvent(ctx, outbox.NewOutboxMessage(organizationID, event.Name, event.Type, payload, nil).At(at))
}
