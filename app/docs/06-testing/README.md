# 06 - Testing

The console has five kinds of automated tests. They all run from `app/`.
Unit, story and UI E2E suites use Mock Service Worker; the authenticated stack
suite builds a real ephemeral backend with Docker.

| Kind | What it checks | Where it lives | Run it with |
| --- | --- | --- | --- |
| Unit | Logic, hooks and components with behaviour, in jsdom | `src/**/*.test.ts(x)`, `scripts/**/*.test.ts` | `pnpm run test` |
| Storybook | Every story renders, and its `play` function interacts with it and asserts, in Chromium | `src/**/stories/*.stories.tsx` | `pnpm run test:stories` |
| Visual regression | Screenshots of a few stable stories against committed baselines | `e2e/tests/visual-regression.spec.ts` | `VISUAL_TESTS=true pnpm run test:e2e` |
| Application E2E | The real console in Chromium, signed in by bypass, with the API mocked: routes, CRUD, cache refresh, errors | `e2e/app/` | `pnpm run test:e2e:app` |
| Authenticated stack | Signed local identity, gateway, real API/database and SSE; the shared scenarios through the gateway; isolated per run, and run every night on `main` | `e2e/stack/` | `pnpm run test:e2e:stack` |

Unit and Storybook tests are two projects of one Vitest configuration (`test` in
`app/vite.config.ts`). Playwright configs own visual, app, authenticated stack and
bootstrap suites separately. `playwright.bootstrap.config.ts` checks `dev:mock`
startup and, after a Rust build, the real Wasm loader in Chromium.

## Which test to write

- A pure function, a schema, a store, a hook: a unit test.
- A component whose behaviour needs no router and no server data: a unit test with Testing Library, or a story with a `play` function when its visual states matter too.
- A screen that depends on the router, on mutations and on the refresh of several queries, or a flow across features: an application E2E spec. A story of such a screen still runs in `test:stories` when it declares what the API answers, and it cannot show what a mutation does to another screen. `storybookTestExclude` (`app/scripts/storybook-test-exclude.ts`) lists the story files the runner never imports; it is empty today.
- A layout that must not drift pixel by pixel: a visual regression test, and only on a story that is stable.

## Shared scenarios

The mock that answers in place of the API (`e2e/app/_support/model`, served by Mock Service Worker) is hand-written, and the console's tests trust it. A few of its behaviours are pinned to the Go API by **shared scenarios**: JSON files under [`api/tests/scenarios`](../../../api/tests/scenarios/README.md), each written once and played three times. The Go integration test plays them against the real handlers and Postgres; `src/__tests__/shared-scenarios.test.ts`, part of the unit project, plays them against the mock; and `e2e/stack/shared-scenarios.stack.spec.ts` plays them against the real API behind the gateway, with no browser, in the authenticated stack. They anchor what the console depends on and a second implementation gets wrong: the order of refusals, the status and problem code of each, selected fields of an answer, `Retry-After`.

When the API changes, its side fails and the scenario is updated; this side then fails until the mock follows. Only the mock's side may declare a deviation, with a reason, and a deviation the mock no longer needs fails the test. A scenario change runs `app-ci`, so the console side is never left behind, and the authenticated stack (`app-stack.yml`, which a change under `api/` also runs), whose scenarios play on a database nothing resets and so rename what they create for the run. That suite runs every night on `main` as well, and files an issue when it is red: a scenario that fails there and passes in Go is the gateway or the stack's configuration answering otherwise than the API, and it is reported, not hidden.

When you fix or extend a mock to follow the API, prefer a scenario to a unit test of the mock for a refusal the API answers; the format and the rules for writing one are in the folder's README. The mock's own unit tests (`src/__tests__/*-mocks.test.ts`) keep what a scenario does not say: wording, ids, the dev world.

## Before you run anything

Run these from a fresh clone:

```bash
pnpm install                              # repository root
cd app
pnpm run generate                         # src/api-client is generated and git-ignored
pnpm exec playwright install chromium     # Storybook tests and both Playwright suites
```

- Much of the code under test imports the generated client, so `pnpm run generate` comes before `test`. CI does the same before every test job. After a pull that changes `openapi.yaml` or a GraphQL schema, a Vitest run stops before any test, saying the client is stale, until you run it again ([how](../01-architecture/api-generation.md#a-client-older-than-its-inputs)).
- `test:e2e:app` builds the app and serves that production build on port 3100 (`E2E_APP_PORT` moves it), and fails if something already listens there. `test:e2e` uses port 6006 for Storybook, and reuses a Storybook that is already running when it does not build a static one.
- Docker is needed by the authenticated stack and the Linux visual-baseline
  update script, which rewrites snapshots. The unit and dev bootstrap suites need
  no running backend.

## Scripts

[Scripts](../00-getting-started/scripts.md) lists every one. The ones you use most:

| Script | What it does |
| --- | --- |
| `pnpm run test` | Unit tests, once. |
| `pnpm run test:watch` | Unit tests in watch mode. |
| `pnpm run test:stories` | Storybook tests, once. |
| `pnpm run test:e2e:app` | The application suite. |
| `pnpm run test:coverage` | Unit tests with coverage. |
| `pnpm run test:coverage:combined` | Unit coverage, then E2E coverage, merged. |
| `pnpm run check:ci` | The App CI checks, with the unit tests. It does not run the Storybook tests or the Playwright suites. |
| `pnpm run test:e2e:dev-mock` | Starts the actual dev mock command, reads seeded customers and reloads. |
| `pnpm run test:cel-engine:browser` | After `build:wasm`, initializes the compiled module through the app loader in Chromium. |

`check:ci` also omits native Rust, Wasm compilation/runtime, generator package
tests and the four theme checks. Run those from their owners when relevant;
`pnpm --filter @kaiten/api-codegen run test` validates scope generation.

## In this section

- [Unit tests](./unit-tests.md): where they live, how to write and run one.
- [Integration tests](./integration-tests.md): the Storybook tests, the visual regression suite, the application suite and the mocked API behind it.
- [Shared scenarios](../../../api/tests/scenarios/README.md): the JSON scenarios the Go API and the mock both play, and how to write one.
- [Problem codes](./problem-codes.md): the codes and statuses the API answers, and the check every mocked refusal of the unit, Storybook and application suites goes through.
- [Coverage](./coverage.md): what is collected, how the unit and E2E figures are combined, and what is not enforced.
- [`app/e2e/README.md`](../../e2e/README.md): the layout of `e2e/` and the rules for writing an E2E spec.
- [`app/e2e/AI_E2E_GUIDE.md`](../../e2e/AI_E2E_GUIDE.md): prompts and templates for writing E2E specs with an AI assistant.
- [CI/CD](../07-deployment/ci-cd.md): which workflow runs which suite.
