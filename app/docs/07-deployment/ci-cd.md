# CI/CD

The workflows live in `.github/workflows/`.

| Workflow | Runs on | Purpose |
| --- | --- | --- |
| `app-ci.yml` | Pull requests | Static checks, unit tests, Storybook tests, production build |
| `app-e2e.yml` | Pull requests, pushes to `main`, nightly, manual | Playwright end-to-end suites |
| `app-stack.yml` | Boundary-affecting pull requests, nightly, manual | Isolated authenticated API/gateway/database/SSE suite, including the shared scenarios |
| `release-app.yml` | Pushes to `main`, version tags | Publishes the Docker image |

Two more run on pull requests: `theme-ci.yml` checks `@kaitencloud/theme` when
`packages/theme/**` changes (App CI covers what the tokens do to the console),
and `pre-commit-ci.yml` runs the pre-commit hooks on the files a pull request
changes.

## Which pull requests trigger them

`app-ci.yml` and `app-e2e.yml` run on a pull request whose base branch is
`main`, `feat/**`, `fix/**` or `chore/**`, and only when it touches `app/**`,
`packages/theme/**`, `packages/api-codegen/**`, the root `package.json`, `pnpm-lock.yaml`,
`pnpm-workspace.yaml`, `.npmrc` or the workflow itself. `app-ci.yml` also runs when
`api/tests/scenarios/**` changes: the [shared scenarios](../06-testing/README.md#shared-scenarios)
there are played by the unit tests. `app-e2e.yml` also
watches `.github/actions/setup-app-e2e/**`. A new push cancels the previous run
of the same workflow on the same ref.
Both workflows watch the root `vite.config.ts` and the GraphQL schema inputs
listed in `app/codegen.ts`. App CI also watches `.oxlintrc.json` and the token
contrast script. The authenticated-stack workflow watches all `app/src/**`,
its shared drivers, app configuration and workspace dependencies, as well as
the API/gateway/identity files, so a frontend flow change also exercises it.

## App CI (`app-ci.yml`)

| Job | What it runs |
| --- | --- |
| `lint_typecheck` | `generate`, then `lint`, the app type check (`tsc --noEmit`), `typecheck:e2e`, `check:architecture`, `check:e2e-contracts`, `check:i18n-parity`, `check:i18n-keys`, `check:api-error-i18n`, `check:file-sizes`, and `scripts/check-token-contrast.mjs` from the repo root |
| `unit` | Four parallel jobs (the `unit` matrix lists them), `Unit Tests (shard N/4)`: `generate`, then `test:coverage` on one quarter of the test files, each uploading a blob report |
| `unit_report` | The check named `Unit Tests`: merges the four blob reports and their coverage, then writes the SHA-named coverage artifact and the sensitive-file branch summary. Fails when a shard failed, or when a shard's blob is missing |
| `stories` | `generate`, then Storybook in 3 sequential shards after optimizer warmup; JSON and logs retained per invocation, including failed attempts |
| `build` | `generate`, then the production bundle; independent of static checks and Rust |
| `cel_wasm` | Native CEL tests (`cargo test --locked`), Wasm compilation, Node runtime smoke and Chromium app-loader smoke; independent of the bundle |

The unit suite runs in four shards, so that it is not the slowest job of the workflow. Every shard runs the `unit` project with `--shard=N/4` and Vitest's blob reporter, which keeps the shard's raw V8 coverage; the `Unit Tests` job downloads the four blobs and runs `test:coverage --merge-reports`, so the totals, the per-file figures and the test counts are those of a single run. A branch rule that requires `Unit Tests` requires the whole suite, whatever the number of shards. The merge job needs no generated API client. It also fails when a shard did not succeed, even if that shard left no blob. Re-running one failed shard replaces its blob in the same run.

Vitest merges whatever blobs it finds and refuses only an empty set, so the job checks them itself before the merge: every blob is named `blob-N-TOTAL.json` after the shard's `--shard=N/TOTAL`, and the job fails with an `::error::` line unless all N from 1 to TOTAL are there and nothing else is. The number of shards is written once, in the `unit` matrix: the job names and `--shard` read `strategy.job-total`, and the check reads the total from the blobs. A blob upload that finds no file fails its shard. Blobs are kept one day, so re-running a single shard of an older run leaves the others expired and fails the check: re-run all the jobs of the workflow.

The names in the table are `app/package.json` scripts. What each architecture
check enforces is in [AI_CONTEXT](../AI_CONTEXT.md#checks).
`lint_typecheck` also runs the scope generator's Node tests from `packages/api-codegen`.
Storybook records warmup and each failed/successful shard attempt in its summary.
The `storybook-attempts-<SHA>` artifact includes each JSON report and console log;
summaries distinguish failed assertions from collection/import/setup failures.
Whole-shard retries remain temporary runner workarounds, not evidence that a
failed first attempt never happened.

To run the same checks locally, from `app/`:

```bash
pnpm run generate        # once on a fresh clone: check:ci expects the generated API client
pnpm run check:ci        # everything above except the Storybook tests and the WebAssembly steps
pnpm run test:stories    # needs Chromium: pnpm exec playwright install chromium
pnpm run test:cel-engine # the CEL engine crate's tests; needs Rust
pnpm run build:wasm      # needs Rust and wasm-pack
pnpm run test:cel-engine:smoke  # after build:wasm: loads the built module in Node
pnpm run test:cel-engine:browser # compiled module through the app loader in Chromium
pnpm --filter @kaiten/api-codegen run test
```

`check:ci` builds without the WebAssembly module: the app loads it at run time,
so the bundle builds without it.

## App E2E (`app-e2e.yml`)

| Job | What it runs |
| --- | --- |
| `e2e_storybook` | One Linux Playwright Docker job: install/generate once, build static Storybook once, then run all visual tests in Chromium |
| `e2e_app` | Full Chromium application suite with MSW in 6 shards, including notifications. Each shard builds the app with the E2E switches (`dist-e2e/`, or `dist-e2e-<port>/` when `E2E_APP_PORT` moves the server) and serves that production build with `vp preview`: the suite no longer runs against the dev server |
| `browser_smoke` | Focused Firefox/WebKit read, keyboard, navigation and dialog smoke |
| `dev_mock_smoke` | Starts the actual `dev:mock` command and reads/reloads its seeded world, without a stack |
| `e2e_moved_date` | Nightly only: the billing and instances packs of the application suite, played at 1 March 2028 with `E2E_NOW` (see the E2E README), to catch a spec that reads the real clock before the real date reaches it |
| `publish_trace_preview` | When a pull request from this repository fails: builds a preview site from the failed shards' Playwright reports, publishes it to GitHub Pages when Pages is configured (otherwise it stays a run artifact), and comments on the pull request |
| `notify_nightly_failure` | Watches visual, app, Firefox/WebKit, dev bootstrap and moved-date results; opens an `e2e`/`nightly-failure` issue on failure, or comments on today's |

The suites also run on every push to `main` that touches the same paths, on
manual dispatch, and every night at 03:00 UTC. Locally, from `app/`:

```bash
VISUAL_TESTS=true pnpm run test:e2e   # Storybook suite (skipped locally without the variable)
pnpm run test:e2e:app                 # application suite
```

Each `e2e_app` shard builds the app itself, as `playwright.app.config.ts` does for a
local run (a build takes a few seconds locally, longer on a runner). A separate build job would need its own
toolchain setup and an artifact to upload and download for every shard, which costs more
than it saves. Playwright splits the suite by test count, in file order, and has no split
by duration, so the shards are not equal: the accessibility specs, which scan each page
twice, are the slowest per test and sit in the first shard. The matrix is sized from the
test count and the measured time of a test (see the comment in the workflow); resize it
from the run times the Actions tab shows.

See [testing](../06-testing/README.md) for how the suites work.
Playwright JSON artifacts retain first attempts and retries. Bootstrap suites
use separate trace/report folders; a local run of one cannot clear app results.
Docker visual runs install the entire workspace, then generate both clients:
filtering only the app omits `packages/api-codegen`.
The visual job resolves the image version from the committed lockfile and does
not install Node dependencies or browsers on the host before running Docker.

## App authenticated stack (`app-stack.yml`)

| Job | What it runs |
| --- | --- |
| `smoke` | Builds the isolated Docker stack (Envoy, the API, Postgres, a signed local identity) and plays every spec under `app/e2e/stack`, including the shared scenarios of `api/tests/scenarios` over REST |
| `notify_nightly_failure` | On the scheduled run only: when `smoke` fails, opens a `Nightly authenticated stack run failed` issue labelled `e2e`/`stack`/`nightly-failure`, or comments on today's |

Besides pull requests and manual dispatch, the workflow runs every night at
03:30 UTC on `main`, half an hour after the App E2E nightly run. The path
filters only scope pull requests: the nightly run also catches a drift they
cannot see, such as a base image, the gateway's image, or the shared scenarios
meeting a new day of the month. A pull request or a manual run that fails
already says so where it was started, so only the scheduled run files an issue.

## Release (`release-app.yml`)

- A push to `main` that touches the app, the theme package, the workspace
  manifests or the workflow builds the image and tags it `latest`.
- A push of a version tag (`YY.MM.patch`, for example `26.09.3`, with an
  optional pre-release suffix) builds it again and tags it with the version. A
  stable version also gets the `YY.MM` tag. A tag always rebuilds the image,
  whatever changed: the path filter only scopes pushes to `main`.
- `build` builds `linux/amd64` and `linux/arm64` on native runners from
  `app/Dockerfile` with the repository root as context, and pushes each image
  by digest. `merge` assembles the multi-arch manifest and pushes the tags to
  `ghcr.io/kaitencloud/app`. The Dockerfile compiles the CEL engine to
  WebAssembly in its own stage, so each platform's job builds it for itself (see
  [Docker](./docker.md#build)).
- The build passes no build arguments: the image is neutral and reads its
  configuration when the container starts (see [Docker](./docker.md)).
- A `declare` job runs after `merge`, for version tags pushed to
  `kaitencloud/kaiten` only. It is skipped on forks.

Maintainers cut a release by pushing one tag; a contribution needs no tag. The
procedure is in [CONTRIBUTING](../../../CONTRIBUTING.md#releasing).
