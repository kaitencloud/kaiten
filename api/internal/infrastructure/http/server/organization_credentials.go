package server

import "github.com/kaitencloud/kaiten/api/internal/platform/auth"

func (s *Server) organizationCredentials(verify auth.ProviderJWTVerifier) *auth.OrganizationCredentials {
	users, tokens := s.app.AuthorizationResolvers()
	return auth.NewOrganizationCredentials(verify, s.app.OrganizationTokenValidator(), s.organizationProvisioner, users, tokens)
}
