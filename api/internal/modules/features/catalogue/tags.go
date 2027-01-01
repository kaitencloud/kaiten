package catalogue

import (
	"fmt"
	"regexp"
	"slices"
)

// The bounds of a Feature's tags, as the contract publishes them and
// feature_tags_check holds the count.
const (
	MaxTags      = 20
	MaxTagLength = 50
)

// tagPattern is the contract's pattern on a tag: lowercase letters and
// digits, in words joined by single hyphens.
var tagPattern = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)

// NormalizeTags checks a Feature's tags and returns them as they are stored
// and answered: without duplicates, sorted, and never nil. The HTTP schema
// refuses a malformed tag first; this holds every other caller to the same
// rules. A tag is only ASCII, so its length in bytes is its length.
func NormalizeTags(tags []string) ([]string, error) {
	normalized := make([]string, 0, len(tags))
	seen := make(map[string]bool, len(tags))
	for _, tag := range tags {
		if len(tag) > MaxTagLength || !tagPattern.MatchString(tag) {
			return nil, fmt.Errorf("tag %q is not 1 to %d lowercase letters and digits in words joined by single hyphens", tag, MaxTagLength)
		}
		if seen[tag] {
			continue
		}
		seen[tag] = true
		normalized = append(normalized, tag)
	}
	if len(normalized) > MaxTags {
		return nil, fmt.Errorf("a Feature carries at most %d tags, not %d", MaxTags, len(normalized))
	}
	slices.Sort(normalized)
	return normalized, nil
}
