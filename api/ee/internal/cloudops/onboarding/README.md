# Owned vendor onboarding (offline candidate)

`Lifecycle` implements the existing `OwnedLifecycle` port. It is not mounted, has no durable-store or provider adapter, and is not a drop-in replacement for the split callback or checkout sweep. The authenticated ingress supplies identifiers and the exact signed-body digest, not authority to choose a resource or destination.

| Event | Supported scope and order |
| --- | --- |
| `checkout_session.completed` | An independently accepted checkout must bind the exact event and session to the immutable KbK instance, generation, owned zone and recorded email. Perform one scoped assignment for invitation only. The KbK writer must conditionally patch the zone plus checkout, owner, invite-only and legacy billing marker fields without replacing unrelated fields. This step neither grants membership nor sends a Clerk invitation. |
| `instance.deleted` | Require a current pre-delete tombstone and exact stable Clerk and Svix resource IDs. Check that the saved Svix UID is the canonical UUID derived from the saved Clerk organization ID. Delete the exact bound Svix application first; only a committed known result permits deleting the exact bound Clerk organization. No live-instance delete, slug fallback, or unproven “nothing to delete” success. |
| `instance.deployed` | Unsupported, including stale deliveries. No provisioning or implicit cleanup; no receipt. |

Checkout and deletion are vendor recovery work and have no paid-entitlement check. Missing or foreign bindings, non-current generations, and remapped destinations are refused, even on retry. A zone hint is only an assertion against the owned mapping.

## Claim and replay contract

- The store compares the **original** authoritative mapping for the exact delivery with current authority. A signed delivery plus today's placement cannot prove the delivery's original generation, even for its first appearance. For delete, a KbK not-found is not a substitute for a retained tombstone. Both origin and current grants must exclude KbK's own vendor identity environment.
- For each step, a short store-local transaction compares the exact event and live authority and commits its exact intent and exclusive one-shot claim. Work identity is instance/scope/step; an additional accepted delivery ID cannot dispatch the same work anew. A return marked `DispatchOnce` may only come from the insert that committed it. A lost reserve reply leaves an in-doubt claim, not a retryable write. Before activation, reconcile legacy in-flight work; absence of a claim does not prove that the split system made no write.
- No store transaction spans a provider call. Competing writes, tombstone creation and remaps must share that fence or destination-side enforcement. An in-doubt claim cannot be replaced on timeout, process exit, or elapsed time. A late dispatcher must not be able to mutate after the claim or its authority is retired. If these guarantees cannot be proved, do not wire the adapter.
- In-doubt redelivery may inspect but never redispatch. An applied readback must prove the exact claim, scope, intended result and absence of a still-pending write; current state or a generic conflict/not-found alone is insufficient. Proven refusal stops without acknowledgment or automatic redrive. Missing evidence, store commit failure, cancellation, and unsupported work return no receipt. If cancellation arrives after an exact reply, give its original intent a bounded outcome commit without authorizing later effects or acknowledging the callback. An exact previously committed receipt may be replayed while its binding still matches; a new authorized delivery for already completed work gets its own receipt without provider writes.
- Keep intent fields, including the checkout email, protected and bounded. Do not store raw provider secrets or callback envelopes in this contract or log the email. No operator resolution, retention duration, refund, subscription, or sweep policy is introduced here.

## Trace and activation gaps

Source traced from private SaaS Git objects at `4c3141d`: `internal/modules/onboarding/handler.go:206–383` (offboard ordering, deploy and checkout dispatch), `checkout.go:130–183,286–297` (checkout placement and invite-only stamp), `routing.go:132–173,181–213` and `instance_service.go:80–124,156–233` (legacy payload/slug fallbacks, not ported), `clerk_service.go:215–235,424–438,674–744` (invite-only, ownership stamp, deletion cascade), and `svix_service.go:115–145` (application deletion). See also the separate signature boundary in `handler.go:130–136` and `svix_service.go:46–63` for zone-specific provider credentials. No deployed behavior is inferred from these reads.

The candidate ingress carries no generation. An adapter that can independently bind each original event and preserve tombstones and claims across handoff is prerequisite work; no existence or backfill is asserted. Still required: durable store and provider implementations; writer-side KbK placement CAS, destination authority, quiescence and authoritative provider readback proof; mapped Clerk deletion downstream; deployed-event provisioning and actual owner invitation; sweep and split/unified handoff. Validate provider subscription, retry and response compatibility separately: the unchanged candidate ingress returns non-2xx for unsupported, unbound, stale or unresolved work. A non-2xx alone is not proof of durable transport retention.

Synthetic package test from `api/ee`:

```sh
env GOTOOLCHAIN=local GOWORK=off GOPROXY=off GOSUMDB=off GOVCS='*:off' \
  go test -mod=readonly -race -shuffle=on -count=1 ./internal/cloudops/onboarding
```
