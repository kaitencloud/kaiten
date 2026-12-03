package demoadapter

import (
	"context"

	sdk "github.com/kaitencloud/sdk-go"

	"github.com/kaitencloud/kaiten/api/internal/kaiten"
	"github.com/kaitencloud/kaiten/api/internal/platform/caller"
	"github.com/kaitencloud/kaiten/api/internal/shared/pagination"
)

func (a adapter) billingCapabilities(ctx context.Context) (sdk.BillingCapabilities, error) {
	return invoke(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) (sdk.BillingCapabilities, error) {
		caps, err := k.Billing().GetCapabilities(ctx, cl)
		if err != nil {
			return sdk.BillingCapabilities{}, err
		}
		out := sdk.BillingCapabilities{Enabled: caps.Enabled}
		if caps.DisabledReason != nil {
			out.DisabledReason = new(sdk.BillingCapabilitiesDisabledReason(*caps.DisabledReason))
		}
		return out, nil
	})
}

func (a adapter) createServiceAccount(ctx context.Context, in sdk.ServiceAccountInput) (sdk.ServiceAccount, error) {
	return invoke(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) (sdk.ServiceAccount, error) {
		account, err := k.ServiceAccounts().Create(ctx, cl, in.Name, in.Slug)
		if err != nil {
			return sdk.ServiceAccount{}, err
		}
		return sdk.ServiceAccount{ExternalId: &account.ExternalID}, nil
	})
}

func (a adapter) getServiceAccount(ctx context.Context, slug string) (sdk.ServiceAccount, error) {
	return invoke(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) (sdk.ServiceAccount, error) {
		account, err := k.ServiceAccounts().Get(ctx, cl, slug)
		if err != nil {
			return sdk.ServiceAccount{}, err
		}
		return sdk.ServiceAccount{ExternalId: &account.ExternalID}, nil
	})
}

func (a adapter) createServiceAccountToken(ctx context.Context, slug string, in sdk.TokenInput) (sdk.PlainToken, error) {
	return invoke(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) (sdk.PlainToken, error) {
		token, err := k.ServiceAccounts().CreateToken(ctx, cl, slug, in.Name, in.Slug, in.Scopes, in.ExpiresAt)
		if err != nil {
			return sdk.PlainToken{}, err
		}
		return sdk.PlainToken{Id: new(token.ID.String()), Token: &token.Value}, nil
	})
}

func (a adapter) listServiceAccountTokens(ctx context.Context, slug string) ([]sdk.Token, error) {
	var tokens []sdk.Token
	var cursor *string
	for {
		page, err := invoke(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) (pagination.Page[sdk.Token], error) {
			result, err := k.ServiceAccounts().ListTokens(ctx, cl, slug, pagination.DefaultLimit, cursor)
			if err != nil {
				return pagination.Page[sdk.Token]{}, err
			}
			out := pagination.Page[sdk.Token]{NextCursor: result.NextCursor}
			for _, token := range result.Items {
				out.Items = append(out.Items, sdk.Token{Name: token.Name, Slug: &token.Slug, RevokedAt: token.RevokedAt})
			}
			return out, nil
		})
		if err != nil {
			return nil, err
		}
		tokens = append(tokens, page.Items...)
		cursor = page.NextCursor
		if cursor == nil {
			return tokens, nil
		}
	}
}

func (a adapter) revokeServiceAccountToken(ctx context.Context, slug, token string) error {
	return execute(a, ctx, func(ctx context.Context, k *kaiten.Kaiten, cl caller.OrganizationCaller) error {
		return k.ServiceAccounts().DeleteToken(ctx, cl, slug, token)
	})
}
