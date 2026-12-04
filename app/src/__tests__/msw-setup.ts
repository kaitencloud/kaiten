import { afterAll, afterEach, beforeAll } from 'vite-plus/test';
import { client } from '@/api-client/client.gen';
import env from '@/env';
import {
  createProblemCodeRecorder,
  describeProblemCodeViolations,
} from '../e2e/msw/problem-code-check';
import { server } from './msw-server';

// Setup of the `unit` project only (app/vite.config.ts): the `storybook` one
// runs in a browser, where `msw/node` does not load and stories declare their
// own handlers (.storybook/msw.ts).

// The generated client defaults to the relative `/api`, which fetch cannot
// resolve outside a page. It gets the absolute URL the app's own setup gives it
// (`configureApiClient`, `@/lib/api/configure-api-client`), so that a test's
// requests reach the mock server; the interceptors of that setup stay out, for
// the tests that call it.
client.setConfig({ baseUrl: env.API_URL });

// Every request goes to Mock Service Worker. One that no test declared fails
// instead of reaching the network: see msw-server.ts.
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());

// Every refusal a test mocks must carry a problem code, and the status, that the
// API answers: see ../e2e/msw/problem-code-check.ts. The test that sent a wrong
// one fails.
const problemCodes = createProblemCodeRecorder();
beforeAll(() => {
  server.events.on('response:mocked', ({ request, response }) =>
    problemCodes.record(request, response),
  );
});
afterEach(async () => {
  const violations = await problemCodes.take();
  if (violations.length > 0) {
    throw new Error(describeProblemCodeViolations(violations));
  }
});
afterAll(() => server.close());
