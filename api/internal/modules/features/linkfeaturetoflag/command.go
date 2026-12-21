package linkfeaturetoflag

import "github.com/kaitencloud/kaiten/api/internal/modules/features/schema"

// Command is the link as it should be: its role, when it has one.
type Command = schema.FeatureFlagLinkChange
