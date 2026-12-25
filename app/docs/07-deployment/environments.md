# Environment variables

The app is configured with `VITE_*` variables. There is no per-environment
switch in the code (no staging or production setting): what differs between a
local run and a deployment is which variables are set, and when. The one mode
the code reads is Vite's: `import.meta.env.MODE` is `production` in a build,
and a production build refuses to start without `VITE_API_URL`.

`app/.env.example` lists the variables with a comment each.

## Where the values come from

| You run | The values come from |
| --- | --- |
| `task dev` or `task app` (repo root) | The task sets `VITE_LOCAL_AUTH` (`true`, unless you pass `LOCAL_AUTH=false`) and derives `VITE_API_URL` from `KAITEN_PORT`. With local accounts it starts Vite through `app/scripts/local-dev.mjs`, which gives Vite its whole environment: the console sees only the variables that script sets, and Vite reads no `.env` file. |
| The dev server on its own (`pnpm run dev` from `app/`) | `app/.env.local`, copied from `app/.env.example`, or the shell. |
| The Docker image | Environment variables of the container, at start (see [Docker](./docker.md)). |
| The Playwright suites | The configs (`app/playwright.config.ts`, `app/playwright.app.config.ts`) set what they need; see [testing](../06-testing/README.md). |

`app/.env.local` is git-ignored, like `.env` and `.env.*.local`. Vite loads it
for builds as well as for the dev server, so keep the local-only variables
below out of any file a deployment build reads. A variable that is already set
in the shell when Vite starts takes precedence over the files, which is how
`task app LOCAL_AUTH=false` sets its two; with local accounts, Vite reads none
of these files.

## Build time and start time

