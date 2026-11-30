package catalogue

import (
	"unicode/utf8"

	"github.com/kaitencloud/kaiten/api/internal/modules/features/schema"
	"github.com/kaitencloud/kaiten/api/internal/shared/slugutil"
	"github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// The bounds the contract publishes on a Feature's name and description.
const (
	maxNameLength        = 100
	maxDescriptionLength = 2000
)

// Draft is a Feature as a create or an update writes it, checked and
// normalized.
type Draft struct {
	Slug        string
	Name        string
	Description *string
	// Stage is the stage the body names; empty when it names none.
	Stage schema.Stage
	// Target is nil when the body sets none.
	Target *Target
	// Tags are deduplicated and sorted, and never nil.
	Tags []string
}

// Prepare checks a Feature written by a create or an update and normalizes
// it: its tags deduplicated and sorted, its target's period read as a unit
// and a first day. The HTTP schema refuses a malformed member first; Prepare
// holds every other caller to the same rules, with <operation>.InvalidFeature.
// A full replace: what the Feature omits is cleared, not kept.
func Prepare(feature schema.Feature, operation string) (Draft, error) {
	invalid := func(reason string) (Draft, error) {
		return Draft{}, apierrors.UnprocessableEntity(operation+".InvalidFeature", reason)
	}
	if !slugutil.Validate(feature.Slug) {
		return invalid(slugutil.InvalidReason(feature.Slug))
	}
	if length := utf8.RuneCountInString(feature.Name); length < 1 || length > maxNameLength {
		return invalid("a Feature's name is 1 to 100 characters")
	}
	if feature.Description != nil && utf8.RuneCountInString(*feature.Description) > maxDescriptionLength {
		return invalid("a Feature's description is at most 2000 characters")
	}
	if feature.Stage != "" && !feature.Stage.Valid() {
		return invalid("a Feature's stage is one of PLANNED, ALPHA, BETA, GA, DEPRECATED and ARCHIVED")
	}
	tags, err := NormalizeTags(feature.Tags)
	if err != nil {
		return invalid(err.Error())
	}
	target, err := ParseTarget(feature.Target)
	if err != nil {
		return invalid(err.Error())
	}
	return Draft{
		Slug:        feature.Slug,
		Name:        feature.Name,
		Description: feature.Description,
		Stage:       feature.Stage,
		Target:      target,
		Tags:        tags,
	}, nil
}
