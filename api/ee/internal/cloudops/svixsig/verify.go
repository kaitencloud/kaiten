// Package svixsig verifies the shared Svix v1 wire signature. Callers own
// key selection, provider-specific identity policy and durable acceptance;
// this package never loads configuration or shares a key across receivers.
package svixsig

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"strconv"
	"strings"
	"time"
)

const (
	MaxBodyBytes       = 256 * 1024
	MaxSignatureBytes  = 2048
	MaxTimestampBytes  = 19
	MaxDeliveryIDBytes = 128
	maxSigningKeyBytes = 128
	timestampTolerance = 5 * time.Minute
)

var (
	ErrSignature   = errors.New("invalid webhook signature")
	ErrUnavailable = errors.New("webhook signature verification unavailable")
)

type Headers struct{ ID, Timestamp, Signature string }

// Verify reads a fresh key for the configured consumer. The caller may
// additionally require a provider-specific ID prefix before invoking it.
func Verify(ctx context.Context, body []byte, headers Headers, load func(context.Context) (string, error), now func() time.Time) error {
	if load == nil || now == nil || ctx.Err() != nil {
		return ErrUnavailable
	}
	if len(body) > MaxBodyBytes || !ValidDeliveryID(headers.ID) || len(headers.Timestamp) > MaxTimestampBytes ||
		len(headers.Signature) == 0 || len(headers.Signature) > MaxSignatureBytes {
		return ErrSignature
	}
	seconds, err := strconv.ParseInt(headers.Timestamp, 10, 64)
	if err != nil || seconds <= 0 || strconv.FormatInt(seconds, 10) != headers.Timestamp || !fresh(seconds, now()) {
		return ErrSignature
	}
	secret, err := load(ctx)
	if err != nil || ctx.Err() != nil {
		return ErrUnavailable
	}
	encoded, prefixed := strings.CutPrefix(secret, "whsec_")
	if !prefixed || len(encoded) > base64.StdEncoding.EncodedLen(maxSigningKeyBytes) {
		return ErrUnavailable
	}
	key, err := base64.StdEncoding.Strict().DecodeString(encoded)
	if err != nil || len(key) < 16 || len(key) > maxSigningKeyBytes || base64.StdEncoding.EncodeToString(key) != encoded {
		return ErrUnavailable
	}
	mac := hmac.New(sha256.New, key)
	_, _ = mac.Write([]byte(headers.ID + "." + headers.Timestamp + "."))
	_, _ = mac.Write(body)
	want := mac.Sum(nil)

	// A single header may contain multiple versioned signatures. Unknown
	// versions cannot authenticate a request.
	valid := false
	for token := range strings.FieldsSeq(headers.Signature) {
		digest, versionOK := strings.CutPrefix(token, "v1,")
		if !versionOK || len(digest) != base64.StdEncoding.EncodedLen(sha256.Size) {
			continue
		}
		got, err := base64.StdEncoding.Strict().DecodeString(digest)
		if err == nil && hmac.Equal(want, got) {
			valid = true
		}
	}
	if ctx.Err() != nil {
		return ErrUnavailable
	}
	if !valid || !fresh(seconds, now()) {
		return ErrSignature
	}
	return nil
}

func fresh(seconds int64, now time.Time) bool {
	tolerance := int64(timestampTolerance / time.Second)
	return now.Unix()-tolerance <= seconds && seconds <= now.Unix()+tolerance
}

func ValidDeliveryID(value string) bool {
	if len(value) == 0 || len(value) > MaxDeliveryIDBytes {
		return false
	}
	for _, c := range value {
		if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '_' || c == '-') {
			return false
		}
	}
	return true
}
