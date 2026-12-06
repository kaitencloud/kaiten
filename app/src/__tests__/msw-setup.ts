import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  onTestFinished,
} from 'vite-plus/test';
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

// Every request goes to Mock Service Worker. One that no test declared never
// reaches the network: its frame errors, and the component that sent it gets an
// error response (a 500 whose body names the request). That component usually
// catches it and shows its own error state, so the request is also kept, and the
// test that sent it fails once it is over: a test declares every answer its
// component needs.
//
// A function given to `onUnhandledFrame` only prints through `defaults.error()`
// and lets the frame go through to the real network: the frame errors when the
// function throws (or rejects), which this one always does, during a test and
// after it. Nothing is let through, not even a request for a common asset (an
// image, a stylesheet): MSW's own `'error'` strategy ignores those, this one
// treats them as failures like any other, as no unit test fetches one.
//
// Only a request that goes out while the test runs fails the test. One that goes
// out once the test is over (a read the component had queued, which the test did
// not wait for) errors all the same, the handlers being dropped, and no assertion
// of the test can depend on its answer.
const unhandledRequests: string[] = [];
let testIsRunning = false;
beforeAll(() =>
  server.listen({
    onUnhandledFrame: async ({ frame, defaults }) => {
      // Asked before the wait: it is the moment the request went out that counts.
      const duringTest = testIsRunning;
      const message = await frame.getUnhandledMessage();
      if (duringTest) {
        unhandledRequests.push(message);
      }
      // Typed as returning nothing, it returns the promise of the printing.
      await Promise.resolve(defaults.error());
      throw new Error(`No request handler: ${message}`);
    },
  }),
);

// The refusals a test mocks must carry a problem code, and the status, that the
// API answers: see ../e2e/msw/problem-code-check.ts. The test that sent a wrong
// one fails.
const problemCodes = createProblemCodeRecorder();
beforeAll(() => {
  server.events.on('response:mocked', ({ request, response }) =>
    problemCodes.record(request, response),
  );
});

beforeEach(() => {
  unhandledRequests.length = 0;
  testIsRunning = true;
  // Both checks run once every `afterEach` has: the cleanup of Testing Library's
  // among them. A hook that throws stops the ones after it, and the next test
  // would start on the page of this one.
  onTestFinished(async () => {
    const messages: string[] = [];
    const unhandled = unhandledRequests.splice(0);
    if (unhandled.length > 0) {
      messages.push(
        [
          'A request had no handler: declare what the API answers with server.use(...).',
          ...unhandled,
        ].join('\n\n'),
      );
    }
    const violations = await problemCodes.take();
    if (violations.length > 0) {
      messages.push(describeProblemCodeViolations(violations));
    }
    if (messages.length > 0) {
      throw new Error(messages.join('\n\n'));
    }
  });
});
afterEach(() => {
  testIsRunning = false;
  server.resetHandlers();
});
afterAll(() => server.close());
