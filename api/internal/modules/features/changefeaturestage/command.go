package changefeaturestage

import "github.com/kaitencloud/kaiten/api/internal/modules/features/schema"

// Command is the move: the stage, and the Release and the note it may come
// with.
type Command = schema.FeatureStageChange
