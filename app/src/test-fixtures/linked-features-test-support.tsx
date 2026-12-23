import { HttpResponse } from 'msw';
import type { AnchorHTMLAttributes, ReactNode } from 'react';
import { server } from '@/__tests__/msw-server';
import type { Feature } from '@/api-client';
import { handleListFeatures } from '@/api-client/msw.gen';
import { grantedScopesQueryKey } from '@/lib/granted-scopes';
import {
  createTestClient,
  renderWithClient,
} from '@/test-fixtures/billing-test-support';

/**
 * What the tests of the Features shown on the page of a flag, an entitlement or a release share: a router
 * over plain anchors, the API that lists the Features of an object and records what was asked, and
 * a session whose token carries the scopes a test names.
 */

/** The router a card of linked Features reads: the link to the page of a Feature, and to a dialog. */
export function createFeatureLinkRouterModule() {
  return {
    Link: ({
      children,
      params,
      search: _search,
      to,
      ...props
    }: AnchorHTMLAttributes<HTMLAnchorElement> & {
      params?: Record<string, string>;
      search?: unknown;
      to: string;
    }) => (
      <a
        {...props}
        href={Object.entries(params ?? {}).reduce(
          (path, [name, value]) => path.replace(`$${name}`, value),
          to,
        )}
      >
        {children}
      </a>
    ),
  };
}

/** The requests for the Features of a flag, an entitlement or a release, by their query. */
export type FeatureListReads = Array<Record<string, string>>;

/** Serves `features` as the answer to every list of Features, and records what each asked. */
export function serveLinkedFeatures(features: Feature[]): FeatureListReads {
  const asked: FeatureListReads = [];
  server.use(
    handleListFeatures(({ request }) => {
      asked.push(Object.fromEntries(new URL(request.url).searchParams));

      return HttpResponse.json({ hasMore: false, items: features });
    }),
  );

  return asked;
}

/**
 * Renders under the providers of the console, in a session whose token carries `scopes`, or says
 * nothing of them when `scopes` is left out, which a session is offered every action then.
 */
export function renderWithScopes(ui: ReactNode, scopes?: string[]) {
  const client = createTestClient();
  client.setQueryData(grantedScopesQueryKey, scopes ?? null);

  return renderWithClient(ui, client);
}

/** Lets a request that a component would make go out, so that a test can say none did. */
export const letRequestsGoOut = () =>
  new Promise((resolve) => setTimeout(resolve, 50));
