package common

import (
	"context"
	"errors"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/incomingwebhooks/clerk/schema"
)

// ErrNoOp signals that a handler completed successfully but performed no action
// (e.g. the entity did not exist, or was already deleted). The endpoint
// should return 204 No Content.
var ErrNoOp = errors.New("no-op")

type Handler interface {
	Handle(ctx context.Context, event schema.Event) error
}
