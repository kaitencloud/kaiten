# Cloud Plan & usage — offline read candidate

`GET /api/cloud/account/plan-usage` is a **candidate**, mounted only in the
package's synthetic Fiber test. It takes no tenant, instance, customer, query,
or body input. It is not in either server's selection, published contracts, the
Console's edition route map, or the shared API client. The matching
[`app/ee` transport](../../../../../app/ee/features/plan-usage/plan-usage.api.ts)
is tested against an injected Core tenant GET; it is not an SDK shim, and no
Console screen calls it.

## Retained first-party flows and source provenance

| Flow | Pinned source evidence (not a deployed trace) |
| --- | --- |
| Existing entry, mint and renewal | Core `da52d1bf`, `app/src/routes/settings/plan.tsx` and `app/src/features/settings/plan/{plan.api,plan-session}.ts`: `/settings/plan`, `POST /api/plan/session`, then the SDK's renewable customer-session client. SaaS `4c3141d`, `internal/infrastructure/http/server/server.go` and `internal/modules/plansession/`: route registration, `plan-billing`, legacy `write:*` check, derived instance slug, instance customer, 30-minute session. That fleet credential is **not** admissible for this candidate. |
| Initial plan, limits and usage | Core `plan/components/plan-portal.tsx` renders `CurrentPlan`, `IncludedFeatures` and `LicenseUsage` against `useLicensingSnapshot`. SDK `d603cc35` (source versions match the client/React/React UI entries in Core's `pnpm-lock.yaml`) in `packages/react/src/providers/kaiten-provider.tsx` reads `getPortal()`. Core `app/openapi.yaml` and `api/internal/modules/publicsdk/getsessionportal/handler.go` describe `GET /public/session/portal`; its instance license, subscription status and numeric effective entitlements inform this projection. The Core MSW `app/src/e2e/msw/plan-handlers.ts` also exercises this route. |
| Other reads | The portal includes payment labels, add-ons, vouchers and upcoming invoice. `InvoiceList` reads `GET /public/session/invoices` (pages and settlement readback); `useUpgradeOptions` uses `GET /public/catalog` with the publishable key. See the Console Plan components, MSW handlers and SDK `packages/react/src/hooks/billing/use-invoices.ts`. None is mediated here. |
| Account actions and returns | The SDK's `use-portal-actions.ts` and `use-checkout*.ts` and Core's `/public/session/*` contract cover add-on quantities, voucher validation/redemption, cancel/reactivate, payment-method create/complete and hosted portal sessions, and checkout preview/confirm at `POST /public/session/checkout`. Keep the SDK's setup and settlement recovery and the Console's `/settings/plan?plan=…` return in `plan-change-section.tsx` untouched. Source/contract coverage does not prove conditional UI branches, release artifact equivalence, or live provider behavior. |

SaaS evidence was read only through the `4c3141d9` Git object, not its working
tree. Tenbo was unavailable; dependencies were traced directly. No installed
credential, subscription or environment is inferred from these files.

## Authority, binding and response

- The existing trusted path is Envoy verification/token exchange -> Core
  `platform/auth` -> JIT -> live human grants. `NewReadPlanUsage` requires the
  resulting trusted principal and calls Core's `users/resolveauthorization`
  resolver anew; it does not trust the principal's granted scopes. Organization
  token identities (including PATs) and system identities are refused before
  the resolver. Core's `ResolveUserAuthorization` checks live human membership,
  and the exact wildcard returned by `schema.UserAuthorization.EffectiveScopes`
  denotes its built-in administrator. Module permissions don't suffice. Do
  not mount on a direct server socket or use mock/injected principal drivers in
  serving composition. Review duplicate resolution with the tenant middleware
  before wiring; freshness must not be lost in deduplication.
- The existing `plan-billing` rollout is eligibility, not a paid feature gate.
  The `BillingReader` must positively verify the owned tenant-to-instance and
  instance-to-customer relation within a configured KbK vendor organization.
  At `4c3141d`, SaaS `internal/modules/onboarding/clerk_service.go` stamps the
  immutable instance ID in private metadata and `handler.go` renames to the
  derived org UUID. That convention plus a matching slug is not proof of a
  live binding or a suitably constrained grant. The unmounted
  `ScopedBillingReader` validates the proof against the installation pins and
  the exact tenant/instance/customer identities and generation. It rereads
  the authoritative binding after the snapshot; a changed or disappeared
  binding is unavailable, not an absent account. A confirmed initial
  registry absence is the only no-account result. The typed registry adapter
  below has no selected publisher or production credential.
- Only `licenseSlug`, nullable `subscriptionStatus`, and up to 64 numeric
  rows (`slug`, `limit`, `used`) leave the API. Slugs are bounded catalog keys,
  not labels, URLs or arbitrary metadata. `limit: null` represents the source's
  explicit unlimited value; `used: null` is unobserved, not zero. No
  subscription is not a missing account. This is display data, never an
  entitlement grant or a payment capability. There are no billing identifiers,
  contacts, payment/return material, raw policy/config, or provider errors in
  the response. The Console adapter keeps no result between calls and drops
  results after abort; any future state owner must abort and clear on actor
  or tenant change and key any query state accordingly.
- At the handler: `401` lacks a resolved identity, `403` is a denied credential,
  role or rollout; only authoritative absence yields `404 PlanUsage.NoBinding`.
  Unknown, inconsistent or unavailable inputs from dependencies yield a
  redacted `503`, not a free plan, zero usage or an absent account. The
  handler sets `Cache-Control: no-store` on all its outcomes; gateway and
  earlier middleware behavior remain an integration proof.

## Proposed KbK v1 transport contract — fake transport evidence only

No operation in the pinned source was found that meets this boundary. SaaS
`4c3141d9` registers the legacy session issuer; its `plansession/kbk.go` reads
an instance by slug and mints a customer session. The separate
`entitlementcheck` client reads individual usage metrics and also has a
reporting path under a write-capable credential. Core's customer-session
portal is not a deployment- and generation-bound service operation. Neither Stripe
customer IDs nor the Clerk instance stamp establish the current binding,
its generation, or authoritative absence. None of these legacy contracts
is supported as a fallback.

`KbKPlanUsageSource` implements only the client side of this proposed
contract. **The endpoint, credential issuance and server-side checks below
are not implemented or deployed by this candidate.** The tests substitute
an in-process `http.RoundTripper`; they do not dial KbK or start a listener.

- **Request:** `POST /internal/kbk/v1/plan-usage/read` with no query, using
  `Content-Type: application/json`, `Accept: application/json`,
  `Accept-Encoding: identity` and `Cache-Control: no-store`. POST keeps IDs
  out of the URL; the operation is read-only. Its entire body is one object
  with `tenantId`, `vendorOrg`, `deploymentId`, `generation`, `instanceId`
  and `customerId`. Each is a nonzero, canonical lowercase hyphenated UUID.
  All six must match the current authorized relation. Vendor and deployment
  are installation pins, not authority conferred by the request body.
- **Credential:** `X-Kaiten-Kbk-Plan-Usage-Key` carries a dedicated opaque
  `kbk_pur_v1_` key followed by exactly 32 bytes encoded as unpadded canonical
  base64url. The format is only an input check. The future issuer and
  endpoint must authenticate a current KbK-issued identity, bind it to
  this operation and the server-owned vendor/deployment and resource
  assignments, and enforce expiry/revocation. It must not authenticate on
  general API, usage reporting, commercial authority, write or session-mint
  paths. The client does not forward bearer/cookie/trace context, parse a
  generic token, look up alternate credentials, or use environment proxies.
- **Response:** only `200 OK` with `Content-Type: application/json`,
  `Cache-Control: no-store` and no content coding is admissible. The exact
  JSON object has `binding` (all six verified IDs, same shape as the request),
  `instanceSlug` (the canonical tenant UUID), `licenseSlug` (catalog key),
  `subscriptionStatus` (`INCOMPLETE`, `TRIAL`, `ACTIVE`, `PAST_DUE`,
  `CANCELED`, or explicit `null`), and `numericUsage` (a possibly empty array
  of at most 64 `{slug, limit, used}` rows, unique catalog slugs, numeric
  entitlements only). `limit` is the literal `-1` for unlimited or a
  nonnegative quantity; `used` is a nonnegative quantity or explicit
  `null` for unobserved. Nonnegative quantities are unsigned JSON decimals
  (no exponent), at most 40 bytes, with an exact upper bound of
  `9007199254740991` before conversion to the display number type. All fields
  are required; unknown, duplicate, wrong-case and trailing JSON are rejected. Replies
  have an 8 KiB header cap, 32 KiB body cap and at most five seconds end to
  end, within the caller's deadline. Redirects are never followed. Any
  failure, including remote `404`, returns redacted unverified, not no account.
- **Proof and isolation:** the future KbK server must verify the caller's
  grant and exact current tenant/instance/customer relation for that vendor
  and deployment, then read only that pair's display snapshot coherently.
  Return proof from that snapshot, **never** request-ID echo or a slug
  lookup. Reassignment (including away and back) requires a new generation.
  Missing/stale/foreign/deleted relations must not yield a snapshot. There
  is no fleet list, payment, entitlement grant, usage write, customer
  session, cross-environment lookup or commercial activation in this contract.

For future reviewed composition, call
`NewKbKPlanUsageSource(KbKPlanUsageConfig{Origin, VendorOrg, DeploymentID}, readKey)`
with the trusted installation's HTTPS origin (ASCII host, optional port and
trailing slash; no userinfo, path prefix, query or fragment). Use the same
vendor/deployment pins in `ScopedBillingReader` and the separate registry
adapter. Read the key explicitly from only that workload's dedicated
secret; do not add a shared environment secret, fleet token fallback, or
all-environment configuration. Keep request bodies and the credential header
out of transport/proxy logs. The client uses normal TLS peer verification;
constrain egress to the approved KbK origin. Do not configure or select this
candidate until the matching server operation and registry are approved and
tested.

