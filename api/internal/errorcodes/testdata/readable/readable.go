// Package readable raises problem codes in each way internal/errorcodes is
// meant to read one. It is only ever loaded by that package's tests.
package readable

import (
	"errors"
	"net/http"
	"time"

	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

const operation = "Readable"

// Constructors: the status is the constructor's, the code a constant.
func constructors() []error {
	return []error{
		kaitenerrors.NotFound("Readable.NotFound", "gone"),
		kaitenerrors.Conflict(operation+".Taken", "taken"),
		kaitenerrors.Wrap(errors.New("cause"), kaitenerrors.KindUnavailable, "Readable.Wrapped", "wrapped"),
		kaitenerrors.NewProblem(http.StatusTeapot, "Readable.Teapot", "short and stout", ""),
		&kaitenerrors.Error{Kind: kaitenerrors.KindForbidden, Code: "Readable.Literal", Message: "no"},
	}
}

// A closure shared by several reasons: the operation is known, the reason is
// what each caller names.
func closure() error {
	invalid := func(reason, message string) error {
		return kaitenerrors.UnprocessableEntity(operation+"."+reason, message)
	}
	if time.Now().IsZero() {
		return invalid("Empty", "empty")
	}
	return invalid("TooLong", "too long")
}

// A function that completes a code from a parameter, called with constants.
func lock(code string) error { return kaitenerrors.Conflict(code, "locked") }

func locked() error { return lock("Readable.Locked") }

// An operation handed down to a helper that adds its own reason: a helper of
// a helper, with two codes from one parameter.
func notActive(op string) error {
	if time.Now().IsZero() {
		return kaitenerrors.Conflict(op+".NotActive", "not active")
	}
	return kaitenerrors.NotFound(op+".Missing", "missing")
}

func viaHelper() []error { return []error{notActive("Readable"), notActive("Readable2")} }

// Constants held in a local, ranged over, or kept in a struct field.
func locals(failed bool) error {
	code := "Readable.Local"
	if failed {
		code = "Readable.LocalOther"
	}
	return kaitenerrors.Validation(code, "invalid")
}

func ranged() []error {
	var out []error
	for _, reason := range []string{"RangeA", "RangeB"} {
		out = append(out, kaitenerrors.Conflict("Readable."+reason, "ranged"))
	}
	return out
}

type transition struct{ Operation string }

var transitions = []transition{{Operation: "Archive"}, {Operation: "Unarchive"}}

func fields() []error {
	var out []error
	for _, tr := range transitions {
		out = append(out, kaitenerrors.Conflict(tr.Operation+".WrongState", "wrong state"))
	}
	return out
}

// Retry-After: a literal, a computed duration, and TooManyRequests' own.
func retries(wait time.Duration) []error {
	return []error{
		kaitenerrors.Unavailable("Readable.Later", "later").WithRetryAfter(90 * time.Second),
		kaitenerrors.Unavailable("Readable.Sooner", "sooner").WithRetryAfter(max(wait, 30*time.Second)),
		kaitenerrors.TooManyRequests("Readable.Slow", "slow", wait),
		kaitenerrors.TooManyRequests("Readable.Steady", "steady", 10*time.Second),
	}
}

// A code only named as the value of an error detail is not an answer.
func detail() map[string]any {
	return map[string]any{"code": "Readable.OnlyAValue"}
}

// A constant that is not UseCase.Reason is a generic code.
func generic() error { return kaitenerrors.Validation("READABLE_GENERIC", "generic") }
