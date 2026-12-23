// Package links is what the modules that own a feature flag, an entitlement or
// a Release call when they delete one: it ends the links the Features have to
// it, and the entries that name a Release on them, in the deleter's
// transaction, and records and announces each as the Feature's own history.
//
// The deleting modules hold their object's row with FOR UPDATE before they
// call it, and the Features after: the order every write that links a flag or
// an entitlement, or names a Release, takes them in, so the two never wait
// for each other. A deletion that is refused afterwards rolls the whole
// transaction back, the ended links with it.
package links

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/outbox"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/uow"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/catalogue"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/events"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/infrastructure/db"
	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/platform/currentuser"
)

// The operations that call it, named in the one answer that cannot happen
// once a Feature is locked (it is read by the slug its own lock returned):
// they answer 404 NotFound already, so no code is added to the contract.
const (
	deleteFlag        = "DeleteFeatureFlag"
	deleteEntitlement = "DeleteEntitlement"
	deleteRelease     = "DeleteRelease"
)

// Deps is what ending a link needs: the caller, whose actions the history
// records, and the unit of work of the transaction the deletion runs in.
type Deps struct {
	UserProvider currentuser.Provider
	Uof          *uow.UnitOfWork
}

// Links ends the Features' links to a flag or to an entitlement that is
// being deleted, and their entries naming a Release that is being deleted.
type Links struct {
	deps   catalogue.Deps
	outbox *outbox.ScopedRepository
}

// New builds Links on the unit of work of the module that deletes. Nothing
// here touches the database, so a module that holds it builds with none.
func New(deps Deps) *Links {
	return &Links{
		deps:   catalogue.Deps{UserProvider: deps.UserProvider, Uof: deps.Uof},
		outbox: outbox.NewScopedRepository(deps.Uof),
	}
}

// FlagDeleted ends the live link of a flag, if it has one: the link keeps the
// flag's slug and name as they are at that instant and is marked DELETED, the
// linked Feature's history records a FLAG_LINK entry with the role the link
// had, and FEATURE_LINKED_FLAGS_CHANGED announces it, all dated by one instant
// read after the Feature's lock. A flag with no live link writes nothing.
//
// The caller has locked the flag's row FOR UPDATE and is about to delete it,
// in the same transaction. The Feature is locked after the flag, never
// before.
func (l *Links) FlagDeleted(ctx context.Context, flagID uuid.UUID) error {
	user, err := l.deps.Caller(ctx)
	if err != nil {
		return err
	}
	return l.deps.Uof.Transact(ctx, func(ctx context.Context) error {
		q := l.deps.Queries(ctx)
		read := db.ListLiveFlagLinksOfFlagParams{OrganizationID: user.OrganizationID, FlagID: flagID}
		seen, err := q.ListLiveFlagLinksOfFlag(ctx, read)
		if err != nil || len(seen) == 0 {
			return err
		}
		featureIDs := make([]uuid.UUID, 0, len(seen))
		for _, link := range seen {
			featureIDs = append(featureIDs, link.FeatureID)
		}
		slugs, err := lockFeatures(ctx, q, user.OrganizationID, featureIDs)
		if err != nil {
			return err
		}
		// Read again under the Features' locks: a Feature deleted while this
		// waited took its links with it.
		held, err := q.ListLiveFlagLinksOfFlag(ctx, read)
		if err != nil || len(held) == 0 {
			return err
		}
		row, err := q.GetFlagToEnd(ctx, db.GetFlagToEndParams{OrganizationID: user.OrganizationID, ID: flagID})
		if err != nil {
			return fmt.Errorf("end the links of feature flag %s: %w", flagID, err)
		}
		flag := catalogue.Flag{ID: row.ID, Slug: row.Slug, Name: row.Name}
		at, err := catalogue.Now(ctx, q)
		if err != nil {
			return err
		}
		for _, link := range held {
			slug, ok := slugs[link.FeatureID]
			if !ok {
				return fmt.Errorf("feature flag %s is linked to Feature %s, which was not locked", flagID, link.FeatureID)
			}
			_, err = q.EndFlagLinkAsDeleted(ctx, db.EndFlagLinkAsDeletedParams{
				At: catalogue.Timestamp(at), FlagSlug: &flag.Slug, FlagName: &flag.Name,
				OrganizationID: user.OrganizationID, UserID: user.ID, ID: link.ID,
			})
			if err != nil {
				return catalogue.WriteError(err)
			}
			entry, err := catalogue.Record(ctx, q, user.OrganizationID, user.ID, link.FeatureID, at,
				catalogue.FlagLinkEntry(schema.LinkDeleted, flag, catalogue.PresentRole(link.Role), nil))
			if err != nil {
				return err
			}
			feature, err := catalogue.Get(ctx, q, user.OrganizationID, slug, deleteFlag)
			if err != nil {
				return err
			}
			err = catalogue.Announce(ctx, l.outbox, user.OrganizationID, events.FeatureLinkedFlagsChanged, schema.FeatureChanged{Feature: feature, Entry: entry}, at)
			if err != nil {
				return err
			}
		}
		return nil
	})
}

