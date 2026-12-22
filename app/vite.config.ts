/// <reference types="vite-plus" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import viteReact from '@vitejs/plugin-react';
import { msw } from 'msw/vite';
import { defineConfig } from 'vite-plus';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import { playwright } from 'vite-plus/test/browser-playwright';
import { visualizer } from 'rollup-plugin-visualizer';
import { assertCommunityModule, consoleInputs } from './console-edition.mts';
import { storybookTestExclude } from './scripts/storybook-test-exclude';

// Base UI is private to `src/components/ui`: every other file consumes the
// wrappers that live there, so a primitive can be swapped or restyled in one
// place. `pnpm run lint` and CI run from inside app/, which makes this the
// config that applies; keep it in step with the same rule in the root
// vite.config.ts, which `vp check` and a bare `vp lint` use.
const headlessUiImports = {
  patterns: [
    {
      group: ['@base-ui/**'],
      message:
        'Only src/components/ui may import Base UI. Use the wrapper from @/components/ui instead, or add one there.',
    },
  ],
};

// Routes are thin assemblers (app/docs/03-patterns/routes-as-assemblers.md): a
// route file loads data and renders a feature, it does not own mutations or UI
// state. Those two are the documented "never in a route" items that an import
// can express; the rest (business logic, data shaping, detailed JSX) is for
// review. Kept in step with the same rule in the root vite.config.ts.
const routeMutationImport = {
  name: '@tanstack/react-query',
  importNames: ['useMutation'],
  message:
    'Routes only assemble features: put the mutation in a hook under src/features/<name>.',
};
const routeUiStateImport = {
  name: 'react',
  importNames: ['useState', 'useReducer'],
  message:
    'Routes only assemble features: keep UI state in the feature component. Only src/routes/-components (the app shell) may hold local state.',
};

// `@edition` is resolved per edition of the console (console-edition.mts).
// Shared code reads the places of the edition from `@/lib/edition`, which
// `check:architecture` keeps to features and routes: the alias itself is
// imported there only.
const editionImport = {
  name: '@edition',
  message:
    'Read the places of the edition from @/lib/edition: only src/lib/edition/index.ts imports @edition.',
};
// `@edition-locales` is the text of the edition (console-edition.mts), which
// src/lib/i18n/resources.ts merges into the console's at start: every other
// file translates with t().
const editionLocalesImport = {
  name: '@edition-locales',
  message:
    'Translate with t(): only src/lib/i18n/resources.ts imports @edition-locales.',
};

const dirname =
  typeof __dirname !== 'undefined'
    ? __dirname
    : path.dirname(fileURLToPath(import.meta.url));

const consoleEdition = consoleInputs(dirname);

const staticCheckIgnorePatterns = [
  'out/**',
  '.vercel/**',
  'dist/**',
  'worker-configuration.d.ts',
  'public/**',
  '**/*.stories.ts',
  '**/*.stories.tsx',
  '**/*.test.ts',
  '**/*.test.tsx',
  '**/routeTree.gen.ts',
  '**/src/api-client/**',
  '**/src/components/ui/**',
  '**/src/styles.css',
  'src/components/ui/**',
  'src/api-client/**',
  '**/stories/**',
  'src/styles.css',
];

const staticFmtIgnorePatterns = [
  ...staticCheckIgnorePatterns,
  '**/*.queries.ts',
];

// Serves <dev dir>/tokens.json as a virtual ESM module in dev mode.
// In production and tests it resolves to an empty array: no local credentials.
//
// <dev dir> is KAITEN_DEV_DIR when set, ../dev (this app's own sibling
// directory) otherwise. The override matters when this app runs against
// another stack than this repo's own: that stack's compose writes tokens to
// its own dev/ directory, not this repo's -- without KAITEN_DEV_DIR, this
// plugin would silently read whichever stack was seeded here most recently
// instead of the one actually running.
function devTokensPlugin() {
  const virtualId = 'virtual:dev-tokens';
  const resolvedId = '\0' + virtualId;

  return {
    name: 'dev-tokens',
    resolveId(id: string) {
      if (id === virtualId) return resolvedId;
    },
    load(id: string) {
      if (id !== resolvedId) return;
      if (['production', 'test'].includes(process.env.NODE_ENV ?? ''))
        return 'export default []';
      try {
        const devDir = process.env.KAITEN_DEV_DIR ?? resolve(dirname, '../dev');
        const tokensPath = resolve(devDir, 'tokens.json');
        return `export default ${readFileSync(tokensPath, 'utf-8')}`;
      } catch {
        return 'export default []';
      }
    },
  };
}

