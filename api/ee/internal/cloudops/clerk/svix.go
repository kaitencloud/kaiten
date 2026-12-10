package clerk

import (
	"context"
	"errors"
	"time"

	"github.com/kaitencloud/kaiten/api/ee/internal/cloudops/svixsig"
)

var ErrVerificationUnavailable = errors.New("Clerk signature verification unavailable")

// SvixVerifier owns one Clerk issuer's key source. The shared protocol check
// does not select keys or authorize a delete; that belongs to Deleter.
type SvixVerifier struct {
	load func(context.Context) (string, error)
	now  func() time.Time
}

var _ Verifier = (*SvixVerifier)(nil)

func NewSvixVerifier(load func(context.Context) (string, error)) (*SvixVerifier, error) {
	if load == nil {
		return nil, ErrVerificationUnavailable
	}
	return &SvixVerifier{load: load, now: time.Now}, nil
}

func (v *SvixVerifier) VerifyClerk(ctx context.Context, body []byte, sig Signature) error {
	if v == nil || v.load == nil || v.now == nil || ctx.Err() != nil {
		return ErrVerificationUnavailable
	}
	if !providerID(sig.ID, "msg_") {
		return ErrSignature
	}
	err := svixsig.Verify(ctx, body, svixsig.Headers{ID: sig.ID, Timestamp: sig.Timestamp, Signature: sig.Value}, v.load, v.now)
	if errors.Is(err, svixsig.ErrSignature) {
		return ErrSignature
	}
	if err != nil {
		return ErrVerificationUnavailable
	}
	return nil
}
