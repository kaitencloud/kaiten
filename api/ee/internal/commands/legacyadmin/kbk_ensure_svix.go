package legacyadmin

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"k8s.io/client-go/kubernetes"

	"github.com/kaitencloud/kaiten/api/ee/internal/commands/legacyadmin/svixprovisioning"
)

// An empty plan means the saved binding was verified and must not be rewritten.
// The root token is fetched only on the fresh path after checking both outputs.
type localSvixPlan struct{ rootToken string }

func preflightLocalSvix(ctx context.Context, cfg kbkEnsureConfig, kube kubernetes.Interface, orgID uuid.UUID, fresh bool) (localSvixPlan, error) {
	s := cfg.svix
	envToken, err := svixprovisioning.ReadIssuedToken(ctx, kube, s.namespace, s.secretName, s.secretKey)
	if err != nil {
		return localSvixPlan{}, err
	}
	signature, err := svixprovisioning.ReadIssuedToken(ctx, kube, s.namespace, s.secretName, s.onboardingSecretKey)
	if err != nil {
		return localSvixPlan{}, err
	}
	if !fresh {
		if envToken == "" || signature == "" {
			return localSvixPlan{}, errors.New("initialized vendor is missing its Svix runtime token or onboarding signature; restore the original Secret")
		}
		endpoint, err := svixprovisioning.VerifyOnboardingEndpoint(ctx, envToken, orgID.String(), s.onboardingURL, s.onboardingEventTypes)
		if err != nil {
			return localSvixPlan{}, err
		}
		current, err := svixprovisioning.FetchEndpointSecret(ctx, envToken, orgID.String(), endpoint)
		if err != nil {
			return localSvixPlan{}, err
		}
		if current != signature {
			return localSvixPlan{}, errors.New("saved Svix signing secret does not match the configured onboarding endpoint")
		}
		return localSvixPlan{}, nil
	}
	if envToken != "" || signature != "" {
		return localSvixPlan{}, errors.New("Svix output exists without a durable vendor identity")
	}
	rootToken, err := svixprovisioning.FetchRootToken(ctx, s.awsRegion, s.rootReaderRoleARN, s.rootSecretID)
	if err != nil {
		return localSvixPlan{}, fmt.Errorf("fetch Svix root token: %w", err)
	}
	if rootToken == "" {
		return localSvixPlan{}, errors.New("Svix root token is empty")
	}
	if err := svixprovisioning.RequireAbsentEnvironment(ctx, rootToken, s.environmentName); err != nil {
		return localSvixPlan{}, err
	}
	return localSvixPlan{rootToken: rootToken}, nil
}

func (plan localSvixPlan) ensure(ctx context.Context, cfg kbkEnsureConfig, kube kubernetes.Interface, orgID uuid.UUID) error {
	if plan.rootToken == "" {
		return nil
	}
	s := cfg.svix
	env, err := svixprovisioning.CreateFirstEnvironment(ctx, plan.rootToken, s.environmentName, s.environmentType)
	if err != nil {
		return err
	}
	envToken, err := svixprovisioning.MintEnvironmentToken(ctx, plan.rootToken, env.Id, s.tokenName)
	if err != nil {
		return err
	}
	if err := svixprovisioning.PublishIssuedToken(ctx, kube, s.namespace, s.secretName, s.secretKey, envToken); err != nil {
		return err
	}

	if _, err := svixprovisioning.ImportCatalog(ctx, envToken, cfg.svixSpec); err != nil {
		return fmt.Errorf("import Svix catalog in new environment: %w", err)
	}
	appID := orgID.String()
	endpoint, err := svixprovisioning.EnsureOnboardingEndpoint(ctx, envToken, appID, s.onboardingURL, s.onboardingEventTypes)
	if err != nil {
		return err
	}
	signature, err := svixprovisioning.FetchEndpointSecret(ctx, envToken, appID, endpoint)
	if err != nil {
		return err
	}
	return svixprovisioning.PublishIssuedToken(ctx, kube, s.namespace, s.secretName, s.onboardingSecretKey, signature)
}