// Serves the installed Tailwind's theme.css as a string. A `?raw` import would
// do the same in dev, but resolves to an empty string under vitest — this
// virtual module works in every mode the app builds in, and keeps the palette
// pinned to whatever tailwindcss version is actually installed.
function tailwindThemePlugin() {
  const virtualId = 'virtual:tailwind-theme-css';
  const resolvedId = '\0' + virtualId;

  return {
    name: 'tailwind-theme-css',
    resolveId(id: string) {
      if (id === virtualId) return resolvedId;
    },
    load(id: string) {
      if (id !== resolvedId) return;
      const themePath = require.resolve('tailwindcss/theme.css');
      return `export default ${JSON.stringify(readFileSync(themePath, 'utf-8'))}`;
    },
  };
}

// More info at: https://storybook.js.org/docs/next/writing-tests/integrations/vitest-addon
export default defineConfig({
  fmt: {
    ignorePatterns: staticFmtIgnorePatterns,
    printWidth: 80,
    singleQuote: true,
    tabWidth: 2,
    useTabs: false,
  },
  lint: {
    categories: {
      correctness: 'error',
    },
    ignorePatterns: staticCheckIgnorePatterns,
    options: {
      typeAware: true,
      typeCheck: true,
    },
    plugins: ['typescript', 'react', 'unicorn', 'oxc'],
    rules: {
      // File names are kebab-case. Directories are not checked, and a leading
      // `_` is ignored by the rule, which is what TanStack's `__root.tsx` needs.
      // `$param` route files (routes/**/$connectorId.tsx) follow the router's
      // dynamic-segment naming, which cannot be kebab-cased, hence the ignore.
      'unicorn/filename-case': [
        'error',
        { case: 'kebabCase', ignore: ['^\\$'] },
      ],
      'no-restricted-imports': [
        'error',
        { ...headlessUiImports, paths: [editionImport, editionLocalesImport] },
      ],
      'no-unused-expressions': 'off',
      'no-unused-vars': 'off',
      'no-template-curly-in-string': 'off',
      'react/no-danger': 'off',
      'react/exhaustive-deps': 'off',
      'react/react-in-jsx-scope': 'off',
      'typescript/no-base-to-string': 'off',
      'typescript/no-explicit-any': 'off',
      'typescript/no-floating-promises': 'off',
      'typescript/no-meaningless-void-operator': 'off',
      'typescript/no-non-null-assertion': 'off',
      'typescript/no-redundant-type-constituents': 'off',
      'typescript/unbound-method': 'off',
    },
    overrides: [
      {
        files: ['src/components/ui/**'],
        rules: { 'no-restricted-imports': 'off' },
      },
      {
        // The Cloud edition's routes (app/ee/routes) are routes like any other.
        files: ['src/routes/**', 'ee/routes/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              ...headlessUiImports,
              paths: [
                routeMutationImport,
                routeUiStateImport,
                editionImport,
                editionLocalesImport,
              ],
            },
          ],
        },
      },
      {
        // The app shell (side nav, breadcrumbs) lives in routes/-components and
        // keeps local state; mutations stay out of it like everywhere else.
        files: ['src/routes/-components/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              ...headlessUiImports,
              paths: [
                routeMutationImport,
                editionImport,
                editionLocalesImport,
              ],
            },
          ],
        },
      },
      {
        files: ['src/lib/edition/index.ts'],
        rules: {
          'no-restricted-imports': [
            'error',
            { ...headlessUiImports, paths: [editionLocalesImport] },
          ],
        },
      },
      {
        files: ['src/lib/i18n/resources.ts'],
        rules: {
          'no-restricted-imports': [
            'error',
            { ...headlessUiImports, paths: [editionImport] },
          ],
        },
      },
    ],
    settings: {
      react: {
        version: '19.2.0',
      },
    },
  },
  plugins: [
    !consoleEdition.cloud && {
      name: 'kaiten-ce-source-boundary',
      enforce: 'pre',
      load(id: string) {
        assertCommunityModule(dirname, id);
      },
    },
    devTokensPlugin(),
    tailwindThemePlugin(),
    // Serves /mockServiceWorker.js from the installed msw, to the dev server,
    // Storybook and the Storybook tests, and writes it next to a build, as the
    // copy committed under public/ was: msw 3 no longer refreshes such a copy
    // on install. Worker only: the code that mocks starts its worker itself.
    msw({ mode: 'worker-only' }),
    tanstackRouter(consoleEdition.router),
    viteReact(),
    tailwindcss(),
    // Only run visualizer when explicitly requested: `ANALYZE=true vp build`
    ...(process.env.ANALYZE === 'true'
      ? [
          visualizer({
            open: true,
            gzipSize: true,
            brotliSize: true,
            filename: consoleEdition.cloud
              ? resolve(consoleEdition.outDir, 'stats.html')
              : 'dist/stats.html',
          }),
        ]
      : []),
  ],
  test: {
    globals: true,
    environment: 'jsdom',
    // Once per run, for every project: stops at once when the generated API client
    // is older than its inputs, instead of failing hundreds of tests.
    globalSetup: ['./scripts/vitest-api-client-setup.ts'],
    setupFiles: ['./src/__tests__/setup.ts'],
    testTimeout: 10000,
    // 10 seconds max per test
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.kaiten-cloud/**',
      ...(consoleEdition.cloud ? [] : ['ee/**']),
      '**/api-client/**',
      '**/routeTree.gen.ts',
      '**/e2e/**', // Exclude E2E tests from unit tests
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'json-summary', 'html'],
      // Every source file counts, loaded by a test or not: without `include`
      // the report only lists the files a test imports, and a file no test
      // reaches would not lower the percentages.
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        '**/node_modules/**',
        '**/dist/**',
        '**/api-client/**',
        '**/routeTree.gen.ts',
        '**/e2e/**',
        '**/__tests__/**',
        '**/src/components/ui/**', // Exclude shadcn/ui components (external library)
        '**/routes/**', // Exclude route forms (tested via Storybook + Playwright)
        '**/*.stories.tsx', // Exclude stories files themselves
      ],
    },
    projects: [
      // Unit tests project
      {
        extends: true,
        test: {
          name: 'unit',
          // Applied before setup imports (including @/env in msw-setup), and
          // independent of shell exports and .env.local. Mode-specific tests
          // opt in with vi.stubEnv and resetModules, never a local credential.
          env: {
            RTL_SKIP_AUTO_CLEANUP: 'true',
            VITE_API_URL: 'http://api.test/api',
            VITE_CLERK_PUBLISHABLE_KEY: '',
            VITE_KAITEN_PLATFORM_API_URL: '',
            VITE_KAITEN_PLATFORM_FLAGS_TOKEN: '',
            VITE_LOCAL_AUTH: 'false',
            VITE_E2E_BYPASS_AUTH: 'false',
            VITE_E2E_MSW: 'false',
            VITE_MOCK_API: 'false',
            VITE_MOCK_NOTIFICATIONS: 'false',
          },
          sequence: { setupFiles: 'list' },
          include: [
            'src/**/*.test.{ts,tsx}',
            'scripts/**/*.test.ts',
            ...(consoleEdition.cloud ? ['ee/**/*.test.{ts,tsx}'] : []),
          ],
          // After the shared setup: the Node mock server, which the browser
          // project cannot load.
          setupFiles: ['./src/__tests__/msw-setup.ts'],
        },
      },
      // Storybook tests project
      {
        extends: true,
        plugins: [
          // The plugin will run tests for the stories defined in your Storybook config
          // See options at: https://storybook.js.org/docs/next/writing-tests/integrations/vitest-addon#storybooktest
          // Cast: the addon types its plugins against stock vite, and tsgo
          // (TS7) blows its comparison depth against vite-plus-core 0.2.5's
          // PluginOption union.
          storybookTest({
            configDir: path.join(dirname, '.storybook'),
          }) as unknown as import('vite-plus').PluginOption,
        ],
        test: {
          name: 'storybook',
          // The story files that scripts/storybook-test-exclude.ts leaves out of the
          // runner (none today). The addon-vitest plugin merges this with its own
          // defaults.
          exclude: [
            '**/node_modules/**',
            '**/dist/**',
            ...storybookTestExclude,
          ],
          // Reuse one browser context across story files instead of a fresh
          // iframe per file. The per-file iframe churn is what intermittently
          // throws "Cannot connect to the iframe" on CI under load (the error
          // persists even with a warm optimizer cache, so it's a connection
          // issue, not the dep-optimizer reload). Storybook's vitest-addon docs
          // recommend isolate:false for exactly this.
          isolate: false,
          browser: {
            enabled: true,
            headless: true,
            // Storybook sizes each story to 1200x900 through the deprecated
            // `@vitest/browser/context` import, which Vitest 5 no longer serves, and
            // addon-vitest 10.6 swallows the failure: stories fell back to Vitest's
            // 414x896 and rendered their mobile layouts. Same size, set here. Drop it
            // once @storybook/addon-vitest supports Vitest 5 (storybookjs/storybook#36221).
            viewport: { width: 1200, height: 900 },
            provider: playwright(),
            instances: [
              {
                browser: 'chromium',
              },
            ],
          },
          setupFiles: ['.storybook/vitest.setup.ts'],
        },
      },
    ],
  },
  ...(consoleEdition.cloud
    ? {
        cacheDir: consoleEdition.cacheDir,
      }
    : {}),
  ...(!consoleEdition.cloud
    ? {
        // These files are not build inputs and must not be served by CE dev
        // from a mixed checkout, either by direct URL or through /@fs/.
        server: {
          fs: {
            deny: [
              // Keep Vite's default sensitive-file exclusions as well.
              '.env',
              '.env.*',
              '*.{crt,pem,key,p12,pfx,cer,der}',
              '.npmrc',
              '.yarnrc.yml',
              '**/.git/**',
              '**/ee/**',
              '**/.kaiten-cloud/**',
            ],
          },
        },
      }
    : {}),
  resolve: {
    alias: {
      '@route-tree': consoleEdition.routeTree,
      // The edition's own text: see src/lib/i18n/resources.ts. Before
      // `@edition`, and not `@edition/locales`, which `@edition` would match.
      '@edition-locales': consoleEdition.locales,
      // What the edition adds to the shared screens: see src/lib/edition.
      '@edition': consoleEdition.edition,
      '@': resolve(dirname, './src'),
    },
  },
  optimizeDeps: {
    // Pre-bundle the two monaco entry points code-editor.tsx actually
    // imports. optimizeDeps only affects the dev server (prod tree-shaking
    // happens in rolldown regardless): without this, monaco's ~1100 ESM
    // modules are transformed on demand — every page that mounts a CEL/JSON
    // editor re-fetches them all, which saturates the dev server on 2-core
    // CI runners and times out the e2e app suite.
    include: [
      '@base-ui/react/input',
      '@base-ui/react/menu',
      '@base-ui/react/merge-props',
      '@monaco-editor/react',
      'monaco-editor/editor',
      'monaco-editor/languages/features/json/register',
      'monaco-editor/features/register.all',
      // Imported by the mocks, behind the switches of main.tsx, and by the
      // stories that declare handlers: found late, they make the optimizer
      // reload the E2E pages or the Storybook tests in the middle of a run.
      '@mswjs/interceptors/XMLHttpRequest',
      '@mswjs/interceptors/fetch',
      'msw',
      'msw/browser',
      'msw/experimental',
      'msw/http',
      'recharts',
    ],
  },
  build: {
    ...(consoleEdition.cloud ? { outDir: consoleEdition.outDir } : {}),
    rollupOptions: {
      output: {
        // Manual chunk splitting for better caching
        // Note: lucide-react icons are automatically tree-shaken because
        // all imports use named imports (e.g., import { Icon } from 'lucide-react')
        // rather than wildcard imports (e.g., import * as Icons)
        manualChunks: (id) => {
          // Isolate the runtime config so the entrypoint can target it with
          // envsubst. Its hash covers placeholders, so its URL is stable across
          // builds while its content changes at every start: nginx serves it
          // with no-cache. The name was env-config while nginx cached it as
          // immutable; renaming it gave every browser a URL it had not cached.
          if (id.includes('/src/env')) {
            return 'runtime-config';
          }
          // monaco-editor is only reachable through dynamic import() in
          // code-editor.tsx; returning undefined (instead of a chunk name or
          // falling through to the vendor catch-all) lets default chunking
          // keep it in a lazy chunk. Forcing a manual 'monaco' chunk made
          // rolldown park vite's preload-helper — a virtual module that
          // manualChunks cannot reassign — inside it, which turned the
          // 3.7 MB editor bundle into a static dependency of the entrypoint.
          if (id.includes('monaco-editor')) {
            return undefined;
          }
          // React core — regex anchored on the package name so that packages
          // like @clerk/react or lucide-react are NOT included.
          // Works with pnpm virtual store paths:
          //   …/.pnpm/react@19.x/node_modules/react/index.js  ✓
          //   …/.pnpm/@clerk+react@…/node_modules/@clerk/react/ ✗
          if (
            /node_modules\/(react|react-dom|react-is|scheduler)([\/.]|$)/.test(
              id,
            )
          ) {
            return 'react-vendor';
          }
          // Clerk auth libraries — large, change independently from React
          if (id.includes('/@clerk/') || id.includes('/node_modules/@clerk/')) {
            return 'clerk';
          }
          // TanStack libraries (router, query, table, form)
          if (id.includes('@tanstack')) {
            return 'tanstack';
          }
          // Base UI primitives
          if (id.includes('@base-ui')) {
            return 'base-ui';
          }
          // Chart libraries
          if (id.includes('recharts') || id.includes('d3-')) {
            return 'charts';
          }
          // CodeMirror (JsonField's editor) is only reachable through
          // React.lazy boundaries (hooks/form.ts); a dedicated chunk keeps
          // its ~700 kB out of the eager vendor bundle.
          if (
            /node_modules\/(@codemirror|@lezer|@uiw|codemirror|crelt|style-mod|w3c-keyname)\//.test(
              id,
            )
          ) {
            return 'codemirror';
          }
          // ajv (JSON Schema validation for metadata fields) and the cel-js
          // parser stack are only used by feature code, not the app shell.
          if (
            /node_modules\/(ajv|ajv-formats|fast-uri|json-schema-traverse)\//.test(
              id,
            )
          ) {
            return 'ajv';
          }
          if (/node_modules\/(cel-js|chevrotain|@chevrotain)\//.test(id)) {
            return 'cel';
          }
          // Kaiten's own React SDK is only reachable through the lazy Plan &
          // usage route (features/settings/plan). Left to default chunking, as
          // monaco is above, it stays in that route's chunk instead of adding
          // its weight to the eager vendor bundle every page loads.
          if (
            /node_modules\/@kaitencloud\/(client|react|react-ui)\//.test(id)
          ) {
            return undefined;
          }
          // driver.js is only reachable when a guided tour starts
          // (features/guided-tours): it stays in that lazy chunk.
          if (id.includes('/node_modules/driver.js/')) {
            return undefined;
          }
          // Other vendor libraries
          if (id.includes('node_modules')) {
            return 'vendor';
          }
        },
      },
    },
    // Raised: react-vendor is legitimately large; warn above 1500 kB instead.
    chunkSizeWarningLimit: 1500,
  },
});
