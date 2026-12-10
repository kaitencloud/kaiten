# Cloud MCP OAuth gateway

This EE-only executable runs separately from Kaiten API and the MCP worker. It serves protected-resource metadata, verifies the exact-audience Clerk access JWT, and exchanges it for a different API access JWT for the same user and single organization. The unchanged worker receives the replacement bearer; Kaiten resolves current RBAC and audit identity. No process PAT, session token fallback or opaque-token acceptance is used.

| Environment | Purpose |
| --- | --- |
| `MCP_GATEWAY_RESOURCE` | Public HTTPS origin plus exact `/mcp`. The API audience is the same origin plus `/api`. |
| `MCP_GATEWAY_WORKER` | Private worker Service URL `http://service:8000/mcp`. |
| `MCP_CLERK_ISSUER` | Canonical Clerk HTTPS issuer origin. |
| `MCP_CLERK_CLIENT_IDS` | Comma-separated allowlist of pre-registered public OAuth clients. |
| `MCP_CLERK_ORGANIZATION` | The only permitted `org_…` Clerk organization. |
| `MCP_CLERK_EXCHANGE_CLIENT_ID`, `MCP_CLERK_EXCHANGE_CLIENT_SECRET` | Confidential Clerk exchange credentials, supplied from a server-side Secret. |

The tagged Cloud release publishes `ghcr.io/kaitencloud/cloud/mcp-oauth-gateway`. The Community build and MCP distribution do not include it. Expose only exact `/mcp` and `GET /.well-known/oauth-protected-resource/mcp` through TLS. Keep `/health` private. Do not enable the gateway until Envoy independently rejects raw MCP-only and unexchanged OAuth tokens on the API paths and Clerk has issued a verified same-user, same-org exchange from disposable audiences. Keep public dynamic client registration off for the pilot. Live sign-in and a read-only tool call are rollout gates; the tests use signed Clerk fixtures, not live credentials.

Run `go test -mod=readonly ./cmd/mcp-oauth-gateway` from `api/ee`.
