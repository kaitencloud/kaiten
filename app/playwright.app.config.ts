import { defineConfig, devices } from '@playwright/test';

// Where the suite's server listens. `E2E_APP_PORT` moves it, to run two suites
// side by side or to keep clear of another process on the machine.
const port = Number(process.env.E2E_APP_PORT ?? 3100);
const origin = `http://127.0.0.1:${port}`;

// The build the suite runs against goes here, not to `dist`, so that it never
// replaces a build a developer made on purpose. Ignored by git. A suite on
// another port builds into a folder of its own: two suites of one checkout
// never empty the folder the other one serves.
const buildDir = port === 3100 ? 'dist-e2e' : `dist-e2e-${port}`;

// Coverage is read from the dev server: its modules are served as the source
// files, with source maps that point back to them, which the merge of the
// coverage reports needs. A production bundle gives positions in minified
// chunks. Every other run, CI included, serves a production build.
const serveDevServer = process.env.E2E_COVERAGE === 'true';

export default defineConfig({
  testDir: './e2e/app',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // Against a production build (see webServer below) a full-page navigation
  // takes a few hundred milliseconds and most tests about 2s, but the slowest,
  // an Axe scan of both themes, can take 30s on a busy machine: hence more than
  // Playwright's default 30s. The coverage run serves the dev server, where a
  // navigation costs seconds and the heaviest specs chain 5-6 of them plus a
  // Monaco mount: it has 60s. Action/navigation timeouts below still catch
  // genuine hangs.
  timeout: serveDevServer ? 60_000 : 45_000,
  // See `playwright.config.ts` for rationale on retries / workers / trace.
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? '50%' : undefined,
  reporter: process.env.CI
    ? [
        ['html'],
        ['json', { outputFile: 'app-test-results.json' }],
        ['github'],
      ]
    : [
        ['html'],
        ['json', { outputFile: 'app-test-results.json' }],
      ],
  use: {
    baseURL: origin,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    actionTimeout: 10_000,
    navigationTimeout: 30_000,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    ...(process.env.ALL_BROWSERS === 'true' ? (['firefox', 'webkit'] as const).map((browserName) => ({
      name: browserName,
      testMatch: '**/browser-smoke/*.spec.ts',
      use: { ...devices[browserName === 'firefox' ? 'Desktop Firefox' : 'Desktop Safari'], serviceWorkers: 'block' as const },
    })) : []),
  ],
  webServer: {
    // The KbK's flags token is pinned EMPTY, not left out: an inline value
    // outranks a shell export or a .env file. A token would send the platform
    // flags to the KbK, for an organization this auth-bypassed build never signs
    // into: nothing would be evaluated, and every flag would read as off
    // whatever a spec installs. The platform URL and the publishable key name the
    // Kaiten Cloud the mocks stand for (`.test` resolves nowhere), whose public
    // surface the Plan & usage page reads through the SDK; the `plan` slot
    // answers it (`src/e2e/msw/plan-handlers.ts`).
    //
    // The variables are folded into the bundle when it is built (the dev server
    // reads them per request), so both servers get the very same list.
    // VITE_E2E_MSW also opens the logger's console and tracking output, which a
    // production build otherwise leaves out (`src/lib/logger.ts`).
    command: [
      [
        'VITE_API_URL=/api VITE_LOCAL_AUTH=false VITE_E2E_BYPASS_AUTH=true VITE_E2E_MSW=true',
        'VITE_MOCK_API=false VITE_MOCK_NOTIFICATIONS=false VITE_KAITEN_WEBHOOKS=true',
        'VITE_KAITEN_PLATFORM_API_URL=https://kaiten-cloud.test/api VITE_KAITEN_PLATFORM_FLAGS_TOKEN=',
        'VITE_KAITEN_PLATFORM_PUBLISHABLE_KEY=pk_mockKaitenCloudConsolePlanAndUsageCatalogue',
      ].join(' '),
      serveDevServer
        ? `./node_modules/.bin/vp dev --host 127.0.0.1 --port ${port}`
        : `./node_modules/.bin/vp build --outDir ${buildDir} --emptyOutDir && ./node_modules/.bin/vp preview --outDir ${buildDir} --host 127.0.0.1 --port ${port} --strictPort`,
    ].join(' '),
    url: origin,
    reuseExistingServer: false,
    timeout: 180 * 1000,
  },
});
