package betafeatures

import (
	"context"
	"errors"
	"log/slog"
	"slices"
	"strings"

	"github.com/gofiber/fiber/v3"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
	"github.com/kaitencloud/kaiten/api/pkg/externalid"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/beta"
	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/platform/principal"
)

var (
	// errNotFound is a KbK read that found nothing.
	errNotFound = errors.New("not found on kbk")
	// errRefused is a metadata write the KbK refused on validation: a declared
	// list whose enumeration does not hold the slug yet.
	errRefused = errors.New("refused by kbk metadata validation")
)

// betaLists is the customer's two lists on the organization's tracked
// instance. An absent list is empty.
type betaLists struct {
	optIn  []string
	optOut []string
}

// kbk is what setting a beta reads and writes on KbK.
type kbk interface {
	// flagStage is the stage in the metadata of the flag slug, "" when it
	// carries none, and errNotFound when there is no such flag.
	flagStage(ctx context.Context, flagSlug string) (string, error)
	// betaLists reads the two lists of the instance slug, errNotFound when
	// there is no such instance.
	betaLists(ctx context.Context, instanceSlug string) (betaLists, error)
	// writeBetaLists writes both lists in one metadata merge.
	writeBetaLists(ctx context.Context, instanceSlug string, lists betaLists) error
}

// Handler serves PUT /beta-features/{flagSlug}.
type Handler struct {
	kbk kbk
}

// SetFeatureRequest is the state the caller wants the beta in.
type SetFeatureRequest struct {
	Enabled *bool `json:"enabled"`
}

// Feature is the beta's state for the caller's organization after the call.
type Feature struct {
	FlagSlug string `json:"flagSlug"`
	Enabled  bool   `json:"enabled"`
}

// SetFeature turns the beta the path names on or off for the caller's own
// organization.
func (h *Handler) SetFeature(c fiber.Ctx) error {
	ctx := c.Context()
	p, ok := principal.FromContext(ctx)
	if !ok {
		return kaitenerrors.Unauthorized("SetBetaFeature.NoPrincipal", "no authenticated caller in context")
	}

	flagSlug := strings.TrimSpace(c.Params("flagSlug"))
	var body SetFeatureRequest
	if err := c.Bind().Body(&body); err != nil {
		return kaitenerrors.Validation("SetBetaFeature.InvalidBody", "invalid request body")
	}
	if body.Enabled == nil {
		return kaitenerrors.Validation("SetBetaFeature.InvalidBody", "enabled is required")
	}
	enabled := *body.Enabled
	organizationID := externalid.DeriveOrganizationID(p.ExternalOrganizationID)

	// The stage is the trust boundary. One refusal for every flag that is not
	// a public or open beta, so that the answer does not tell a private beta
	// from a flag that does not exist.
	stage, err := h.kbk.flagStage(ctx, flagSlug)
	if err != nil && !errors.Is(err, errNotFound) {
		slog.ErrorContext(ctx, "beta features: the flag could not be read on KbK",
			"organizationId", organizationID, "flagSlug", flagSlug, "error", err)

		return unavailable()
	}
	if errors.Is(err, errNotFound) || !beta.CustomerToggles(stage) {
		return kaitenerrors.Forbidden("SetBetaFeature.NotToggleable",
			"no beta that an organization turns on or off for itself is named "+flagSlug)
	}

	// The organization's KbK instance is the one its id names.
	instanceSlug := organizationID.String()
	current, err := h.kbk.betaLists(ctx, instanceSlug)
	if errors.Is(err, errNotFound) {
		return kaitenerrors.NotFound("SetBetaFeature.NotProvisioned",
			"this organization has no account on Kaiten's control plane yet")
	}
	if err != nil {
		slog.ErrorContext(ctx, "beta features: the organization's KbK instance could not be read",
			"organizationId", organizationID, "error", err)

		return unavailable()
	}

	wanted := move(current, flagSlug, enabled)
	if !slices.Equal(wanted.optIn, current.optIn) || !slices.Equal(wanted.optOut, current.optOut) {
		err := h.kbk.writeBetaLists(ctx, instanceSlug, wanted)
		if errors.Is(err, errRefused) {
			slog.ErrorContext(ctx, "beta features: KbK refused the lists; is the slug in the fields' enumeration?",
				"organizationId", organizationID, "flagSlug", flagSlug, "error", err)

			return kaitenerrors.Conflict("SetBetaFeature.NotAccepted",
				"Kaiten has not opened "+flagSlug+" to this setting yet")
		}
		if err != nil {
			slog.ErrorContext(ctx, "beta features: the organization's KbK instance could not be written",
				"organizationId", organizationID, "flagSlug", flagSlug, "error", err)

			return unavailable()
		}
	}

	return c.JSON(Feature{FlagSlug: flagSlug, Enabled: enabled})
}

// move is lists with flagSlug in optIn and out of optOut when enabled, and the
// reverse otherwise. Each list comes out without duplicates, in its order.
func move(lists betaLists, flagSlug string, enabled bool) betaLists {
	optIn, optOut := distinct(lists.optIn), distinct(lists.optOut)
	if enabled {
		return betaLists{optIn: with(optIn, flagSlug), optOut: without(optOut, flagSlug)}
	}

	return betaLists{optIn: without(optIn, flagSlug), optOut: with(optOut, flagSlug)}
}

func distinct(list []string) []string {
	out := make([]string, 0, len(list))
	for _, slug := range list {
		if !slices.Contains(out, slug) {
			out = append(out, slug)
		}
	}

	return out
}

func with(list []string, slug string) []string {
	if slices.Contains(list, slug) {
		return list
	}

	return append(list, slug)
}

func without(list []string, slug string) []string {
	return slices.DeleteFunc(slices.Clone(list), func(s string) bool { return s == slug })
}

func unavailable() error {
	return kaitenerrors.Unavailable("SetBetaFeature.Unavailable", "Kaiten's control plane could not be reached; retry in a moment")
}
