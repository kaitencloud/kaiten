# Test the existing NPD releases in place

Use these instructions for the code/settings switch, not the independent preview.
The same Cloud chart and API image serve Core and the retained SaaS
role in each of `kaiten` (KbK) and `noprod` (fleet). Keep the old release names,
Service ports, gateway backends, scoped credentials, two databases, histories,
Dapr app IDs, RabbitMQ and CDC objects. A second SaaS release would create a
second delivery owner; do not install one.

> [!WARNING]
> Older Helm controllers uninstall the existing release if the chart name
> changes. A `saas-api` → `kaiten` chart reference change must **not** be
> reconciled on that controller. Verify controller **and** deployed CRD support
> `spec.upgrade.chartNameChangeStrategy: InPlaceUpdate` (v1.6.0 or newer)
> before resuming either SaaS release, including on rollback.

## Prepare the GitOps PR

Publish one Cloud candidate to the [separate GHCR paths](../release/README.md) first.
For a no-migration switch, build against the deployed Core baseline. The
current development base includes `20261201094500_backfill_unassigned_member_viewers.sql`
after the NPD Core 26.11.4 release. The newer Core readiness gate requires
that version; do not run the Viewer backfill or bypass readiness for this test.
Use a compatible release revision before switching Core.

Use the chart OCI **manifest** digest and the three image manifest/index
digests, not tar hashes or local image IDs. Verify that NPD can pull those four
objects and their revision matches the source PR. Never overwrite shared tags.

Run `sh retained.sh <gitops-root> <base-commit> <chart@digest> <api@digest>
<console@digest> <admin@digest> <legacy-chart-defaults.yaml> <new-output-dir>`
with Mike Farah yq v4 available. Obtain the defaults with `helm show values`
from the exact installed legacy chart package; keep that file in the private
GitOps workspace. The script carries any inherited fleet inventory into
private values instead of relying on baked-in fleet defaults. It reads Git
objects, makes no cluster calls, and writes only the NPD source and four
HelmRelease files under `noprod/apps`. Copy those
files to a fresh branch at the recorded base, compare Kustomize output and
render all four releases from the candidate chart. Review the old/current
releases before any change; abort on unexpected immutable fields, resource
deletions or transport/security policy differences. Keep the old chart/image
refs resolvable. The generated releases are **suspended**; merging settings
alone does not start the rehearsal.

## Handoff and reverse handoff

1. Schedule a window. First update the Core and Console roles one namespace
   at a time, using the same `kaiten` release and leaving SaaS suspended.
   Verify health, route acceptance and the unchanged Core/Dapr/CDC settings.
2. Fence the old SaaS execution role before starting the new one. On the
   original split chart, disable upgrade and rollback hooks and set
   `replicaCount: 0` in a staged GitOps revision (or have an operator scale
   the deployment while Flux is suspended). Wait for every old Pod including
   each Dapr sidecar to exit, the RabbitMQ consumers to detach and unacked
   deliveries to return to the existing queue. Stop if old Jobs are active
   or an autoscaler or another release can recreate the workload. Expect SaaS
   routes to be briefly unavailable. Do not purge or redeclare anything.
3. With the chart-name capability confirmed, activate the retained settings
   for that namespace. Keep hooks disabled. Do not use Helm uninstall, force,
   replacement releases or uninstall remediation. The existing Service and
   routes must continue to point to the retained app-port 8080. Verify
   health, Dapr discovery and expected consumer count. Use a scoped existing
   NPD tenant to verify the routes, then one controlled test webhook; do not
   replay a batch or run payment/bootstrap operations for a smoke check.
4. Repeat for the other namespace only after the first passes. Roll back by
   fencing and draining the candidate first, restoring the original SaaS
   chart and values **with InPlaceUpdate and hooks disabled** for the reverse
   switch, then restoring the original Core/Console references if needed.
   Confirm the original consumer resumes using the same inbox and queues.

The serving handoff runs no migration, KbK bootstrap, or Svix catalogue Job.
For subsequent intentional operator runs, `cloud.retainedSaaS.runHooks`
restores the split chart's ownership model using the new admin-tools image:
KbK bootstrap and both profiles' separate SaaS migration Job; fleet-only
post-upgrade catalogue import when bootstrap is off and a key is present.
Do not enable these Jobs for the rehearsal or rerun them to fix a rollout.