// EntitlementDeleted ends every live link of an entitlement, one per Feature
// linked to it, in the order of the Features' ids: each link keeps the
// entitlement's slug and name as they are at that instant and is marked
// DELETED, each Feature's history records an ENTITLEMENT_LINK entry, and each
// is announced by FEATURE_LINKED_ENTITLEMENTS_CHANGED, all dated by one
// instant read after the Features' locks. An entitlement with no live link
// writes nothing.
//
// The caller has locked the entitlement's row FOR UPDATE and is about to
// delete it, in the same transaction. The Features are locked after the
// entitlement, in id order, never before.
func (l *Links) EntitlementDeleted(ctx context.Context, entitlementID uuid.UUID) error {
	user, err := l.deps.Caller(ctx)
	if err != nil {
		return err
	}
	return l.deps.Uof.Transact(ctx, func(ctx context.Context) error {
		q := l.deps.Queries(ctx)
		read := db.ListLiveEntitlementLinksOfEntitlementParams{OrganizationID: user.OrganizationID, EntitlementID: entitlementID}
		seen, err := q.ListLiveEntitlementLinksOfEntitlement(ctx, read)
		if err != nil || len(seen) == 0 {
			return err
		}
		featureIDs := make([]uuid.UUID, 0, len(seen))
		for _, link := range seen {
			featureIDs = append(featureIDs, link.FeatureID)
		}
		slugs, err := lockFeatures(ctx, q, user.OrganizationID, featureIDs)
		if err != nil {
			return err
		}
		// Read again under the Features' locks: a Feature deleted while this
		// waited took its links with it.
		held, err := q.ListLiveEntitlementLinksOfEntitlement(ctx, read)
		if err != nil || len(held) == 0 {
			return err
		}
		row, err := q.GetEntitlementToEnd(ctx, db.GetEntitlementToEndParams{OrganizationID: user.OrganizationID, ID: entitlementID})
		if err != nil {
			return fmt.Errorf("end the links of entitlement %s: %w", entitlementID, err)
		}
		entitlement := catalogue.Entitlement{ID: row.ID, Slug: row.Slug, Name: row.Name}
		at, err := catalogue.Now(ctx, q)
		if err != nil {
			return err
		}
		for _, link := range held {
			slug, ok := slugs[link.FeatureID]
			if !ok {
				return fmt.Errorf("entitlement %s is linked to Feature %s, which was not locked", entitlementID, link.FeatureID)
			}
			_, err = q.EndEntitlementLinkAsDeleted(ctx, db.EndEntitlementLinkAsDeletedParams{
				At: catalogue.Timestamp(at), EntitlementSlug: &entitlement.Slug, EntitlementName: &entitlement.Name,
				OrganizationID: user.OrganizationID, UserID: user.ID, ID: link.ID,
			})
			if err != nil {
				return catalogue.WriteError(err)
			}
			entry, err := catalogue.Record(ctx, q, user.OrganizationID, user.ID, link.FeatureID, at,
				catalogue.EntitlementLinkEntry(schema.LinkDeleted, entitlement))
			if err != nil {
				return err
			}
			feature, err := catalogue.Get(ctx, q, user.OrganizationID, slug, deleteEntitlement)
			if err != nil {
				return err
			}
			err = catalogue.Announce(ctx, l.outbox, user.OrganizationID, events.FeatureLinkedEntitlementsChanged, schema.FeatureChanged{Feature: feature, Entry: entry}, at)
			if err != nil {
				return err
			}
		}
		return nil
	})
}

