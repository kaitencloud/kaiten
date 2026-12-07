package server

import (
	"context"
	"fmt"
	"log/slog"
	"strings"

	"github.com/google/uuid"

	"github.com/kaitencloud/kaiten/api/internal/infrastructure/dogfooding"
	"github.com/kaitencloud/kaiten/api/internal/modules/featureflags/platformflags"
	"github.com/kaitencloud/kaiten/api/internal/shared/aiusage"
)

// setupPlatformFlags selects ONE operator-trusted source independently of
// Metered.Enabled and driver-provided usage reporters. A configured remote
// authority never falls back to local/customer flags on denial or source loss.
// The selected source is read through aiusage.CachedFlags, which reuses each
// organization's answer for ai_usage.flag_cache_ttl; a reader handed in by the
// driver is used as given.
func (s *Server) setupPlatformFlags(ctx context.Context) error {
	if s.deps.PlatformFlags != nil {
		s.platformFlagSource = s.deps.PlatformFlags
		return nil
	}
	if err := s.selectPlatformFlags(ctx); err != nil {
		return err
	}
	s.platformFlagSource = s.deps.PlatformFlags
	if s.deps.PlatformFlags != nil {
		s.deps.PlatformFlags = aiusage.NewCachedFlags(s.deps.PlatformFlags, s.cfg.AIUsage.FlagCacheTTL)
	}
	return nil
}

func (s *Server) selectPlatformFlags(ctx context.Context) error {
	source, err := s.cfg.ResolvePlatformFlagSourceOrgID()
	if err != nil {
		return fmt.Errorf("resolve platform flag organization: %w", err)
	}
	if source == uuid.Nil {
		// Said once, at startup, because the alternative is a deployment whose
		// AI surface answers 403 AIUsage.Disabled with nothing anywhere to say
		// that no catalogue was ever asked.
		slog.InfoContext(ctx, "no platform flag source configured: every platform flag reads as off",
			"set_one_of", "platform_flags.organization_id, platform_flags.organization_external_id, metered.organization_id, metered.organization_external_id")
		return nil // no trusted source: closed, including platform self-evaluation
	}
	remote := strings.TrimSpace(s.cfg.Metered.APIURL) != "" || strings.TrimSpace(s.cfg.Metered.TokenFile) != ""
	if !remote {
		if s.deps.DB != nil {
			s.deps.PlatformFlags = platformflags.New(s.deps.DB, source)
		}
		return nil
	}
	if strings.TrimSpace(s.cfg.Metered.APIURL) == "" || strings.TrimSpace(s.cfg.Metered.TokenFile) == "" {
		return fmt.Errorf("remote platform flags require both metered.api_url and metered.token_file")
	}
	// Reuse only the concrete reporter constructed from these operator settings,
	// never a driver's arbitrary metering implementation. Do not copy commercial
	// Entitled/ConfigValue self-exemptions into platform feature flag evaluation.
	if reporter := s.usageReporter; reporter != nil {
		s.deps.PlatformFlags = reporter
		return nil
	}
	reporter, err := dogfooding.NewReporterFor(ctx, s.cfg.Metered)
	if err != nil {
		return err
	}
	s.flagReporter = reporter // this flag-only client's shutdown belongs to us
	s.deps.PlatformFlags = reporter
	return nil
}
