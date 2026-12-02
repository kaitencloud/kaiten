# KbK Beta membership

The unmounted `PUT /beta-features/:flagSlug` adapter sets one Beta membership
for the authenticated tenant. The body supplies only the desired `enabled`
state; it does not select the tenant, KbK instance, or environment.

For a colocated installation, construct
`betamembership.New(pool, vendorOrgID, deploymentID, authority)` and pass the
writer and Core's current `auth.UserAuthorizationResolver` to `beta.Register`
on the trusted organization router after Core authorization. Do not mount
it until an installation can supply the authoritative `LockBetaBinding`
implementation. That source must use the supplied PostgreSQL transaction and
keep the exact tenant/vendor/deployment relation to an instance and customer
locked until commit. No registry is installed by this package. A slug,
customer external ID, deployment zone, cached projection, or remote lookup
is not that proof. A dangling or mismatched binding is unavailable, not
"not provisioned."

The writer locks and rechecks the stored human administrator assignment,
the vendor flag's `public_beta` or `open_beta` stage, and the exact instance
and customer. It changes membership for just that slug in `betaOptIn` and
`betaOptOut`; same-state retries do not update the row. It does not change
`betaAccess`, grant entitlements, modify feature flag rules, or emit a generic
instance-update event. Active definitions for changed beta keys are checked
without revalidating or rewriting unrelated metadata. Core's existing full
instance replacement still has full-replacement semantics.

Legacy `saas-api` at `4c3141d` derived the instance slug and used a broad
credential to fetch and patch both lists over HTTP. There is no equivalent
fallback here. A separate fleet deployment needs an actual binding owner
and one purpose-bound KbK mutation that verifies current ownership and
authorization on the writer side. Before composing this route, ensure the
platform flag evaluator reads the same bound instance: some existing reader
paths still select targeting facts by tenant-derived slug. This change does
not alter those lookups, the console, or rollout.

The package tests run without Docker by default. To exercise the route and
writer against the real Core schema on disposable local PostgreSQL, use an
already-cached local image (from `api/ee`):

```sh
docker image inspect postgres:17.4 >/dev/null && \
  TESTCONTAINERS_RYUK_DISABLED=true KAITEN_TEST_BETA_POSTGRES_IMAGE=postgres:17.4 \
  go test -count=1 ./internal/cloudops/beta
```
