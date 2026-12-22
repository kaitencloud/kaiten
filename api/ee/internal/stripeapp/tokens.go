package stripeapp

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/provider"
	"github.com/kaitencloud/kaiten/api/internal/infrastructure/billing/stripe"
)

// tokenSet is an OAUTH connection's credential: the access token every call
// uses and the refresh token that replaces it, kept in Vault beside the
// connector's settings and shared by every replica. Never logged.
type tokenSet struct {
	AccessToken          string
	RefreshToken         string
	AccessTokenExpiresAt time.Time
}

const (
	// accessTokenLifetime is Stripe's documented lifetime of an access token;
	// its answer carries none.
	accessTokenLifetime = time.Hour
	// refreshMargin: a token with less than this left is refreshed first.
	refreshMargin = 10 * time.Minute
	// saveAttempts bounds the writes of a refreshed pair, under the lock.
	saveAttempts = 3
)

// Why a connection was lost, as organization_connector_oauth records it.
const (
	reasonRefreshRefused = "REFRESH_REFUSED"
	reasonTokenNotSaved  = "TOKEN_NOT_SAVED"
)

// record is what the token store reads of a connection's record.
type record struct {
	Livemode bool
	Lost     bool
}

// ledger is the token store's database side.
type ledger interface {
	// Record reads the organization's record; found is false when it has
	// none.
	Record(ctx context.Context, organizationID uuid.UUID) (rec record, found bool, err error)
	// Locked runs fn in a transaction holding the organization's refresh
	// lock. It commits when fn returns nil, whatever fn decided: a loss
	// fn marked is kept even when the call that found it fails.
	Locked(ctx context.Context, organizationID uuid.UUID, fn func(ctx context.Context) error) error
	// MarkLost marks the connection LOST and announces it, in the
	// transaction Locked runs; once per loss.
	MarkLost(ctx context.Context, organizationID uuid.UUID, reason string) error
	// Delete deletes the record, in the transaction Locked runs.
	Delete(ctx context.Context, organizationID uuid.UUID) error
	// DeleteLost deletes the record when it is LOST, outside the lock: for
	// a Forget that could not take it.
	DeleteLost(ctx context.Context, organizationID uuid.UUID) error
}

// tokenVault is where the token set is kept.
type tokenVault interface {
	// Read answers the set; found is false when there is none.
	Read(ctx context.Context, organizationID uuid.UUID) (set tokenSet, found bool, err error)
	Write(ctx context.Context, organizationID uuid.UUID, set tokenSet) error
	// Delete deletes the set; none is no error.
	Delete(ctx context.Context, organizationID uuid.UUID) error
}

// Tokens is the Cloud edition's OAuth token store (CR-003 §5): the
// stripe.OAuthTokens Core's Stripe adapter asks for an access token.
//
//   - One token, shared: the pair lives in Vault, read on every call, so no
//     replica refreshes on its own schedule and kills the refresh token the
//     others hold.
//   - One refresh at a time: a token close to its expiry is refreshed under an
//     advisory lock on the organization, after reading Vault again in case
//     another replica just did. The new pair is saved before it is used.
//   - A lost connection is a state: a refresh Stripe refuses, or a refreshed
//     pair that cannot be saved, marks the record LOST, once, and every call
//     after answers connection_lost without calling Stripe.
//   - A pair Stripe issued is saved even when its caller leaves: once the
//     refresh is sent, Stripe rotates the refresh token whatever happens to
//     the caller, so the call, the save and a loss it records run on their
//     own contexts, bounded by the timeout, still under the lock. A caller
//     gone before the refresh is sent sends nothing.
//   - A connection the settings no longer describe is forgotten: its tokens
//     and its record are deleted when a key replaces it or the settings are
//     deleted (CR-003 §6), the record even when Vault keeps the tokens.
type Tokens struct {
	cfg    Config
	ledger ledger
	vault  tokenVault
	api    oauthAPI
	now    func() time.Time
	sleep  func(time.Duration)
	// timeout bounds each step a refresh finishes on its own context: the
	// call to Stripe, the save of the pair, the record of a loss.
	timeout time.Duration
}

var _ stripe.OAuthTokens = (*Tokens)(nil)

// Modes implements stripe.OAuthTokens: the modes the app is configured for.
func (t *Tokens) Modes() provider.OAuthModes { return t.cfg.Modes() }

