# Isolated NPD preview of the unified SaaS API

For upgrading the installed deployments, see [the retained NPD handoff](retained.md) instead.

> [!WARNING]
> This is a **parallel, provider-off smoke**, not an upgrade of the existing
> NPD release. Do not connect it to existing Core/SaaS databases, queue or
> consumer identities, gateway routes, KbK credentials, Svix, Clerk or Stripe.
> Do not render this into the existing Flux objects. Do not use production
> data, copy retained NPD state, or activate the candidate journal SQL.

This tests one Cloud `kaiten-api` serving process, a separate matched
`kaiten-admin-tools`, both ordinary migration histories, and the Cloud Console
image (including CEL assets). Both API listeners belong to the one process;
only the application listener is used for smoke. The default profile has no
external ingress, Dapr subscriber, CDC, KbK, billing provider, or login issuer.
For authenticated testing with a separate site per role, use the
[KbK and fleet values below](#authenticated-kbk-and-fleet-profiles). Browser
sign-in and isolation were verified locally, not on NPD. Do not bypass auth,
reuse the existing issuer keys, or expose the Platform port.

## Operator prerequisites

- Approve a **new** namespace named `kaiten-merge-smoke` on the intended NPD
  context. It must be empty of existing workloads/releases. Verify egress
  restrictions before serving: no ingress from other workloads unless you
  approve a test gateway, and egress only to the two isolated databases and
  required site infrastructure. No provider or existing platform endpoints.
  Use the site's approved network policy and admission controls. This chart
  does not own them.
- Provision two fresh compatible PostgreSQL databases with distinct owner and
  scoped serving credentials for each. Follow the normal PostgreSQL/role
  prerequisites; Core runtime needs application DML, SaaS runtime needs only
  the reads used by the demo-status projection. The owner verifies DB identity,
  schema and grants by value before running a Job. Secret names alone do not
  prove separation. Have the Core owner verify the usage-ledger partition runway
  and retain maintenance while the preview serves.
- Create the following **existing** Secret references in the preview namespace
  via your normal private workflow. Each DB Secret has a single `dsn` key. Do
  not write their values to Helm values, Git, logs or shell history.

| Secret | Selected by |
| --- | --- |
| `kaiten-merge-core-owner` | Core schema Job and partition maintenance only |
| `kaiten-merge-saas-owner` | SaaS schema Job only |
| `kaiten-merge-core-reader` | API Core runtime (DML, not DBA) |
| `kaiten-merge-saas-reader` | API SaaS read-only runtime |
| `kaiten-merge-pull` | Private image pull only |

Create the dedicated ServiceAccount `kaiten-merge-saas-migrate` without any
RBAC grants; the Job disables token mounting. Use images for the NPD node
platform from one approved PR revision. Do not substitute local image IDs for
registry digests or use Community release jobs for a Cloud artifact.
The operator needs the separate Cloud packages, immutable registry digests
and the revision-to-digest record for **all three** images.

The existing Dockerfiles are the build inputs: `api/Containerfile` (default
final stage), `api/Containerfile.admin-tools` (`--target runtime`, not `shell`)
and `app/Dockerfile` (default final stage). Each takes
`--build-arg KAITEN_BUILD_EDITION=cloud`. The local NPD EE package
(`api/ee/rehearsal/release/README.md` in the checkout) pins the build contexts,
versioned chart and this renderer to the same revision. From the package
directory, set `preview=./npd` before running the examples below. No registry
submission or deployment is done by the renderer.

## Render and inspect before applying

From the checkout, with `API_IMAGE`, `CONSOLE_IMAGE`, and `ADMIN_IMAGE` set to
the three private `registry/repository@sha256:…` references, and `CHART` set to
the local packaged platform chart:

```sh
preview=${preview:-api/ee/rehearsal/npd}
for stage in prepare-core prepare-saas prepare-partitions serve; do
  sh "$preview/render.sh" "$CHART" "$stage" "$API_IMAGE" "$CONSOLE_IMAGE" "$ADMIN_IMAGE" \
    > "$stage.yaml" || exit 1
done
sh "$preview/test.sh" "$CHART"
```

Check the manifest subjects and the exact namespace, image digests and cluster
policy. Offline tests use synthetic image digests; do not apply the fixtures.
Use separate, reviewed manifests and keep this out of the existing GitOps
release graph. In the steps below, use `kubectl --context "$NPD_CONTEXT"
--namespace kaiten-merge-smoke` explicitly on each command, never your ambient
context. Validate the targets and dry-run/admission before the first apply.

1. Submit only `prepare-core.yaml`. Wait for Job `kaiten-merge-smoke-migrate`
   (`migrate core up`) to complete. Rendered hook annotations have no ordering
   effect when applying standalone manifests. Do not run other migration Jobs
   against these stores.
2. Submit only `prepare-saas.yaml`. Wait for Job `kaiten-merge-smoke-migrate-saas`
   (`migrate saas up`) to complete. Verify each history with the matched admin
   image and its own owner credential (`migrate core version`, `migrate saas
   version`); the SaaS ledger is `0–3` only. A failed or unexpected history
   stops the rehearsal. Do not attempt `down`, auto-upgrade legacy v1/v2 or
   attach to another DB.
3. Submit `prepare-partitions.yaml`. Run one bounded Job from CronJob
   `kaiten-merge-smoke-usage-partitions` using a unique test Job name. Wait for
   completion before starting Serve. Verify the namespace has no other ledger
   DDL owner. Keep that CronJob only for the lifespan of this isolated preview.
4. Submit `serve.yaml`; wait for both Deployments. With separate terminals,
   port-forward only their application ports to owned loopback listeners:

   ```sh
   kubectl --context "$NPD_CONTEXT" --namespace kaiten-merge-smoke \
     port-forward --address 127.0.0.1 service/kaiten-merge-smoke-api 18080:3000
   kubectl --context "$NPD_CONTEXT" --namespace kaiten-merge-smoke \
     port-forward --address 127.0.0.1 service/kaiten-merge-smoke-app 13181:8080
   sh "$preview/smoke.sh"
   ```

Record the two schema versions, image digests, readiness and anonymous denial,
and whether Console and CEL assets answered. Without a trusted flag source,
an otherwise authenticated SaaS demo-status request fails unavailable; a
configured source that does not grant the flag reports the sandbox disabled.
A green health probe proves neither the SaaS store read nor gateway compatibility.

## Authenticated KbK and fleet profiles

The same packaged chart and three image digests render both roles. Supply a
private copy of [sites.example.json](sites.example.json) with the operator's
approved NPD-only DNS names, pre-existing dedicated Gateway listeners and
sandbox browser issuers. The example itself must never be applied. Each role
must use a distinct hostname, listener and Clerk test issuer. Lead with KbK,
then bring up the fleet against that NPD KbK peer, not a live peer. Do not
attach to the existing release’s listener or alter its routes. A valid JSON
file is not evidence of DNS ownership, TLS or normal JWT/PAT policy programming.

- **KbK:** `kaiten-merge-kbk` namespace. Prepare its own fresh Core and SaaS
  stores and separate roles. Its trusted platform flag source is read locally
  from the Core organization named by `flagSourceOrgId`. The operator must
  provision that synthetic organization separately. There is no self-HTTP.
- **Fleet:** `kaiten-merge-fleet` namespace with its own fresh stores and
  Secret values. The API flag client points only to the paired NPD KbK test
  hostname in the input. Provision an existing `kaiten-merge-kbk-flags`
  Secret with one `token` key: a KbK tenant token for exactly
  `read:feature_flags` in the named source organization. Keep the Secret out
  of the site JSON. It is mounted read-only in the fleet API, never in the
  Console, KbK, or a migration Pod. This is Core’s existing flag lookup,
  **not** the new paid admission or billing authority.

Create the prerequisite namespace, ServiceAccount and same-named Secret
references listed above in each role’s namespace; never reuse the underlying
DB credentials. Before the serve stage, restrict traffic to the exact reviewed
NPD issuers, test gateway, local databases and fleet-to-test-KbK path. These
values keep billing, usage reporting, provider writes, Dapr and the shared
Envoy path-patching policy off. The renderer does not provision infrastructure.

~~~sh
preview=${preview:-api/ee/rehearsal/npd}
# Set SITES_JSON to the approved operator input, never the example.
for role in kbk fleet; do
  for stage in prepare-core prepare-saas prepare-partitions serve; do
    sh "$preview/render.sh" "$CHART" "$stage" "$API_IMAGE" "$CONSOLE_IMAGE" "$ADMIN_IMAGE" \
      "$role" "$SITES_JSON" > "$role-$stage.yaml" || exit 1
  done
done
~~~

Use the same prepare → partitions → serve sequence above for each role. Replace
`kaiten-merge-smoke` in resource names and namespace flags with the actual role
name; use explicit NPD context and operator-owned sites. Once Gateway routes
and policies report programmed, open each Console in a separate browser site,
check the authenticated dashboard and existing demo status API, and verify that a
session from the other issuer is denied. Check API and Console route placement,
Core readiness, one successful scoped fleet flag read, and that disallowing the
flag source returns false/unavailable without taking down Core. Verify the
Platform listener is reachable only on the internal approved path. Never copy
JWTs or bearer values into evidence. Do not count an auth test or flag read
as paid action, callback, provider parity, or a cutover proof.

## Stop and compare, not cut over

If any stage fails, stop before the next. Keep failed Job status and bounded,
redacted logs; no automatic rerun, reset, database restore or deletion. Close
the port-forwards, scale **only these two** preview Deployments to zero if
they were started, and have the preview owner stop its partition schedule.
Preserve both preview databases and snapshots under the environment's retention
policy. Leave existing NPD releases, queue backlog, Secrets and writers alone.

A full cutover needs separately proved hardened split and unified transports,
legacy writer fencing, provider/authority contracts, compatibility and observed
rollback. This exercise does not enable or cover webhook delivery or resend,
Clerk ingress, onboarding or cleanup, demo seed/reset, KbK Plan & usage, Beta,
customer-session/payment transitions, or production parity. A successful smoke
is not a reason to switch those routes or retire `saas-api`.
