package receiveevent

import (
	"errors"
	"log/slog"

	"github.com/gofiber/fiber/v3"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/incomingwebhooks/clerk/common"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/incomingwebhooks/clerk/schema"
)

func RegisterEndpoint(router fiber.Router, handlers map[string]common.Handler) {
	router.Post("/clerk/event", func(c fiber.Ctx) error {
		// Bound by hand since kaiten dropped fiberapi.ParseAndValidateBody, the
		// pre-Huma body path this used to go through. Only the bind half of it
		// ever did anything here: schema.Event carries no validate tags, and its
		// UnmarshalJSON is where a malformed event is rejected.
		request := new(schema.Event)
		if err := c.Bind().Body(request); err != nil {
			return apierrors.FromValidationError(err)
		}
		slog.DebugContext(c.Context(), "received clerk webhook event", "type", request.Type)

		handler, ok := handlers[request.Type]
		if !ok {
			// Clerk still sends create/update events (and any other type
			// this module doesn't act on) regardless of whether anything
			// here handles them — JIT provisioning covers those. Accept
			// and drop rather than error, so Svix doesn't retry forever.
			slog.DebugContext(c.Context(), "clerk webhook event has no handler here, ignoring", "type", request.Type)
			return c.SendStatus(fiber.StatusNoContent)
		}

		if err := handler.Handle(c.Context(), *request); err != nil {
			if errors.Is(err, common.ErrNoOp) {
				return c.SendStatus(fiber.StatusNoContent)
			}
			return err
		}

		return c.SendStatus(fiber.StatusOK)
	})
}