// AccessToken implements stripe.OAuthTokens.
func (t *Tokens) AccessToken(ctx context.Context, organizationID uuid.UUID) (string, error) {
	rec, err := t.active(ctx, organizationID)
	if err != nil {
		return "", err
	}
	set, found, err := t.vault.Read(ctx, organizationID)
	if err != nil {
		slog.WarnContext(ctx, "stripe app: the token set could not be read", "organization_id", organizationID, "error", err)
		return "", unavailable("token_unavailable")
	}
	if found && t.fresh(set) {
		return set.AccessToken, nil
	}
	return t.refresh(ctx, organizationID, rec, "")
}

// Renew implements stripe.OAuthTokens: Stripe refused rejected with a 401.
func (t *Tokens) Renew(ctx context.Context, organizationID uuid.UUID, rejected string) (string, error) {
	rec, err := t.active(ctx, organizationID)
	if err != nil {
		return "", err
	}
	return t.refresh(ctx, organizationID, rec, rejected)
}

// Forget implements stripe.OAuthTokens, under the refresh lock, so that no
// refresh writes the tokens back.
//
// The record goes first, and commits whatever Vault answers for the tokens:
// the record is never for a key, and a LOST one left under the key that
// replaced the connection would keep the organization's invoices out of the
// push batch, while the key works. The tokens left by a Vault failure,
// which is answered, are inert without a record (a call reads the
// connection as lost before it reads them), and are deleted at the next
// settings write or deletion: Forget deletes the tokens even without a
// record, as also for those of a failed exchange whose put-back failed.
//
// The lock not obtained in time, a LOST record is deleted all the same,
// outside it: no refresh makes it ACTIVE again, and an exchange that does
// holds the lock, so its row is ACTIVE by the time the deletion reads it.
func (t *Tokens) Forget(ctx context.Context, organizationID uuid.UUID) error {
	var tokensErr error
	err := t.ledger.Locked(ctx, organizationID, func(ctx context.Context) error {
		if err := t.ledger.Delete(ctx, organizationID); err != nil {
			return err
		}
		if err := t.vault.Delete(ctx, organizationID); err != nil {
			tokensErr = fmt.Errorf("stripe app: delete the OAuth tokens: %w", err)
		}
		return nil
	})
	if errors.Is(err, errLockTimeout) {
		if lostErr := t.ledger.DeleteLost(ctx, organizationID); lostErr != nil {
			return errors.Join(err, fmt.Errorf("stripe app: delete a lost connection's record: %w", lostErr))
		}
	}
	if err != nil {
		return err
	}
	return tokensErr
}

// active is the organization's record, when its connection is usable.
func (t *Tokens) active(ctx context.Context, organizationID uuid.UUID) (record, error) {
	rec, found, err := t.ledger.Record(ctx, organizationID)
	if err != nil {
		slog.WarnContext(ctx, "stripe app: the connection record could not be read", "organization_id", organizationID, "error", err)
		return record{}, unavailable("record_unavailable")
	}
	if !found || rec.Lost {
		return record{}, lost()
	}
	return rec, nil
}

// detached is ctx without its cancellation and deadline, bounded by the
// timeout instead: what a refresh Stripe may already have answered must
// finish on. It keeps ctx's values, the lock's transaction among them.
func (t *Tokens) detached(ctx context.Context) (context.Context, context.CancelFunc) {
	timeout := t.timeout
	if timeout <= 0 {
		timeout = defaultTimeout
	}
	return context.WithTimeout(context.WithoutCancel(ctx), timeout)
}

func (t *Tokens) fresh(set tokenSet) bool {
	return set.AccessToken != "" && t.now().Add(refreshMargin).Before(set.AccessTokenExpiresAt)
}

