# Local NPD EE candidate package

Every release tag (`YY.MM.N`, `YY.MM.N-rc.N`) now publishes the Cloud edition
too. `.github/workflows/release-cloud.yml` runs `package.py` on the tag and
publishes `ghcr.io/kaitencloud/cloud/{api,console,admin-tools}:<version>` and
`oci://ghcr.io/kaitencloud/cloud/charts/kaiten:<version>`; `release-charts.yml`
publishes `kaiten-infra`, which is the same chart for both editions. A Cloud
install pins that version by tag (`cloud.images.registry` and `cloud.images.tag`,
`migrate.image.repository` and `migrate.image.tag`), so a deploy moves it like
any release. The `npd-ee-v*` candidates below predate this and are kept for the
record.

Run from the Kaiten checkout with Python 3.12+, Git supporting
`--no-lazy-fetch`, and Helm. Use an **existing local tag** on the approved
Cloud-capable snapshot. The example below is not a tag to create as part of
packaging. For a December candidate, `npd-ee-v26.12.0-rc.1` gives Helm version
`26.12.0-rc.1`. Months 1–9 are unpadded for SemVer. The `npd-ee-v` prefix
keeps this out of the current public CE workflows’ numeric tag triggers and
Brain’s numeric stable-tag matcher. It does not make a tag or artifact private
if you publish it yourself.

```sh
work=$(mktemp -d)
python3 api/ee/rehearsal/release/package.py npd-ee-v26.12.0-rc.1 "$work/package"
```

This reads the exact tag under `refs/tags/`, peels it to one commit, and exports
only the chart, selected build paths and the rehearsal files via local Git
archive. It retains license and notice files. It ignores
working-tree and index changes, does not fetch missing objects, and copies no
Git history. The output directory must be new and outside the checkout. Do
not add local deployment settings or credentials to it. Only
one chart is packaged, `kaiten-26.12.0-rc.1.tgz`; its `appVersion` is the full
commit ID. `release.json` and the three OCI revision labels record that same ID. The
`npd/` directory contains the role values renderer, site schema/example, and
runbook from that revision, separate from the image build context.
The packager requires matching, nonempty EE licenses in the tagged `api/ee`
and `app/ee`. Cloud images carry the Apache-2.0 and EE terms and the project
notices; the API and admin tools store them at `/usr/share/licenses/kaiten/`.
The Console includes them with its static assets at `/legal/license-notices/`.
In those directories, `LICENSE-EE` applies only to material built from `ee/`.
The OCI image license label describes the two scopes; it is not a dual-license
choice. The Helm package itself is Apache-2.0 and carries only the OSS notices.
Community builds do not ship the EE terms.

No Helm dependencies are fetched. No Docker action is run by packaging.

## Inspect the build plan

From the package directory, with Docker Buildx installed:

```sh
cd "$work/package"
docker buildx bake -f bake.json --print npd-ee
```

The group explicitly selects the **Cloud API** (one OCI archive containing
both platforms), **admin tools** (scratch `runtime` target), and **Cloud Console**.
All three are built for Linux amd64 and arm64. The plan uses local OCI tar
exporters, not registry exporters, and disables SBOM and provenance
attestations. If separately authorized to run a real build, use a trusted
local OCI-capable Buildx builder and explicitly run
`docker buildx bake -f bake.json npd-ee` (or name just the `api` target).
Do not add push, load, or export overrides. A real build can pull base images
and download dependencies; only packaging and plan inspection are offline.

## Publish an NPD candidate

Pushing a new `npd-ee-vYY.M.P-rc.N` tag to `kaitencloud/kaiten` triggers the
Cloud candidate workflow. Neither `main` pushes nor ordinary Community tags
trigger it. RC.7 is an explicit branch preview from `feat/unify-saas-api-ee`.
The tag commit must be on that branch, based directly on the pinned source
`c3cd3dc85886a509f7e04dd116bd9514c0b6ed88`, and change only the publisher
and this runbook. The Core tree must be exactly RC.6 plus
`20261202100000_entitlement_usage_source_and_sources.sql` from #131; the EE
migration tree must be byte-for-byte identical to RC.6. This exception is
specific to RC.7.

RC.8 is the chart-only existing-bindings follow-up, based directly on tested
source `c0ce73108fe264ff428006566a99ab3414c2b71a` on the same feature branch.
Only the publisher and this runbook may differ in its tag commit. Both migration
trees must be byte-for-byte identical to RC.7. The publisher pins Helm `v4.2.4`
to match chart CI and runs the packaged reference checks plus existing-binding
render/refusal tests before publication. Do not tag for a later delta without
reviewing its guard.

RC.9 contains the SaaS cleanup and operator naming changes. Its tag must be
directly above source `c9bacf8720af830168b5c88d97c4cc326cc0068e` on the same
feature branch, with only publisher and runbook changes on top. Both shipped
migration trees must match RC.8. Promote by changing app and infra pins only,
after confirming each RC.8 deployment already uses keyed webhook billing.
Keep the existing database identities, credentials, two-release dependency,
and broker topology. A serving upgrade does not run split SaaS operator hooks.

`npd-ee-v26.12.2-rc.2` is the unmerged MCP OAuth PR #171 preview, based
directly on `7a19116e8182e9522af6f84d592ac20342243963`. Only this publisher
and runbook may differ from that source. Both Core and EE migration trees
must match the running `26.12.2-rc.1` release. Use this candidate only on
`npd` and `npd-kaiten-by`; keep the separate OAuth overlay disabled for
the runtime and chart smoke tests. The tag does not merge or deploy anything.

The workflow publishes the three images under `ghcr.io/kaitencloud/cloud/`,
`oci://ghcr.io/kaitencloud/cloud/charts/kaiten` and the matching
`oci://ghcr.io/kaitencloud/charts/kaiten-infra`. Use the infra chart digest
from that candidate’s `cloud-npd-pins`. If you need the version, read it from
the digest-pinned chart’s `Chart.yaml`, not the pins file or an earlier run.
Both charts and all images identify the same source commit. The workflow checks all
five registry slots before any push and verifies all five digests anonymously
before emitting the `cloud-npd-pins` artifact. Never overwrite a version or
use a partial publication; a partial release needs a new reviewed candidate.

Use those five digests for GitOps, not local archives or mutable tags. Publishing
does not start the rollout. For KbK and the NPD client fleet, authorize only
the Core migration above in each target's infra values. Verify that target's
migration Job, topology and CDC on the new generation before promoting its app.
Do not roll the database back on application failure or enable this delta on
another cluster as part of NPD promotion.

### Publish the matching RC.5 infra chart

After the infra-only workflow is reviewed, an authorized maintainer can push
the new `npd-infra-v26.12.0-rc.5` tag on the reviewed **workflow commit**. Do not
move or recreate the application tag. The workflow checks out the already
published application RC.5 tag, verifies its full source commit, and publishes
only `kaiten-infra` with Helm version `26.12.0-rc.5+npd`. Helm maps it to
`ghcr.io/kaitencloud/charts/kaiten-infra:26.12.0-rc.5_npd`. Neither version
form is accepted by the numeric Community release workflow, so this OCI
slot is reserved for NPD. Record its verified manifest digest from the run summary alongside the four application
artifacts. If a chart version already exists or visibility cannot be confirmed,
the job stops before pushing; inspect the existing artifact rather than
overwriting it. No NPD credentials or cluster access are used.

Run `python3 api/ee/rehearsal/release/test_package.py` for the offline fixture
check. It uses real Helm and also checks Buildx `--print` when installed; it does
not build or publish images.
