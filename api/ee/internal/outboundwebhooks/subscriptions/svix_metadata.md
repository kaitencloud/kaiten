# Svix endpoint metadata source (unmounted)

`NewSvixMetadataSource` backs the EE `ScopedMetadata` list and endpoint-plus-key reads. Each instance is fixed to one installation-configured HTTPS origin, environment credential, and exact Core organization/app generation. Svix selects the environment by credential; these response schemas do not echo the environment or application. The trusted origin, environment-specific secret, and app-scoped route are therefore part of the proof, not fields supplied by the caller or synthesized from provider JSON. Rotation or remapping requires replacing the source. There is no configuration loader or credential lookup here.

| Read | Svix v1 request | Result used |
| --- | --- | --- |
| Inventory | `GET /api/v1/app/{app_id}/endpoint?limit={limit}` | `data`, `done`, `iterator` |
| Endpoint | `GET /api/v1/app/{app_id}/endpoint/{endpoint_id}` | `id`, optional `uid`, `url`, optional `filterTypes`, `createdAt`, `updatedAt` |
| Signing key | `GET /api/v1/app/{app_id}/endpoint/{canonical_id}/secret` | `key` |

The endpoint lookup accepts an exact ID or a matching legacy UID outside the canonical `ep_` namespace. `ScopedMetadata` rechecks the binding before and after asking for the key, using only the canonical ID. Inventory makes one bounded provider request, rechecks the binding and returns no partial page or result from a changed binding. Only an explicit empty `data` array on a complete page is an empty inventory. A generic provider 404 is unavailable, not verified endpoint absence: the pinned fixtures do not distinguish a missing endpoint from a missing or inaccessible application. A key failure never produces endpoint detail without a key.

Source checked against the legacy SaaS Git objects at `4c3141d`: `internal/modules/outboundwebhooks/subscriptions/{getwebhooks,getwebhook}/handler.go` for the SDK calls and projection, `internal/infrastructure/svix/svixtest/fake.go` for app/endpoint route shapes and `EndpointOut`, `ListResponseEndpointOut`, and `EndpointSecretOut` fixtures, and `internal/modules/onboarding/svix_routing.go` for environment-specific credentials. The legacy module pins Svix SDK v1.99.1; this source has no SDK dependency. The tests use synthetic, in-process transport responses only.

Before mounting any routes, the EE composition still needs authoritative KbK deployment-to-environment/app binding, dedicated credential provisioning and rotation, the rest of webhook management (including message list/detail), and two-environment acceptance. In particular, confirm canonical-ID routing for the key response (which has no ID), provider error/empty-page behavior, and the inventory/body caps against representative installations. Do not advertise a successful list independently: the Console treats it as the full management surface.
