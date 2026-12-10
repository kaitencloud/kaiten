// Package svixprovisioning provisions a per-instance Svix environment:
// ensures it exists, mints (or reuses) its API token, imports event types
// from the API's OpenAPI spec, and writes the minted token to a Kubernetes
// Secret. These operations belong to the explicit SaaS operator commands,
// not to startup or migration.
//
// The org-wide Svix "root" token is the crown jewel here - it can rewrite
// every environment in the organization. It is read via a double-hop
// AssumeRole chain (this pod's IRSA role -> a cross-account role scoped to
// exactly one Secrets Manager secret) and used in-memory only. It is never
// written to a K8s Secret, env var, or disk - that would materialize it,
// base64-plain, in every tenant namespace that runs this Job.
package svixprovisioning

import (
	"context"
	"fmt"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/credentials/stscreds"
	"github.com/aws/aws-sdk-go-v2/service/secretsmanager"
	"github.com/aws/aws-sdk-go-v2/service/sts"
)

// FetchRootToken reads the Svix org root token: the pod's own IRSA role
// (first hop, resolved automatically by the AWS SDK's default credential
// chain) assumes rootReaderRoleARN (second hop, cross-account), and those
// temporary credentials are used to read rootSecretID from Secrets Manager.
func FetchRootToken(ctx context.Context, region, rootReaderRoleARN, rootSecretID string) (string, error) {
	baseCfg, err := config.LoadDefaultConfig(ctx, config.WithRegion(region))
	if err != nil {
		return "", fmt.Errorf("load default AWS config (IRSA): %w", err)
	}

	stsClient := sts.NewFromConfig(baseCfg)
	assumedCfg, err := config.LoadDefaultConfig(
		ctx,
		config.WithRegion(region),
		config.WithCredentialsProvider(aws.NewCredentialsCache(
			stscreds.NewAssumeRoleProvider(stsClient, rootReaderRoleARN),
		)),
	)
	if err != nil {
		return "", fmt.Errorf("build assumed-role config for %q: %w", rootReaderRoleARN, err)
	}

	smClient := secretsmanager.NewFromConfig(assumedCfg)
	out, err := smClient.GetSecretValue(ctx, &secretsmanager.GetSecretValueInput{
		SecretId: aws.String(rootSecretID),
	})
	if err != nil {
		return "", fmt.Errorf("get secret value %q via %q: %w", rootSecretID, rootReaderRoleARN, err)
	}
	if out.SecretString == nil {
		return "", fmt.Errorf("secret %q has no string value", rootSecretID)
	}

	return *out.SecretString, nil
}
