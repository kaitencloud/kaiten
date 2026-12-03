// Package betamembership owns the local, non-HTTP KbK membership mutation.
package betamembership

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kaitencloud/kaiten/api/internal/modules/featureflags/platformflags"
	"github.com/kaitencloud/kaiten/api/internal/modules/metadatafields/validator"
	"github.com/kaitencloud/kaiten/api/internal/modules/users/betaauthority"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

var (
	ErrAdminRequired  = errors.New("live organization administrator required")
	ErrNotToggleable  = errors.New("flag is not customer toggleable")
	ErrNotProvisioned = errors.New("no bound instance")
	ErrNotAccepted    = errors.New("beta membership not accepted")
	errUnverified     = errors.New("KbK beta binding could not be verified")
	flagSlug          = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,98}[a-z0-9]$`)
)

func ValidFlagSlug(slug string) bool { return flagSlug.MatchString(slug) }

type BindingKey struct {
	TenantID, VendorOrg, DeploymentID uuid.UUID
}

type Binding struct {
	Key                    BindingKey
	InstanceID, CustomerID uuid.UUID
	// Absent means the authority confirmed there is no binding for this key.
	// A zero result, partial binding or dangling target never means absent.
	Absent bool
}

// BindingQuery deliberately does not supply pool access or transaction control.
// It is for a trusted in-process source, not an untrusted plugin.
type BindingQuery interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

type bindingQuery struct{ BindingQuery }

// Authority is the owner of the local deployment's tenant-to-KbK relationship.
// Read current state using only q (the same PostgreSQL transaction as the
// membership update). A positive result must lock its authoritative relation
// against replacement, deletion and reassignment through commit. The Key must
// describe what was verified. A view/cache/remote lookup, deployment zone, or
// convention based on slugs cannot supply this proof. No default is provided.
type Authority interface {
	LockBetaBinding(context.Context, BindingQuery, BindingKey) (Binding, error)
}

type Writer struct {
	pool               *pgxpool.Pool
	vendor, deployment uuid.UUID
	authority          Authority
}

// New pins the only vendor catalogue and logical deployment this writer uses.
// The tenant's Core membership, authoritative binding and KbK data must all
// be transactionally accessible on this pool. DeploymentID is not a zone ID.
func New(pool *pgxpool.Pool, vendor, deployment uuid.UUID, authority Authority) (*Writer, error) {
	if pool == nil || vendor == uuid.Nil || deployment == uuid.Nil || authority == nil {
		return nil, errors.New("incomplete local beta writer configuration")
	}
	return &Writer{pool: pool, vendor: vendor, deployment: deployment, authority: authority}, nil
}

// SetBeta accepts resolved tenant and human actor IDs, not a bearer or a target
// instance. It rechecks live authorization inside the write transaction.
func (w *Writer) SetBeta(ctx context.Context, tenant, actor uuid.UUID, slug string, enabled bool) error {
	if w == nil || w.pool == nil || tenant == uuid.Nil || actor == uuid.Nil || ctx.Err() != nil {
		return errUnverified
	}
	if !ValidFlagSlug(slug) {
		return ErrNotToggleable
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	return pgx.BeginTxFunc(ctx, w.pool, pgx.TxOptions{IsoLevel: pgx.ReadCommitted}, func(tx pgx.Tx) error {
		admin, err := betaauthority.LockLiveAdministrator(ctx, tx, tenant, actor)
		if err != nil {
			return err
		}
		if !admin {
			return ErrAdminRequired
		}
		toggleable, err := platformflags.LockCustomerBeta(ctx, tx, w.vendor, slug)
		if err != nil {
			return err
		}
		if !toggleable {
			return ErrNotToggleable
		}
		key := BindingKey{TenantID: tenant, VendorOrg: w.vendor, DeploymentID: w.deployment}
		binding, err := w.authority.LockBetaBinding(ctx, bindingQuery{tx}, key)
		if err != nil || binding.Key != key {
			return errUnverified
		}
		if binding.Absent && binding.InstanceID == uuid.Nil && binding.CustomerID == uuid.Nil {
			return ErrNotProvisioned
		}
		if binding.Absent || binding.InstanceID == uuid.Nil || binding.CustomerID == uuid.Nil {
			return errUnverified
		}
		return updateMembership(ctx, tx, binding, slug, enabled)
	})
}

func updateMembership(ctx context.Context, tx pgx.Tx, binding Binding, slug string, enabled bool) error {
	var stored []byte
	err := tx.QueryRow(ctx, `
SELECT i.metadata FROM instance i
JOIN customer c ON c.id = i.customer_id AND c.organization_id = i.organization_id
WHERE i.organization_id = $1 AND i.id = $2 AND i.customer_id = $3
FOR UPDATE OF i FOR SHARE OF c`, binding.Key.VendorOrg, binding.InstanceID, binding.CustomerID).Scan(&stored)
	if errors.Is(err, pgx.ErrNoRows) {
		return errUnverified
	}
	if err != nil {
		return err
	}
	var metadata map[string]json.RawMessage
	if err := json.Unmarshal(stored, &metadata); err != nil || metadata == nil {
		return errors.New("invalid stored instance metadata")
	}
	patch := make(map[string]any, 2)
	for _, list := range []struct {
		key  string
		want bool
	}{{"betaOptIn", enabled}, {"betaOptOut", !enabled}} {
		before, err := decodeList(metadata[list.key])
		if err != nil {
			return fmt.Errorf("invalid stored %s: %w", list.key, err)
		}
		after := setMembership(before, slug, list.want)
		if !slices.Equal(before, after) {
			patch[list.key] = after
		}
	}
	if len(patch) == 0 {
		return ctx.Err()
	}
	if err := validator.ValidateBetaMembership(ctx, tx, binding.Key.VendorOrg, patch, metadata); err != nil {
		if apierrors.IsUnprocessable(err) {
			return ErrNotAccepted
		}
		return err
	}
	encoded, err := json.Marshal(patch)
	if err != nil {
		return err
	}
	// Merge only the changed beta keys into the locked current row. Never
	// serialize unrelated metadata (including arbitrary JSON numbers) via Go.
	tag, err := tx.Exec(ctx, `
UPDATE instance SET metadata = metadata || $4::jsonb
WHERE organization_id = $1 AND id = $2 AND customer_id = $3`,
		binding.Key.VendorOrg, binding.InstanceID, binding.CustomerID, encoded)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return errUnverified
	}
	return ctx.Err()
}

func decodeList(raw json.RawMessage) ([]string, error) {
	// The legacy lists treat unset and JSON null as empty, but an actual
	// null element (or any non-string element) is corrupt, not a slug.
	if len(raw) == 0 {
		return nil, nil
	}
	var values []*string
	if err := json.Unmarshal(raw, &values); err != nil {
		return nil, err
	}
	out := make([]string, 0, len(values))
	for _, value := range values {
		if value == nil {
			return nil, errors.New("null list element")
		}
		out = append(out, *value)
	}
	return out, nil
}

func setMembership(list []string, slug string, want bool) []string {
	out := make([]string, 0, len(list))
	found := false
	for _, item := range list {
		if item != slug || (want && !found) {
			out = append(out, item)
		}
		found = found || item == slug
	}
	if want && !found {
		out = append(out, slug)
	}
	return out
}
