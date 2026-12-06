# Coverage

Coverage is informational. App CI collects V8 unit coverage in four shards, merges
it in the `Unit Tests` job, uploads a SHA-named artifact and publishes
lines/branches of sensitive files in the job summary (`scripts/test-report.mjs`). No arbitrary global percentage gate is configured:
use the post-MSW [baseline](./baseline.md) and the same source perimeter when
reviewing a regression. Browser retries remain separate in Playwright JSON reports.

Compare a sensitive file's uncovered branches only on the same source perimeter;
retain regression scenarios for auth, payloads, pagination and invalidation in
review. Removed or moved code changes the denominator. A percentage alone is not
an acceptance criterion. `**/e2e/**` also excludes MSW handlers and the dev world,
even though their unit tests run.

`node scripts/test-report.mjs app-test-results.json` writes the local report and,
in CI, the job summary. Playwright JSON retains individual attempts. Storybook
CI records warmup, failed shard attempts and successful attempt numbers separately;
a successful rerun never erases a failed first attempt. Local interrupted runs
are recorded separately from completed passes.
Every Storybook invocation writes a distinct JSON and console log under
`storybook-results/`, uploaded as a SHA-named artifact even when the job fails.
The summary lists failed assertions and collection/import/setup failures
separately; a zero-test invocation is never presented as a successful pass.

What the project asks of a change is enforced by review, not by a tool:

- New business logic comes with a unit test.
- A workflow that matters comes with a test in the suite that fits it: a story with a `play` function for an isolated component, an [application E2E spec](./integration-tests.md#application-e2e-e2eapp) for a flow across routes or a mutation.

## Unit coverage

```bash
pnpm run test:coverage       # the unit project
pnpm run test:all:coverage   # the unit and Storybook projects
```

Vitest measures with V8 and writes a text summary to the terminal and JSON and HTML reports to `app/coverage/` (git-ignored). The coverage configuration in `app/vite.config.ts` leaves these out:

- `node_modules`, `dist`, the generated `api-client/` and `routeTree.gen.ts`;
- `e2e/`, `__tests__/` and `*.stories.tsx`;
- `src/components/ui/`, the wrappers over third-party primitives;
- `routes/`, which the Storybook and Playwright suites exercise.

### Sharded run

App CI runs the `unit` project in four shards and merges them, which gives the figures of one run. To do the same locally, from `app/`:

```bash
rm -rf .vitest/blob      # a blob left by an earlier run would be merged too
for n in 1 2 3 4; do
  pnpm run test:coverage --reporter=default --reporter=blob --coverage.reporter=json-summary --shard=$n/4
done
pnpm run test:coverage --merge-reports
```

Each shard writes a blob report to `app/.vitest/blob/` (git-ignored) with its raw V8 coverage. The last command runs no test: it reads the four blobs and writes the same text summary and `app/coverage/` reports as `pnpm run test:coverage`. It exits non-zero when a test failed in any shard. Merging needs the source tree the shards ran on, at the same paths.

## E2E coverage

```bash
pnpm run test:e2e:coverage:app
```

The script:

1. deletes the previous E2E and combined output (`coverage:e2e:clean`);
2. runs the application suite with `E2E_COVERAGE=true`, on Chromium only (the browser coverage API is Chromium-only) and with one worker. This is the one run that uses the dev server instead of a production build: V8 coverage reports positions in the files the browser loaded, and only the dev server serves them as the sources (a production bundle would give positions in minified chunks). It keeps the 60-second test timeout for that reason;
3. merges the result with the unit report (`coverage:merge`).

With `E2E_COVERAGE=true`, the `test` that specs import from `e2e/app/_support/app-test.ts` starts V8 JavaScript and CSS coverage on the page before each test. It writes one JSON file per test to `app/.coverage/e2e/raw/`, keeping only the files under `src/` and dropping `src/api-client/`, `src/components/ui/` and `routeTree.gen.ts`.

## Combined report

```bash
pnpm run test:coverage:combined
```

This runs `test:coverage`, then `test:e2e:coverage:app`, and writes:

- `app/.coverage/combined/coverage-summary.json`, with the totals and one entry per file;
- `app/.coverage/combined/coverage-summary.md`, the totals and the 30 files touched by E2E with the lowest E2E line coverage.

`coverage:merge` reads `coverage/coverage-summary.json` if it exists, otherwise `coverage/coverage-final.json`. Without a unit report it still runs, and the unit figures are empty. That is why `pnpm run test:e2e:coverage:app` can run alone: it merges with whatever unit report `coverage/` holds.

Read the figures with these limits in mind:

- **Two measures.** The unit figure counts lines from Vitest's statement coverage of the source. The E2E figure counts the non-blank, non-comment lines of the JavaScript the browser loaded that a V8 range marks as executed. They are not the same measure.
- **Combined is a maximum.** For each file the combined figure is the larger of the unit and E2E covered-line counts, not the union of the lines each suite reaches, so it can understate the coverage the two suites reach together.
- **What E2E shows.** It shows which application files the E2E flows traverse. The unit report stays the precise one for logic.

The directories can be moved with `E2E_COVERAGE_DIR` (raw E2E files), `COVERAGE_COMBINED_DIR` (the combined output) and `UNIT_COVERAGE_PATH` (the unit report to merge).
