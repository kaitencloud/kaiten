package delivery

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

var _ ResendJournal = (*PostgresJournal)(nil)

func (j *PostgresJournal) ClaimResend(ctx context.Context, req ResendRequest, target ResendTarget) (uuid.UUID, ResendOutcome, error) {
	if req.RequestID == uuid.Nil || req.Actor == uuid.Nil || req.Organization == uuid.Nil || req.Organization != target.Organization ||
		target.VendorOrganization == uuid.Nil || target.Instance == uuid.Nil || target.Deployment == uuid.Nil || target.Entitlement == uuid.Nil ||
		!validID(req.Endpoint) || !validID(req.Message) || !validID(target.ProviderApp) || !validID(target.Endpoint) || !validID(target.Message) {
		return uuid.Nil, "", ErrInvalidWork
	}

	var winner uuid.UUID
	var recorded ResendOutcome
	err := j.transaction(ctx, func(tx pgx.Tx, open bool) error {
		identity := []any{req.RequestID, req.Organization, req.Actor, req.Endpoint, req.Message,
			target.VendorOrganization, target.Instance, target.Deployment, target.Entitlement,
			target.ProviderApp, target.Endpoint, target.Message}
		var matches bool
		var phase ResendPhase
		var outcome ResendOutcome
		switch err := tx.QueryRow(ctx, findResendSQL, identity...).Scan(&matches, &phase, &outcome); {
		case err == nil:
			if !matches {
				return ErrJournalConflict
			}
			if outcome == "" && (phase == ResendClaimed || phase == ResendIntent) {
				return ErrJournalActive
			}
			if !validResendFinish(phase, outcome) {
				return ErrJournalConflict
			}
			recorded = outcome // historical disposition only; never return the stored attempt UUID
			return nil
		case !errors.Is(err, pgx.ErrNoRows):
			return err
		}
		if !open {
			return ErrNewWorkDenied
		}

		var pending bool
		if err := tx.QueryRow(ctx, pendingResendSQL, target.ProviderApp, target.Endpoint, target.Message,
			req.Organization, req.Endpoint, req.Message).Scan(&pending); err != nil {
			return err
		}
		if pending {
			return ErrJournalActive
		}
		// Neither an unused request ID nor an empty pending scope proves
		// that an old split writer never attempted this logical resend.
		var admitted bool
		if err := tx.QueryRow(ctx, admitResendSQL, append(identity, j.generation)...).Scan(&admitted); err != nil {
			return err
		}
		if !admitted {
			return ErrNewWorkDenied
		}
		tag, err := tx.Exec(ctx, reserveResendSQL)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return ErrJournalFull
		}
		attempt, err := uuid.NewRandom()
		if err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, insertResendSQL, append(identity, j.generation, attempt)...).Scan(&winner); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrJournalConflict // roll back the reservation too
			}
			return err
		}
		if winner != attempt {
			return ErrJournalConflict
		}
		return nil
	})
	if err != nil {
		return uuid.Nil, "", err // neither readback nor a winning ID escapes an unconfirmed commit
	}
	return winner, recorded, nil
}

func (j *PostgresJournal) BeginResend(ctx context.Context, attempt uuid.UUID) error {
	if attempt == uuid.Nil {
		return ErrInvalidWork
	}
	return j.transaction(ctx, func(tx pgx.Tx, open bool) error {
		if !open {
			return ErrNewWorkDenied
		}
		tag, err := tx.Exec(ctx, beginResendSQL, attempt, j.generation)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return ErrJournalConflict // no takeover, even by the same UUID
		}
		return nil
	})
}

func (j *PostgresJournal) FinishResend(ctx context.Context, attempt uuid.UUID, phase ResendPhase, outcome ResendOutcome) error {
	if attempt == uuid.Nil || !validResendFinish(phase, outcome) {
		return ErrInvalidWork
	}
	// Gate closure (or a changed control generation) does not discard a
	// reply to an exact intent. Only the original pinned generation can
	// finish it, and doing so never permits a provider action or debit.
	return j.transaction(ctx, func(tx pgx.Tx, _ bool) error {
		tag, err := tx.Exec(ctx, finishResendSQL, attempt, j.generation, phase, outcome)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return ErrJournalConflict
		}
		return nil
	})
}

// Match the outcomes attainable by Resender in each phase. In particular a
// lookup cannot record a queue acceptance, and a denial after committing
// intent does not count as provider acceptance or ambiguous provider work.
func validResendFinish(phase ResendPhase, outcome ResendOutcome) bool {
	switch phase {
	case ResendClaimed:
		switch outcome {
		case ResendWebhookNotFound, ResendMessageNotFound, ResendNotDelivered, ResendNoPayload,
			ResendRateLimited, ResendPrecheckUnavailable:
			return true
		}
	case ResendIntent:
		switch outcome {
		case ResendQueued, ResendNotDelivered, ResendRefused, ResendRateLimited,
			ResendIneligible, ResendPrecheckUnavailable, ResendHeld:
			return true
		}
	}
	return false
}
