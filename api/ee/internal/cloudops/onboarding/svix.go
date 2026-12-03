package onboarding

import (
	"context"
	"errors"
	"time"

	"github.com/kaitencloud/kaiten/api/ee/internal/cloudops/svixsig"
)

var ErrOnboardingVerifierUnavailable = errors.New("onboarding signature verification unavailable")

// SvixVerifier reads only the distinct onboarding signing key for one
// deployment. This is separate from the Clerk verifier/key loader.
type SvixVerifier struct {
	load func(context.Context) (string, error)
	now  func() time.Time
}

var _ SignatureVerifier = (*SvixVerifier)(nil)

func NewSvixVerifier(load func(context.Context) (string, error)) (*SvixVerifier, error) {
	if load == nil {
		return nil, ErrOnboardingVerifierUnavailable
	}
	return &SvixVerifier{load: load, now: time.Now}, nil
}

func (v *SvixVerifier) VerifyOnboarding(ctx context.Context, body []byte, delivery SignedDelivery) error {
	if v == nil {
		return ErrOnboardingVerifierUnavailable
	}
	err := svixsig.Verify(ctx, body, svixsig.Headers{ID: delivery.ID, Timestamp: delivery.Timestamp,
		Signature: delivery.Signature}, v.load, v.now)
	if errors.Is(err, svixsig.ErrSignature) {
		return ErrInvalidOnboardingSignature
	}
	if err != nil {
		return ErrOnboardingVerifierUnavailable
	}
	return nil
}
