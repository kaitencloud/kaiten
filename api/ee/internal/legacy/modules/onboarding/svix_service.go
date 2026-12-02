package onboarding

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"

	sdk "github.com/kaitencloud/sdk-go"
	svix "github.com/svix/svix-webhooks/go"
	"github.com/svix/svix-webhooks/go/models"

	svixhelper "github.com/kaitencloud/kaiten/api/ee/internal/legacy/infrastructure/svix"
)

// svixService creates the Svix application a new instance sends its own
// outbound webhooks through.
//
// # It does NOT use this process's own Svix client
//
// saas-api holds one SVIX_API_KEY and it is KbK's own -- the environment KbK
// delivers its events into, where its application lives and where
// /api/webhooks looks. This service provisions for a CUSTOMER instead, in the
// environment belonging to the fleet that customer runs on, which its
// deployment zone names (SvixEnvironmentMetadataKey).
//
// Using the shared client put every customer's application in KbK's
// environment: unread there, because every KbK-side reader resolves an
// application from the caller's OWN organization, and unreachable from the
// fleet, which holds a different key entirely.
type svixService struct {
	router svixRouter
}

func newSvixService(router svixRouter) *svixService {
	return &svixService{router: router}
}

// clientForZone builds a Svix client against the environment a zone names.
//
// Built per call rather than cached, for the reason readEnvironmentKey re-reads
// the key per call: a rotated environment key has to take effect without a
// restart, and a client captured at startup would pin the old one for the life
// of the process.
func (s *svixService) clientForZone(zone sdk.DeploymentZone) (*svix.Svix, string, error) {
	environment, err := s.router.svixEnvironmentForZone(zone)
	if err != nil {
		return nil, "", err
	}

	key, err := s.router.readEnvironmentKey(environment)
	if err != nil {
		return nil, "", err
	}

	client, err := svix.New(key, nil)
	if err != nil {
		return nil, "", fmt.Errorf("build svix client for environment %q: %w", environment, err)
	}

	return client, environment, nil
}

// ensureApplication get-or-creates the Svix application for the given
// instance, keyed on uid.
//
// uid is the instance's DERIVED slug, passed in by the handler rather than
// read off the payload: outboundwebhooks resolves an application by
// externalid.DeriveOrganizationID(caller org id).String() (see
// subscriptions/gethistory), so that value — and not whatever placeholder slug
// the fleet created the instance under — is the only uid a subscription can
// ever be found by. It is a pure function of the Clerk organization id, so it
// is the same on every delivery, whether the rename before this step wrote
// anything or found the instance already converged onto it.
//
// GetOrCreate, not Create. Create answers 409 the moment an application with
// this uid exists, which every Svix redelivery of INSTANCE_CREATED guarantees:
// the first delivery would create it and every retry after that would fail
// forever, leaving a webhook that can never report success. The bootstrap's
// own svixprovisioning already uses get_if_exists for exactly this reason.
func (s *svixService) ensureApplication(
	ctx context.Context, inst instance, uid string, zone sdk.DeploymentZone,
) (*models.ApplicationOut, error) {
	if strings.TrimSpace(uid) == "" {
		// An empty Uid is accepted by the SDK and silently means "no uid at
		// all", which produces an application nothing can ever look up again
		// — and, on the next delivery, a second one just like it.
		return nil, errors.New("refusing to create a Svix application with an empty uid")
	}

	client, environment, err := s.clientForZone(zone)
	if err != nil {
		return nil, err
	}

	slog.InfoContext(ctx, "ensuring Svix application",
		"instanceId", inst.ID, "instanceName", inst.Name, "appUid", uid,
		"zoneSlug", derefString(zone.Slug), "svixEnvironment", environment)

	app, err := client.Application.GetOrCreate(ctx, models.ApplicationIn{
		Name: inst.Name,
		Uid:  &uid,
	}, nil)
	if err != nil {
		return nil, fmt.Errorf("get-or-create svix application %q: %w", uid, err)
	}

	slog.InfoContext(ctx, "Svix application ready",
		"appId", app.Id, "appUid", app.Uid, "svixEnvironment", environment)

	return app, nil
}

// deleteApplication removes the Svix application an offboarded instance owned,
// from the environment its deployment zone names.
//
// A 404 is success, for the reason every other step here treats it that way:
// Svix redelivers, and the second delivery of a deletion finds the work done.
func (s *svixService) deleteApplication(
	ctx context.Context, uid string, zone sdk.DeploymentZone,
) error {
	if strings.TrimSpace(uid) == "" {
		return errors.New("refusing to delete a Svix application with an empty uid")
	}

	client, environment, err := s.clientForZone(zone)
	if err != nil {
		return err
	}

	if err := client.Application.Delete(ctx, uid); err != nil {
		if svixhelper.IsNotFound(err) {
			slog.InfoContext(ctx, "Svix application was already deleted",
				"appUid", uid, "svixEnvironment", environment)

			return nil
		}

		return fmt.Errorf("delete svix application %q in environment %q: %w", uid, environment, err)
	}

	slog.InfoContext(ctx, "Svix application deleted", "appUid", uid, "svixEnvironment", environment)

	return nil
}
