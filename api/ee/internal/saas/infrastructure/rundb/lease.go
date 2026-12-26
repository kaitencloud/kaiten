package rundb

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"time"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/infrastructure/sqlc"
)

// renewalsPerLease is how many times a live run renews its lease over the
// lease's duration: a few failed renewals in a row do not lose it.
const renewalsPerLease = 6

// finishTimeout bounds the write that ends a run, which does not follow the
// run's own context: that one may be what ended it.
const finishTimeout = 10 * time.Second

// Lease is one run's hold on its organization's row. Every write it makes is
// refused with ErrLeaseLost once another run has claimed the row. It is for
// the run's own goroutine: only the renewal Hold starts runs beside it.
type Lease struct {
	queries Queries
	ttl     time.Duration
	org     string
	run     recordedRun

	entities  Entities
	renewedAt time.Time

	stopRenewing func()
}

// Entities is what is recorded for the organization: at first what earlier
// runs left there, then what Record last wrote.
func (l *Lease) Entities() Entities { return l.entities }

// Hold keeps the lease alive until the run finishes, renewing it in the
// background. The context it returns is canceled, with ErrLeaseLost as its
// cause, as soon as the lease is lost.
func (l *Lease) Hold(ctx context.Context) context.Context {
	held, cancel := context.WithCancelCause(ctx)
	stop, stopped := make(chan struct{}), make(chan struct{})
	go func() {
		defer close(stopped)
		l.renew(held, cancel, stop)
	}()
	l.stopRenewing = func() {
		close(stop)
		<-stopped
		cancel(nil)
		l.stopRenewing = nil
	}
	return held
}

func (l *Lease) renew(ctx context.Context, lost context.CancelCauseFunc, stop <-chan struct{}) {
	every := l.ttl / renewalsPerLease
	ticker := time.NewTicker(every)
	defer ticker.Stop()

	renewedAt := l.renewedAt
	for {
		select {
		case <-stop:
			return
		case <-ctx.Done():
			return
		case <-ticker.C:
		}

		asked := time.Now()
		renewCtx, cancel := context.WithTimeout(ctx, every)
		rows, err := l.queries.RenewDemoSeedRun(renewCtx, sqlc.RenewDemoSeedRunParams{
			ExternalOrganizationID: l.org, Owner: l.run.Owner,
		})
		cancel()
		switch {
		case err == nil && rows == 0:
			lost(ErrLeaseLost)
			return
		case err == nil:
			renewedAt = asked
		// The next attempt may end after the lease does, when another run may
		// already have taken the row: stop before that.
		case time.Since(renewedAt)+2*every > l.ttl:
			slog.ErrorContext(ctx, "demo run stopped: its lease could not be renewed", "external_organization_id", l.org, "error", err)
			lost(ErrLeaseLost)
			return
		default:
			slog.WarnContext(ctx, "demo run lease not renewed, trying again", "external_organization_id", l.org, "error", err)
		}
	}
}

// Record replaces the recorded list with entities, all that runs created and
// none removed since. The dataset stays marked incomplete until FinishSeeded.
func (l *Lease) Record(ctx context.Context, entities Entities) error {
	encoded, err := l.encode(entities, l.run)
	if err != nil {
		return err
	}
	rows, err := l.queries.RecordDemoSeedRunEntities(ctx, sqlc.RecordDemoSeedRunEntitiesParams{
		ExternalOrganizationID: l.org, Owner: l.run.Owner, Entities: encoded,
	})
	if err != nil {
		return fmt.Errorf("record entities: %w", err)
	}
	if rows == 0 {
		return ErrLeaseLost
	}
	l.entities = entities
	return nil
}

// FinishSeeded ends a seed that created the whole dataset, storing the slugs
// Reset will later need to delete exactly that.
func (l *Lease) FinishSeeded(ctx context.Context, entities Entities) error {
	encoded, err := json.Marshal(record{Entities: entities})
	if err != nil {
		return fmt.Errorf("encode entities: %w", err)
	}
	return l.finish(ctx, StatusSucceeded, encoded)
}

// FinishReset ends a reset that removed everything recorded: the org has no
// demo data again.
func (l *Lease) FinishReset(ctx context.Context) error {
	return l.finish(ctx, StatusSucceeded, nil)
}

// FinishFailed ends a run that did not complete. What is recorded stays, for
// the next seed or reset to remove.
func (l *Lease) FinishFailed(ctx context.Context, reason Reason) error {
	encoded, err := l.encode(l.entities, recordedRun{Operation: l.run.Operation, Failure: reason})
	if err != nil {
		return err
	}
	return l.finish(ctx, StatusFailed, encoded)
}

func (l *Lease) encode(entities Entities, run recordedRun) ([]byte, error) {
	encoded, err := json.Marshal(record{Entities: entities, recordState: recordState{Incomplete: true, Run: &run}})
	if err != nil {
		return nil, fmt.Errorf("encode entities: %w", err)
	}
	return encoded, nil
}

func (l *Lease) finish(ctx context.Context, status Status, entities []byte) error {
	if l.stopRenewing != nil {
		l.stopRenewing()
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), finishTimeout)
	defer cancel()

	rows, err := l.queries.FinishDemoSeedRun(ctx, sqlc.FinishDemoSeedRunParams{
		ExternalOrganizationID: l.org, Owner: l.run.Owner, Status: string(status), Entities: entities,
	})
	if err != nil {
		return fmt.Errorf("finish %s run: %w", l.run.Operation, err)
	}
	if rows == 0 {
		return ErrLeaseLost
	}
	return nil
}
