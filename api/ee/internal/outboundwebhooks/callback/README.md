# Cloud initial-delivery callback (offline only)

This is a fixture-only `net/http` adapter to [`delivery.Worker`](../delivery/README.md)
for the initial-send slice of the Core/SaaS plan §8. No Cloud or Core server
imports it, mounts it or advertises it. `New(nil, ...)` and the zero value
advertise `[]` in the fixture and refuse deliveries. Only explicit `FixtureConfig`
with all dependencies supplies a candidate descriptor for `/dapr/ee/webhook-delivery/events`.
Its fixture Component must not alias the pinned shared Component. Its
explicitly configured topic may retain the legacy CDC topic; it must not
use the Core dead-letter topic. The adapter chooses no broker topology. There are no default Component, topic,
audience, publisher, installation, app ID or queue settings. The descriptor
has one unconditional route, no event filter and no `deadLetterTopic`.

## Source evidence and trust boundary

- Pinned private SaaS `4c3141d9fb43702b5a1afaaf91e0b640ec9305d5`,
  `internal/modules/outboundwebhooks/delivery/{register.go,handler.go,handler_test.go}`,
  and `internal/infrastructure/database/queries/inbox_events.sql` establish
  the old callback and exact text key. That commit's `go.mod` pins Kaiten
  `efa56400f03f`, whose `api/pkg/debezium/debezium.go` reads both row shapes:
  CloudEvent `data.payload.after` with a `data` column, or routed
  `data.payload` with a `payload` column. Both carry a JSON document string
  in that column. Core `da52d1bf` also shows the EventRouter field placement
  in `charts/kaiten-infra/templates/debezium-server.yaml` and the separate
  Core callbacks in `api/internal/infrastructure/http/api/cdc.go`.
- The fixture requires one structured CloudEvent with exact `pubsubname`
  and `topic` claims matching its configured binding. Neither these claims
  nor CloudEvent `source`, `id`, trace metadata or any CDC/HTTP field proves
  who published it. The pinned sources prove a row format, **not** a surviving
  authenticated publisher/installation proof on the Dapr HTTP hop. No header,
  token audience, signing format, broker attestation or queue mapping is assumed
  to be deployed. Missing proof is refusal, not a compatibility fallback.
- First authenticate the single app callback credential for the expected EE
  audience. Separately verify authenticated publisher evidence for the exact
  callback bytes, the eligible initial outbox record and the complete scope
  (publisher, installation, Component, topic, audience). No raw HTTP headers
  are forwarded to this fixture port. A hash computed from the submitted body
  is not authentication. The tests use an out-of-band
  catalogue of exact fixture bodies. Finally resolve the row organization
  **within** that verified scope through the stored installation/instance
  mapping and compare the returned stored key. Only the trusted mapping
  supplies the worker's vendor organization, instance, deployment, entitlement
  and provider app. Neither the payload nor the sidecar credential can select
  those values or attest writer generation.
- The worker uses `(verbatim organization_id, debezium:outbox_events:webhook-delivery,
  verbatim row id)`. Only canonical nonzero organization UUID text is eligible
  for the current worker; spelling is compared, never normalized. The outer
  CloudEvent ID and Component/topic cannot change the inbox key. The journal
  receives the same bounded projection for both shapes: row ID, organization,
  name, type and the original inner JSON document string. No HTTP or CDC
  headers, traces, credentials from transport metadata or error text are added
  to the journal. This is not redaction of business data or proof of legacy
  provider payload parity (the old sender could include outbox headers).

## Decisions and limits

The adapter admits at most four in-flight requests per instance, without an
application wait queue. Delivery reads at most 256 KiB plus one overflow byte,
with a two-second read budget (or the earlier request deadline). It refuses to
read if the writer does not support a read deadline. It accepts neither
compressed or batched messages nor ambiguous structural JSON. Authentication,
verification, lookup and the synchronous worker get a five-second context
bounded by the incoming deadline; dependencies must honor it. The worker
may use its own additional bounded finish attempt for an already-determined
outcome. A slot stays occupied until the synchronous call returns. These are
fixture bounds, not proof of limits at a real listener or within the SaaS pool.

Only a timely nil result from `delivery.Worker.Deliver` answers `200` with
`{"status":"SUCCESS"}`: committed terminal/hold or the exact existing durable
legacy processed marker (dedup, not evidence that a provider send happened).
Every refusal at the delivery boundary answers `503` with `{"status":"RETRY"}`.
That includes missing or failed auth/binding, invalid/empty/heartbeat events,
saturation, unconfirmed commit, and cancellation. There is no empty delivery
`2xx`, `404`, `DROP` or broker republish. A commit that became durable after a
canceled request can be recognized on a later authorized redelivery.

> [!WARNING]
> `RETRY` is the application's decision, **not proof of queue retention**.
> Before activating strict delivery or certifying rollback, independently
> prove the hardened split release with its own exact app/sidecar/Component/
> broker configuration. Separately prove the unified Cloud artifact and its
> configuration; split success cannot certify unified, and unified success
> cannot certify split. In each proof keep the original queue/backlog, verify
> queue identity/type/arguments/policies without destructive redeclaration,
> manual ack (`autoAck=false`) and failure requeue, and no loss through
> expiration, no-route filtering, retries, invalid-message handling,
> pause/restart or shutdown. Exercise deliveries that might never reach the
> app, failed and ambiguous commits, saturation and shared-resource failures.
> Do not substitute Dapr dead-letter publish for retention in the original
> queue. Prove subscriber-only pause, budgets/alarms and Core continuity under
> a requeue storm. If split fails, do not activate or certify it; if only
> unified fails, keep the independently certified split.

Still required before any mount: a reviewed publisher verifier and installed
source/route evidence, installation registry and key/credential handling,
listener/header/read/write and shutdown limits (including any Fiber bridge),
worker fence/store/effect proofs, and operational retention/isolation gates.
The synthetic tests use request/response recorders and in-memory worker ports;
no listener, sidecar, broker, SQL store or provider is exercised.
