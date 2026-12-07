// Package platformhttp implements Clerk deletions for the split rollback role.
package platformhttp

import (
	"context"
	"errors"
	"net/http"

	"github.com/google/uuid"
	sdk "github.com/kaitencloud/sdk-go"

	"github.com/kaitencloud/kaiten/api/ee/internal/saas/modules/incomingwebhooks/clerk/common"
)

type deleter struct{ client *sdk.PlatformClient }

func New(baseURL, bearer string) (common.Deleter, error) {
	client, err := sdk.NewPlatformClient(baseURL, sdk.WithBearerToken(bearer))
	if err != nil {
		return nil, err
	}
	return deleter{client: client}, nil
}

func (d deleter) DeleteOrganization(ctx context.Context, id uuid.UUID) error {
	return result(d.client.Organizations.Delete(ctx, id.String()))
}

func (d deleter) DeleteMembership(ctx context.Context, organization, user uuid.UUID) error {
	return result(d.client.Organizations.DeleteMembership(ctx, organization.String(), user.String()))
}

func (d deleter) DeleteUser(ctx context.Context, id uuid.UUID) error {
	return result(d.client.Users.Delete(ctx, id.String()))
}

func result(err error) error {
	var sdkErr *sdk.Error
	if errors.As(err, &sdkErr) && sdkErr.StatusCode == http.StatusNotFound {
		return common.ErrNoOp
	}
	return err
}