## Authoritative registry adapter — source not selected

`NewSourceBillingRegistry(vendorOrg, deploymentID, source)` accepts only an
explicit `AuthoritativeBillingBindingSource`. It calls the source once per
lookup for the tenant and installation pins, using the remaining deadline
(up to five seconds) and no caller context values. The source must honor
cancellation and return a coherent, current result for the verified scope.
The adapter cannot establish provenance from the record alone: installation
composition must select and authorize the actual binding owner.

A current result requires exact scope plus nonzero instance, customer and
generation IDs. Only an explicit absent result for that exact scope, with
none of those IDs, maps to `ErrNoBinding`. A source error (even `ErrNoBinding`),
late result, partial record or mismatched scope fails closed. The coordinator
looks up the binding again after the KbK read and rejects a changed generation
even when the instance and customer are unchanged. No cache, lookup against
legacy providers, SQL adapter or deployed authoritative publisher is included.

## Verification and selection gates

From the Kaiten root, with dependencies already cached:

```sh
(cd api/ee && env GOPROXY=off GOWORK=off GOSUMDB=off GOTOOLCHAIN=local \
  go test -mod=readonly -race -count=1 ./internal/cloudops/account)
(cd api/ee && env GOPROXY=off GOWORK=off GOSUMDB=off GOTOOLCHAIN=local \
  go vet -mod=readonly ./internal/cloudops/account)
node --test app/ee/features/plan-usage/plan-usage.test.mts app/scripts/console-edition.test.mjs
tsc --noEmit --strict --target es2021 --module esnext app/ee/features/plan-usage/plan-usage.api.ts
```

The Go tests use the real Core authorization use case over synthetic grants
and an injected principal. The composed billing read uses a fixture-only
authoritative lookup and a fake KbK round tripper. It does not test an
installed gateway, binding publisher, service credential issuer, DB or KbK.
The Node tests test the transport projection, errors, abort and static edition
inputs, not the generated client or a built Console bundle. Read-only server
package graphs for CE and Cloud keep the public SDK handlers and exclude the
new account package. Neither the existing Plan screen, legacy mint/renewal,
SDK, generated contracts nor any payment return was changed.

Keep both candidates unselected until a concrete, narrowly authorized binding
read proves own-resource isolation; generated contract and client tooling are
verified per edition; and parity captures cover the complete retained portal,
payment returns/recovery, session renewal, stale tabs, actor/tenant switches and
coexistence/rollback. This patch neither retires issuance nor changes the
customer-session product or deployment behavior.
