package userdeleted

import (
	sdk "github.com/kaitencloud/sdk-go"

	"github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/incomingwebhooks/clerk/common"
)

// NewUseCase creates a new UserDeleted handler with all dependencies wired.
func NewUseCase(kaitenClient *sdk.PlatformClient) common.Handler {
	return NewHandler(kaitenClient)
}