Vite replaces `import.meta.env.VITE_*` with its value when it builds the bundle
or starts the dev server. Seven variables have a second path so that one image
serves any deployment: `app/src/env.ts` holds a placeholder for each (for
example `${VITE_API_URL}`), the build isolates them in a `runtime-config` chunk,
and the container's entrypoint replaces the placeholders at start with
`envsubst` (see [Docker](./docker.md#configuration-at-start-up)). The chunk's
file name does not depend on the values, so nginx serves it with
`Cache-Control: no-cache` and browsers revalidate it (see
[Docker](./docker.md#what-the-container-serves)).

`env.ts` resolves each of the seven in this order: the value the container
substituted, then the value present at build time, then empty. An unsubstituted
placeholder counts as empty. An empty `VITE_API_URL` makes a production build
throw when the page loads; for the other six, empty means "not configured".
Every other `VITE_*` variable is fixed at build time and has no effect on a
container.

## Variables

### Set at container start, or at build

| Variable | Required | What it does |
| --- | --- | --- |
| `VITE_API_URL` | In a production build. Elsewhere it falls back to `http://localhost:6060/api`. | Base URL of the API, ending in `/api` (trailing slashes are removed). The app appends REST paths, `/graphql` and `/v1/notifications/stream` to it. The API is served under `/api`, so a URL without that suffix sends requests to the app instead of the API. |
| `VITE_CLERK_PUBLISHABLE_KEY` | When the app mounts Clerk, which it does unless the build sets `VITE_LOCAL_AUTH` or `VITE_E2E_BYPASS_AUTH`. | Clerk publishable key, passed to `ClerkProvider` (`app/src/components/clerk-provider.tsx`). |
| `VITE_KAITEN_PLATFORM_API_URL` | No | With the token below, points the app at a Kaiten API (URL ending in `/api`) from which it reads the flags that gate some of the console's own features (`demo-sandbox`, `plan-billing`, `beta-features`), over OFREP. |
| `VITE_KAITEN_PLATFORM_FLAGS_TOKEN` | No | Token with the `read:feature_flags` scope for that API. Set both or neither. It is sent to every browser that loads the page, so it must carry that scope only. |
| `VITE_KAITEN_PLATFORM_PUBLISHABLE_KEY` | No | A publishable key (`pk_`) of that same deployment, whose allowed origins include the console's. The Plan & usage page (`/settings/plan`, behind the `plan-billing` flag) reads from its public catalogue the plans the organization can move to. Public by design. Without it the page shows the organization's plan and offers no other. |
| `VITE_MCP_URL` | No | Where this deployment serves the Kaiten MCP server, for example `https://kaiten.example.com/mcp` (trailing slashes are removed). The MCP server page (Integrations > Connectors > MCP server) shows it, with a Copy button, for AI clients to connect to, and, where `VITE_MCP_OAUTH` is `true` too, the Claude entry of the connectors opens Claude's own dialog to add it. Never derived from `VITE_API_URL`: the gateway has no `/mcp` of its own, and the Kaiten chart does not deploy the server. Without it the page says the deployment does not host one and links to the documentation. |
| `VITE_MCP_OAUTH` | No | `true` when the gateway in front of that MCP server offers OAuth sign-in to MCP clients. The MCP server page then says that a client which supports sign-in needs only the URL: it opens a Kaiten sign-in window, the person chooses the organization, and the agent acts with their role. Only the exact value `true` turns it on, and only where `VITE_MCP_URL` is set. Never inferred from `VITE_MCP_URL`: serving the server and offering sign-in are two separate things. Without it the page describes the service account token alone. |

When the platform URL and its token are not both set, the dev server and the `VITE_LOCAL_AUTH` and
E2E builds read the flags from `VITE_API_URL`; any other build evaluates
nothing, so every such flag is off and the console hides the demo banner. The
logic is in `app/src/lib/feature-flags.ts`. A build whose whole API is mocked
(`VITE_E2E_MSW` or `VITE_MOCK_API`) names a platform URL and a publishable key
only for the Plan & usage page's SDK, whose Kaiten Cloud the mocks answer too:
`pnpm run dev:mock` and the Playwright app suite set `https://kaiten-cloud.test/api`
and a key of their own, leave the token empty, and read every flag, AI credits
included, from the mocks. The webhooks pages do not depend on
these flags: the console shows them where `GET /api/webhooks` answers
(`app/src/domains/webhooks/`), which only Kaiten Cloud's saas-api does, for an
organization whose licence carries them. It asks only where webhooks can exist:
a build that names `VITE_KAITEN_PLATFORM_API_URL` (Kaiten Cloud's), unless Vite
built or served it with `VITE_KAITEN_WEBHOOKS=false`, or a dev or e2e build
started with `VITE_KAITEN_WEBHOOKS=true`. A self-hosted build never sends the
request.

All seven values reach the browser. None of them is a secret.

### Fixed when Vite starts

Read when the bundle is built or the dev server starts. A container cannot change
them.

| Variable | What it does |
| --- | --- |
| `VITE_LOCAL_AUTH` | `true` replaces Clerk with the dev account switcher, which signs in with the tokens of `dev/tokens.json`. The `tokens` service of the compose stack writes that file (`task up`, `task dev` and `task quickstart` start it). Local stacks only: a production build replaces the tokens module with an empty list. |
| `VITE_E2E_BYPASS_AUTH` | `true` skips sign-in: the app renders without Clerk and without tokens. For the Playwright app suite and `pnpm run dev:mock`. |
| `VITE_E2E_MSW` | `true` lets the Playwright app suite start Mock Service Worker in the browser and serve the API from mocks (`app/src/e2e/msw/`). |
| `VITE_MOCK_API` | `true` serves the whole API from mocks in the browser (`app/src/e2e/msw/dev.ts`), with no backend behind the dev server. `pnpm run dev:mock` sets it, with `VITE_E2E_BYPASS_AUTH`, and sets `VITE_LOCAL_AUTH` to `false`, which would otherwise win over the bypass. Ignored when `VITE_E2E_MSW` is `true`. |
| `VITE_KAITEN_WEBHOOKS` | `true` tells a dev server or an e2e build that a saas-api answers `/api/webhooks` behind it, so the console asks (`app/src/domains/webhooks/`). The Playwright app suite sets it. `false` says that none does: the console never calls `GET /webhooks`, even where `VITE_KAITEN_PLATFORM_API_URL` is set. `task dev` and `task app` set it with local accounts, in either edition: no local stack answers `/api/webhooks`, and that URL, once `task credentials:flags` has run, names the local API for the flags. With neither value, and without `VITE_KAITEN_PLATFORM_API_URL`, the console never calls `GET /webhooks`; in a build whose whole API is mocked, the platform URL does not count. `pnpm run dev:mock` and a dev server over the open-source stack have no webhooks. |
| `VITE_MOCK_NOTIFICATIONS` | `true` serves only the notifications endpoints from mocks (`app/src/e2e/msw/notifications-dev-seed.ts`); every other request reaches the real API. Ignored when `VITE_E2E_MSW` or `VITE_MOCK_API` is `true`. |

### Read by the build tooling

These are read by `app/vite.config.ts` in Node and are never exposed to the
browser.

| Variable | What it does |
| --- | --- |
| `KAITEN_DEV_DIR` | Directory that holds `tokens.json` for the dev-tokens plugin. Defaults to `dev/` at the repository root. Set it when the app runs against a stack other than this repository's compose stack, which writes its tokens elsewhere. |
| `ANALYZE` | `ANALYZE=true pnpm run build`, from `app/`, writes a bundle size report to `dist/stats.html` and opens it. |

## Rules

- Never commit `.env`, `.env.local` or any file that holds real values.
- Never put a secret in a `VITE_*` variable: the browser receives all of them.
- Keep `VITE_API_URL` pointed at the API of the stack you run against. A second
  local stack listens on another port, and `task app` derives the URL from that
  stack's `KAITEN_PORT`.