// ReleaseDeleted ends every live entry naming a Release, one per Feature it is
// named for, in the order of the Features' ids: each entry keeps the Release's
// slug and version and is marked DELETED, each Feature's history records a
// CARRIED entry, and each is announced by FEATURE_CARRIED_CHANGED, all dated by
// one instant read after the Features' locks. A Release with no live entry
// writes nothing.
//
// The caller has locked the Release's row FOR UPDATE and is about to delete it,
// in the same transaction. The Features are locked after the Release, in id
// order, never before, and every Feature with an entry naming it is locked,
// one whose entries have all ended included: the deletion empties release_id on
// those entries and on their history, and the deletion of such a Feature, if it
// never left PLANNED, deletes the same rows. Without its lock the two deletions
// could wait for each other.
func (l *Links) ReleaseDeleted(ctx context.Context, releaseID uuid.UUID) error {
	user, err := l.deps.Caller(ctx)
	if err != nil {
		return err
	}
	return l.deps.Uof.Transact(ctx, func(ctx context.Context) error {
		q := l.deps.Queries(ctx)
		// No write can name the Release anew while its row is held, so no
		// Feature joins this list after it is read.
		featureIDs, err := q.ListFeaturesNamingRelease(ctx, db.ListFeaturesNamingReleaseParams{OrganizationID: user.OrganizationID, ReleaseID: releaseID})
		if err != nil || len(featureIDs) == 0 {
			return err
		}
		slugs, err := lockFeatures(ctx, q, user.OrganizationID, featureIDs)
		if err != nil {
			return err
		}
		// Read under the Features' locks: a Feature deleted while this waited
		// took its entries with it.
		held, err := q.ListLiveReleaseLinksOfRelease(ctx, db.ListLiveReleaseLinksOfReleaseParams{OrganizationID: user.OrganizationID, ReleaseID: releaseID})
		if err != nil || len(held) == 0 {
			return err
		}
		row, err := q.GetReleaseToEnd(ctx, db.GetReleaseToEndParams{OrganizationID: user.OrganizationID, ID: releaseID})
		if err != nil {
			return fmt.Errorf("end the entries of release %s: %w", releaseID, err)
		}
		release := catalogue.Release{ID: row.ID, Slug: row.Slug, Version: row.Version}
		at, err := catalogue.Now(ctx, q)
		if err != nil {
			return err
		}
		for _, link := range held {
			slug, ok := slugs[link.FeatureID]
			if !ok {
				return fmt.Errorf("release %s is named for Feature %s, which was not locked", releaseID, link.FeatureID)
			}
			_, err = q.EndReleaseLinkAsDeleted(ctx, db.EndReleaseLinkAsDeletedParams{
				At: catalogue.Timestamp(at), ReleaseSlug: &release.Slug, ReleaseVersion: &release.Version,
				OrganizationID: user.OrganizationID, UserID: user.ID, ID: link.ID,
			})
			if err != nil {
				return catalogue.WriteError(err)
			}
			entry, err := catalogue.Record(ctx, q, user.OrganizationID, user.ID, link.FeatureID, at,
				catalogue.CarriedEntry(schema.LinkDeleted, release))
			if err != nil {
				return err
			}
			feature, err := catalogue.Get(ctx, q, user.OrganizationID, slug, deleteRelease)
			if err != nil {
				return err
			}
			err = catalogue.Announce(ctx, l.outbox, user.OrganizationID, events.FeatureCarriedChanged, schema.FeatureChanged{Feature: feature, Entry: entry}, at)
			if err != nil {
				return err
			}
		}
		return nil
	})
}

// lockFeatures locks the Features by id, in id order (the order PostgreSQL
// compares uuids in, which is the order of their bytes) whatever order ids come
// in, and answers each one's slug. A Feature that has been deleted meanwhile
// is left out: its links went with it.
func lockFeatures(ctx context.Context, q *db.Queries, organizationID uuid.UUID, ids []uuid.UUID) (map[uuid.UUID]string, error) {
	ordered := append([]uuid.UUID(nil), ids...)
	slices.SortFunc(ordered, func(a, b uuid.UUID) int { return bytes.Compare(a[:], b[:]) })
	slugs := make(map[uuid.UUID]string, len(ordered))
	for _, id := range ordered {
		row, err := q.LockFeatureByID(ctx, db.LockFeatureByIDParams{OrganizationID: organizationID, ID: id})
		if errors.Is(err, pgx.ErrNoRows) {
			continue
		}
		if err != nil {
			return nil, err
		}
		slugs[row.ID] = row.Slug
	}
	return slugs, nil
}
