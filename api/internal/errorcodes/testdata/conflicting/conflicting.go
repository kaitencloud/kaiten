// Package conflicting answers one code with two statuses, which no list can
// state. It is only ever loaded by internal/errorcodes's tests.
package conflicting

import kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"

func a() error { return kaitenerrors.NotFound("Conflicting.Twice", "gone") }

func b() error { return kaitenerrors.Conflict("Conflicting.Twice", "taken") }