// refresh obtains a new pair under the organization's lock, unless another
// caller already replaced the token: one that is fresh and is not rejected,
// the token Stripe just refused.
func (t *Tokens) refresh(ctx context.Context, organizationID uuid.UUID, rec record, rejected string) (string, error) {
	var token string
	var outcome error
	err := t.ledger.Locked(ctx, organizationID, func(ctx context.Context) error {
		set, found, err := t.vault.Read(ctx, organizationID)
		if err != nil {
			slog.WarnContext(ctx, "stripe app: the token set could not be read", "organization_id", organizationID, "error", err)
			outcome = unavailable("token_unavailable")
			return nil
		}
		if !found {
			// A record without its tokens: nothing Kaiten holds can obtain
			// one again.
			outcome = lost()
			return t.ledger.MarkLost(ctx, organizationID, reasonTokenNotSaved)
		}
		if set.AccessToken != rejected && t.fresh(set) {
			token = set.AccessToken
			return nil
		}
		key, err := t.cfg.key(rec.Livemode)
		if err != nil {
			// Unreadable, or of the other mode, which Stripe would answer
			// as a refused grant: the deployment's fault, never a verdict
			// on the connection, and nothing is sent.
			slog.ErrorContext(ctx, "stripe app: the key of the connection's mode cannot be read", "livemode", rec.Livemode, "error", err)
			outcome = unavailable("app_key_unavailable")
			return nil
		}
		if ctx.Err() != nil {
			// The caller left before anything was sent: nothing to finish.
			outcome = unavailable("refresh_unavailable")
			return nil
		}
		// From the send on, Stripe may rotate the pair whatever the caller
		// does: the call, the save and a loss finish on their own contexts.
		callCtx, cancelCall := t.detached(ctx)
		issued, err := t.api.refresh(callCtx, key, set.RefreshToken)
		cancelCall()
		var refused *errRefused
		var keyRefused *errKeyRefused
		switch {
		case errors.As(err, &refused):
			slog.WarnContext(ctx, "stripe app: Stripe refused the refresh; the connection is lost",
				"organization_id", organizationID, "stripe_code", refused.code, "stripe_request_id", refused.requestID)
			outcome = lost()
			return t.markLost(ctx, organizationID, reasonRefreshRefused)
		case errors.As(err, &keyRefused):
			slog.ErrorContext(ctx, "stripe app: Stripe refused the app's key", "livemode", rec.Livemode, "error", keyRefused)
			outcome = unavailable("app_key_refused")
			return nil
		case err != nil:
			outcome = unavailable("refresh_unavailable")
			return nil
		}
		next := tokenSet{AccessToken: issued.AccessToken, RefreshToken: issued.RefreshToken, AccessTokenExpiresAt: t.now().Add(accessTokenLifetime)}
		token = next.AccessToken // usable for this call, saved or not
		persistCtx, cancelPersist := t.detached(ctx)
		err = t.save(persistCtx, organizationID, next)
		cancelPersist()
		if err != nil {
			// The only refresh token that works is in this process, and
			// goes with it.
			slog.ErrorContext(ctx, "stripe app: a refreshed token could not be saved; the connection is lost",
				"organization_id", organizationID, "error", err)
			return t.markLost(ctx, organizationID, reasonTokenNotSaved)
		}
		return nil
	})
	if err != nil {
		if errors.Is(err, errLockTimeout) {
			return "", unavailable("lock_timeout")
		}
		if ctx.Err() != nil {
			// The caller left: a pair Stripe issued is saved already, and a
			// loss recorded meanwhile rolls back with the transaction, to be
			// found again by the next call.
			slog.InfoContext(ctx, "stripe app: the caller left during the refresh", "organization_id", organizationID, "error", err)
			return "", unavailable("refresh_unavailable")
		}
		slog.WarnContext(ctx, "stripe app: the refresh could not run", "organization_id", organizationID, "error", err)
		return "", unavailable("refresh_unavailable")
	}
	if outcome != nil {
		return "", outcome
	}
	return token, nil
}

// markLost records a loss the refresh found once it was sent, on a context
// of its own: neither the caller leaving nor a save that used up its time
// keeps it from being written. It is written in the lock's transaction,
// which still commits on the caller's context: a caller gone by then rolls
// it back, and the next call finds the loss again at Stripe.
func (t *Tokens) markLost(ctx context.Context, organizationID uuid.UUID, reason string) error {
	lossCtx, cancel := t.detached(ctx)
	defer cancel()
	return t.ledger.MarkLost(lossCtx, organizationID, reason)
}

// save writes the pair, retrying while the lock is held.
func (t *Tokens) save(ctx context.Context, organizationID uuid.UUID, set tokenSet) error {
	var err error
	for attempt := range saveAttempts {
		if attempt > 0 {
			t.sleep(time.Duration(attempt) * 200 * time.Millisecond)
		}
		if err = t.vault.Write(ctx, organizationID, set); err == nil {
			return nil
		}
	}
	return err
}

func lost() error {
	return &provider.Error{
		Class: provider.ClassNotConnected, Code: provider.CodeConnectionLost, Param: "", RequestID: "",
		Message: "the Stripe connection was lost: connect Stripe again",
	}
}

func unavailable(code string) error {
	return &provider.Error{
		Class: provider.ClassUnavailable, Code: code, Param: "", RequestID: "",
		Message: "the Stripe access token could not be obtained; retry in a moment",
	}
}
