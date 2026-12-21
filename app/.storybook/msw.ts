import type { RequestHandler } from 'msw';
import { HttpResponse, http } from 'msw/http';
import { handleGetBillingCapabilities } from '../src/api-client/msw.gen';
import { billingCapabilitiesProfiles } from '../e2e/app/_support/model/billing-capabilities';
import { emptyBillingDocuments } from '../e2e/app/_support/model/graphql-operations';
import { dashboardSummaryRefusal } from '../src/e2e/msw/dashboard-summary-refusal';
import { emptyFeatureLinkReads } from '../src/e2e/msw/feature-link-fallbacks';
import { graphqlOperationHandler } from '../src/e2e/msw/handler-factory';
import {
	createProblemCodeRecorder,
	describeProblemCodeViolations,
} from '../src/e2e/msw/problem-code-check';
import { createPageNetwork } from '../src/e2e/msw/page-network';

/**
 * What a story's API answers: `parameters: { msw: { handlers: [...] } }`, built
 * from the handlers generated per operation (`@/api-client/msw.gen`), or with
 * `graphqlOperationHandler` (`@/e2e/msw/handler-factory`) for GraphQL. A component
 * fetches its data as it does in the app, from whatever the story declares.
 */
export type MswParameters = {
	msw?: { handlers?: RequestHandler[] };
};

// What every story's API answers unless it declares otherwise: the app shell
// reads the billing capabilities, and billing is off by default; the dashboard
// summary, which a session without the scopes it needs is refused; and the two
// documents the lists read once billing is on, with a page with nothing in it; and the reads of
// a Feature's links, with nothing linked.
const defaultHandlers = [
	handleGetBillingCapabilities({ body: billingCapabilitiesProfiles.disabled() }),
	dashboardSummaryRefusal(),
	graphqlOperationHandler(emptyBillingDocuments),
	...emptyFeatureLinkReads(),
];

// Answers last, so only a request to the API that the story declares no
// handler for: a network error, as from an API that is down, and a console
// error that names the request. The story shows its error state rather than
// whatever the Storybook server, or a running stack, would have answered.
const undeclaredApiRequest = http.all('*/api/*', ({ request }) => {
	console.error(
		`[MSW] ${request.method} ${request.url}: the story declares no handler for this request (parameters.msw.handlers).`,
	);
	return HttpResponse.error();
});

// Mock Service Worker in the page, rather than in a service worker. A service
// worker sends every request of the page through a round trip to it, the
// modules the Storybook tests import included, and under that load some of
// those imports failed. In the page, only the requests of the stories' own code
// are seen.
const network = createPageNetwork();
// The refusals the stories mock must carry a problem code, and the status, that the
// API answers (src/e2e/msw/problem-code-check.ts).
const problemCodes = createProblemCodeRecorder();
network.events.on('response:mocked', ({ request, response }) =>
	problemCodes.record(request, response),
);
let enabled: Promise<void> | undefined;

/**
 * Enables the mocked network once, then gives it the handlers of the story
 * about to render, in place of the previous story's. Every request outside the
 * API goes to the network.
 *
 * The handlers are the network's, not the story's: a docs page that renders
 * several stories at once serves all of them with the last one's handlers.
 */
export async function mswLoader({
	parameters,
}: {
	parameters: MswParameters;
}) {
	enabled ??= Promise.resolve(network.enable());
	await enabled;
	// What an earlier story left unread is not this story's.
	await problemCodes.take();
	network.resetHandlers(
		...(parameters.msw?.handlers ?? []),
		...defaultHandlers,
		undeclaredApiRequest,
	);
	return {};
}

/**
 * Fails the story that mocked a refusal the API does not answer: a code it does
 * not know, or a known one with another status. It runs after the story's `play`
 * function, as the preview's `afterEach`.
 */
export async function problemCodeAfterEach() {
	const violations = await problemCodes.take();
	if (violations.length > 0) {
		throw new Error(describeProblemCodeViolations(violations));
	}
}
