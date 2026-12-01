package server

import (
	"log/slog"

	"github.com/danielgtaylor/huma/v2"
	"github.com/gofiber/fiber/v3"
	slogfiber "github.com/samber/slog-fiber"

	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// logProblemCodes puts the code of a huma operation's error body on the
// request's access log line. huma writes a typed error itself, so the line
// slog-fiber logs for it says only the status text ("Unprocessable Entity"),
// and which of an operation's refusals it was is lost. The errors Fiber's own
// error handler renders already have a line of their own with the code
// (pkg/fiberapi).
//
// The code alone: never the detail, the errors[] values or the body, which
// can carry what the caller sent. Applied after kaitenhuma.ConfigureErrors,
// whose transformer turns every error body into an apierrors.Problem.
func logProblemCodes(config huma.Config) huma.Config {
	config.Transformers = append(config.Transformers, logProblemCode)
	return config
}

func logProblemCode(ctx huma.Context, _ string, v any) (any, error) {
	problem, ok := v.(*kaitenerrors.Problem)
	if !ok || problem.Code == "" {
		return v, nil
	}
	if c, ok := fiberCtx(ctx); ok {
		slogfiber.AddCustomAttributes(c, slog.String("code", problem.Code))
	}
	return v, nil
}

// fiberCtx is the Fiber context under a huma one. humafiber.Unwrap does the
// same, but panics on a context from another adapter.
func fiberCtx(ctx huma.Context) (fiber.Ctx, bool) {
	for {
		wrapped, ok := ctx.(interface{ Unwrap() huma.Context })
		if !ok {
			break
		}
		ctx = wrapped.Unwrap()
	}
	c, ok := ctx.(interface{ Unwrap() fiber.Ctx })
	if !ok {
		return nil, false
	}
	return c.Unwrap(), true
}
