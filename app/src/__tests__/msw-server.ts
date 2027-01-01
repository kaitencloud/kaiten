import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { handleGetBillingCapabilities } from '@/api-client/msw.gen';
import { billingCapabilitiesProfiles } from '../../e2e/app/_support/model/billing-capabilities';
import { emptyBillingDocuments } from '../../e2e/app/_support/model/graphql-operations';
import { dashboardSummaryRefusal } from '../e2e/msw/dashboard-summary-refusal';
import { emptyFeatureLinkReads } from '../e2e/msw/feature-link-fallbacks';
import { graphqlOperationHandler } from '../e2e/msw/handler-factory';

/**
 * The network of the unit tests. It answers nothing by default but the billing
 * capabilities, which the app shell reads on every page and which are off
 * (a test that wants billing on declares its own answer), the dashboard summary,
 * which a session without the scopes it needs is refused (a test that reads the
 * standing declares its own answer), and the two documents
 * the lists read once billing is on, with a page with nothing in it
 * (`emptyBillingDocuments`), and the reads of a Feature's links (what a Feature is linked to, the
 * Features linked to a flag, an entitlement or a Release), with nothing linked: a page that shows
 * them declares its own answer to show something else. A request that no
 * handler answers is never sent on: it gets an error response and an `[MSW]`
 * error, and fails the test that sent it (`msw-setup.ts` errors every unhandled
 * frame), so no test ever reaches a real API.
 *
 * A test declares what the API answers with `server.use(...)`, through the
 * handlers generated per operation in `@/api-client/msw.gen` when the endpoint
 * is in the OpenAPI contract, and `http` from `msw/http` otherwise (GraphQL).
 * `msw-setup.ts` drops them after each test.
 */
export const server = setupServer(
  http.get('*/ai/capabilities', () =>
    HttpResponse.json(
      { enabled: false },
      { headers: { 'Cache-Control': 'no-store' } },
    ),
  ),
  handleGetBillingCapabilities({
    body: billingCapabilitiesProfiles.disabled(),
  }),
  dashboardSummaryRefusal(),
  graphqlOperationHandler(emptyBillingDocuments),
  ...emptyFeatureLinkReads(),
);
