package common

import (
	"context"

	"github.com/google/uuid"
)

// Deleter applies Clerk deletions through Core's scoped Platform operations.
// An absent target returns ErrNoOp in either transport.
type Deleter interface {
	DeleteOrganization(context.Context, uuid.UUID) error
	DeleteMembership(context.Context, uuid.UUID, uuid.UUID) error
	DeleteUser(context.Context, uuid.UUID) error
}
