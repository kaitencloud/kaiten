// Package svix provides helpers shared by every module that talks to the
// Svix API (outbound webhook subscriptions, delivery, and future
// consumers), ported from kaiten's internal/infrastructure/svix.
package svix

import (
	"errors"
	"fmt"
	"net/http"
	"strings"

	apperrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	svixsdk "github.com/svix/svix-webhooks/go"
)

// maxResponseBody bounds what ResponseBody returns, so a proxy's HTML error page
// cannot fill a log line.
const maxResponseBody = 1024

// ResponseBody is the body Svix answered a failed call with, for the log line
// beside it, or "" when err did not come from a Svix response.
//
// The SDK's error text is only the status ("status code 422 Unprocessable
// Entity"). What Svix actually objected to -- an event type the environment does
// not have, a URL it will not deliver to -- is only in the body, and without it
// a 422 cannot be told apart from any other.
func ResponseBody(err error) string {
	var svixErr *svixsdk.Error
	if !errors.As(err, &svixErr) {
		return ""
	}
	body := string(svixErr.Body())
	if len(body) > maxResponseBody {
		body = body[:maxResponseBody] + "…"
	}
	return body
}

// Status is the HTTP status Svix answered a failed call with, or 0 when err did
// not come from a Svix response (a transport error, a timeout, a body that did
// not decode).
//
// Classify by this, never by the error text: a transport error's text holds
// its request URL, and that URL holds the application id, a UUID that can
// contain "404" or "409".
func Status(err error) int {
	var svixErr *svixsdk.Error
	if !errors.As(err, &svixErr) {
		return 0
	}
	return svixErr.Status()
}

// IsNotFoundStatus reports whether Svix answered 404, from the status on the
// SDK's error rather than from its text (see Status).
func IsNotFoundStatus(err error) bool {
	return Status(err) == http.StatusNotFound
}

// IsRateLimited reports whether Svix answered 429, from the status on the SDK's
// error rather than from its text (see Status). Every organization's calls go
// through one Svix key, so a 429 says that key is over Svix's rate, not that
// the caller is over its own: answer it as the webhook service being
// unavailable for a moment, never as the caller's 429.
func IsRateLimited(err error) bool {
	return Status(err) == http.StatusTooManyRequests
}

// IsNotFound checks if a raw Svix SDK error is a 404 (application/resource
// not found). Unlike apperrors.IsNotFound, this inspects a Svix SDK error
// directly, before it's been converted via MapError.
func IsNotFound(err error) bool {
	if err == nil {
		return false
	}
	errStr := strings.ToLower(err.Error())
	return strings.Contains(errStr, "404") || strings.Contains(errStr, "not found")
}

// MapError converts a Svix SDK error into the appropriate apperrors.Error.
func MapError(err error) error {
	if err == nil {
		return nil
	}

	errStr := strings.ToLower(err.Error())

	switch {
	case strings.Contains(errStr, "404") || strings.Contains(errStr, "not found"):
		return apperrors.NotFound("Svix.NotFound", fmt.Sprintf("Webhook not found: %v", err))
	case strings.Contains(errStr, "409") || strings.Contains(errStr, "conflict"):
		return apperrors.Conflict("Svix.Conflict", fmt.Sprintf("Webhook already exists: %v", err))
	case strings.Contains(errStr, "422") || strings.Contains(errStr, "validation"):
		return apperrors.UnprocessableEntity("Svix.ValidationError", fmt.Sprintf("Validation error: %v", err))
	case strings.Contains(errStr, "400") || strings.Contains(errStr, "bad request"):
		return apperrors.Validation("Svix.BadRequest", fmt.Sprintf("Invalid request to Svix: %v", err))
	case strings.Contains(errStr, "401") || strings.Contains(errStr, "unauthorized"):
		return apperrors.Unauthorized("Svix.Unauthorized", fmt.Sprintf("Svix authentication failed: %v", err))
	default:
		return apperrors.Internal("Svix.CommunicationFailure", fmt.Sprintf("Failed to communicate with webhook service: %v", err))
	}
}
