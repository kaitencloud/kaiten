# Webhook endpoint mutations — offline, not mounted

This slice defines `POST /api/webhooks` (201), `PUT /api/webhooks/{webhookId}`
(200) and `DELETE /api/webhooks/{webhookId}` (204) on the authenticated tenant
router. It is not a provider adapter or a storage implementation. Do not mount
it, or advertise the complete management surface via discovery, until the gates
below are closed on both the prepared split and unified releases.

## Source and policy

Legacy references are Git objects at SaaS `4c3141d9fb43702b5a1afaaf91e0b640ec9305d5`,
relative to `internal/modules/outboundwebhooks/subscriptions/` unless stated:

| Concern | Source and retained behavior |
| --- | --- |
| Wire and identity | `{create,update,delete}webhook/endpoint.go`, `authorization_test.go:24–103`; keep `write:webhooks` for current scoped humans and organization credentials, not claims from a JWT. Only `url`, `eventTypes` and the path endpoint ID are inputs. Reuse the organization-derived Svix app UID. Current scope is checked **before** the entitlement read; the legacy module ran its entitlement middleware before its route scope check. |
| Grant | `subscriptions_module.go:66–86`, `entitlement.go:27–70`, `internal/infrastructure/entitlementcheck/entitlementcheck.go:145–200`; known denial is `Webhooks.NotEntitled`, failed verification is `Webhooks.EntitlementVerificationUnavailable`. A nonzero webhook grant (including `-1`) permits configuration; there is no endpoint debit. Do not port the metering-shaped legacy read. Under plan §§6–7 use coherent installation-bound KbK reads; the first protects endpoint existence, and a new, separately bounded read admits the single write. |
| Create/edit | `createwebhook/handler.go:29–74`, `updatewebhook/handler.go:40–138`, `schema/schema.go:18–52,71–101`; require `url`, require a nonempty filter on create, accept the legacy event-name syntax verbatim (no catalogue caching or filter rewriting). Empty/missing/null `eventTypes` on edit is valid only after reading a known filterless endpoint; omit the field from the provider PATCH. PATCH preserves unrelated settings and sends `disabled:false` only to re-enable a disabled endpoint. Create/edit responses do not carry the signing secret. |
| Tenant delete vs cleanup | `deletewebhook/handler.go:24–41` and the common middleware above: tenant endpoint DELETE is entitled and returns opaque 404 on definite scoped absence, not 204. Vendor offboarding is a distinct operation: `internal/modules/onboarding/handler.go:228–259` and `svix_service.go:115–145` delete the mapped application before identity cleanup, treat definite absence as converged, and under plan §§4, 6, 8 do not require customer paid rights. This slice grants no cleanup authority and does not change that path. |
| Provider failure | `internal/infrastructure/svix/errors.go:80–101`; preserve typed codes/status for definite refusals, not classification by text or raw error interpolation. Transport failures, malformed mutation receipts and failed/unknown completion writes are not 404 or success. `Webhooks.MutationUnconfirmed` signals no blind retry, not a claimed retry contract. |

This candidate bounds the request body (128 KiB), URL (4 KiB) and filters
(256 entries, 255 bytes apiece), rejects compressed mutation bodies, and
keeps validation codes without echoing invalid input. Confirm these stricter
bounds and the refusal text with old Console/SDK clients before selection.
An accepted PATCH must verify that the endpoint is enabled. A provider
status alone is not a refusal: the driver must confirm no effect took place.

## Activation gates

1. **Exact provider and authority bindings.** Supply an installation-owned
   Svix adapter with narrowly scoped credentials, the exact legacy app UID,
   canonical endpoint/UID association, bounded replies and no redirect, retry,
   upsert or hidden write. Prove complete endpoint reads, PATCH omission of
   filter/disabled fields, retention of signing secret and unrelated state,
   and acceptance/refusal evidence for each method (including URL handling
   and 429). Prove an effective update/delete precondition or exclusion of
   other writers, including legacy routes, jobs and dashboard operators. Two
   reads and a local fence alone do not exclude an outside writer. Bind the
   fresh authority read to the vendor organization, fleet, instance, effective
   webhook grant and effect; prove narrow credential rotation and revocation,
   plus current Core human/token authorization at the actual entrance. The
   coordinator's time bounds are offline guardrails, not approved production
   latency/skew budgets.
2. **Durable intent and retry/readback.** Implement and fault-test committed
   `MutationJournal` operations in the retained SaaS store. Fence across
   replicas and binding changes, hold unknown/in-flight work without automatic
   takeover, and reconcile only from attributable evidence in the same app.
   Bind the attempt ID to proved external evidence; an allocated ID is not by
   itself provider idempotency. Prove restart, lost provider response, lost
   finalize response, lost HTTP success response and split rollback. The app
   fence blocks unresolved work but cannot deduplicate a client repeating a
   *completed* create whose HTTP response was lost. Before mounting, prove
   client retry/no-retry and stale Console/SDK behavior, or stage an approved
   request identity/reconciliation contract. Do not store unrestricted
   destination URLs (their paths/queries can be bearer credentials) or impose
   a new mandatory request key implicitly.
3. **Chat transformations.** The legacy classifier is a raw substring match
   (Slack first, then Google Chat; `chatformat/chatformat.go:27–74`). Create
   or enter/stay/switch chat: endpoint create/PATCH **then** apply the chosen
   transformation. Leave chat: disable **before** PATCH. On failed leave-PATCH,
   legacy does a readback even after caller cancellation and restores only
   while the endpoint still points to a chat URL (`updatewebhook/handler.go:79–129,140–172`).
   This slice refuses all chat create/edit transitions before claiming or
   writing, including a same-chat repair. To restore them, prove ordered,
   durable intent/receipt per step, canonical current ownership, fresh actor
   and KbK admission per new paid write, and the exact separate authority and
   evidence for restoration after timeout, rights loss or cancellation. Do
   not turn the old best-effort restore into a blind retry or infer compensation
   authority from the original permit. A partial create/edit is not success.
