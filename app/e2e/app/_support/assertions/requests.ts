import type { Locator, Page } from '@playwright/test';

export type RecordedWrite = {
  /** The JSON body the page sent; `null` when the request had none. */
  body: unknown;
  method: string;
  /** The path of the request, without its query: `/api/licenses/pro-v4/prices`. */
  pathname: string;
  /**
   * The query of the request, as the page sent it: `?status=PAID&limit=50`. It is left
   * out when the request has none, so a spec that compares a write whole is not
   * asked to say that it had none.
   */
  search?: string;
};

/**
 * Records, from now on, every write the page sends to a path that matches, with
 * the body it carried. A spec reads the list once the call has answered: what the
 * page sent is what the API would have been given, which a screen alone does not
 * show (an amount typed as `49.00` goes out as `4900`). Given `['GET']` it records
 * the reads instead, with the query they carried, which is what a list sends the
 * API for its filters.
 */
export function recordWrites(
  page: Page,
  pathname: RegExp,
  methods: readonly string[] = ['POST', 'PUT', 'PATCH', 'DELETE'],
): RecordedWrite[] {
  const writes: RecordedWrite[] = [];

  page.on('request', (request) => {
    const { pathname: path, search } = new URL(request.url());
    if (!methods.includes(request.method()) || !pathname.test(path)) {
      return;
    }
    writes.push({
      body: request.postData() === null ? null : request.postDataJSON(),
      method: request.method(),
      pathname: path,
      ...(search === '' ? {} : { search }),
    });
  });

  return writes;
}

/** A GraphQL request the page sent: which document, with the variables it took. */
export type RecordedGraphQL = {
  operationName: string;
  variables: Record<string, unknown> | undefined;
};

/**
 * Records, from now on, every GraphQL request the page sends, by the name of the
 * document and the variables it took. The console sends the document and not its
 * name, so the name is read out of it. A spec that asserts which documents a screen
 * sends, and how many, reads it once the screen has settled: a list that asks for
 * billing apart from its instances is two requests per page, and a session that may
 * not read billing sends only the first.
 */
export function recordGraphQL(page: Page): RecordedGraphQL[] {
  const requests: RecordedGraphQL[] = [];

  page.on('request', (request) => {
    if (
      request.method() !== 'POST' ||
      !new URL(request.url()).pathname.endsWith('/api/graphql')
    ) {
      return;
    }
    const body = request.postDataJSON() as {
      query?: string;
      variables?: Record<string, unknown>;
    };
    requests.push({
      operationName:
        body.query?.match(/\b(?:query|mutation)\s+([A-Za-z0-9_]+)/)?.[1] ?? '',
      variables: body.variables,
    });
  });

  return requests;
}

/**
 * Holds back every request that matches until `ms` have passed, in the page, so
 * that a spec can look at the screen while the API has not answered. The mocks
 * answer at once, which hides everything that happens in between: a row removed
 * from a list before its delete is confirmed, a button that must not send twice.
 * It wraps `fetch` before the page's own scripts run, so it is installed before
 * `goto`.
 */
export async function delayRequests(
  page: Page,
  {
    methods = ['POST', 'PUT', 'PATCH', 'DELETE'],
    ms,
    pathname,
  }: { methods?: readonly string[]; ms: number; pathname: RegExp },
) {
  await page.addInitScript(
    ({ allowed, delay, source }) => {
      const original = window.fetch.bind(window);
      const pattern = new RegExp(source);

      window.fetch = async (input, init) => {
        const request = input instanceof Request ? input : undefined;
        const url = request?.url ?? String(input);
        const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();

        if (
          allowed.includes(method) &&
          pattern.test(new URL(url, location.href).pathname)
        ) {
          await new Promise((resolve) => setTimeout(resolve, delay));
        }

        return original(input, init);
      };
    },
    { allowed: [...methods], delay: ms, source: pathname.source },
  );
}

let holds = 0;

/**
 * Holds back every request that matches until `release` is called, in the page, so that a spec
 * can do what it has to while the API has not answered, and let it answer when it chooses, where
 * `delayRequests` lets it answer after a time. `reached` counts the requests that came to the
 * hold in the document that is open. It wraps `fetch` before the page's own scripts run, as
 * `delayRequests` does, so it is installed before the navigation that loads the document, a
 * `reload` being one: the document that is open when it is installed is not held.
 */
export async function holdRequests(
  page: Page,
  {
    methods = ['POST', 'PUT', 'PATCH', 'DELETE'],
    pathname,
  }: { methods?: readonly string[]; pathname: RegExp },
) {
  holds += 1;
  const name = `heldRequests${holds}`;

  await page.addInitScript(
    ({ allowed, key, source }) => {
      const original = window.fetch.bind(window);
      const pattern = new RegExp(source);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const hold = { reached: 0, release };
      (window as unknown as Record<string, typeof hold>)[key] = hold;

      window.fetch = async (input, init) => {
        const request = input instanceof Request ? input : undefined;
        const url = request?.url ?? String(input);
        const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();

        if (
          allowed.includes(method) &&
          pattern.test(new URL(url, location.href).pathname)
        ) {
          hold.reached += 1;
          await gate;
        }

        return original(input, init);
      };
    },
    { allowed: [...methods], key: name, source: pathname.source },
  );

  return {
    reached: () =>
      page.evaluate(
        (key) =>
          (window as unknown as Record<string, { reached: number }>)[key]
            .reached,
        name,
      ),
    release: async () => {
      await page.evaluate((key) => {
        (window as unknown as Record<string, { release: () => void }>)[
          key
        ].release();
      }, name);
    },
  };
}

/**
 * Presses a control twice in the same task, so before the page has painted anything
 * the first press caused. A real `dblclick()` of the browser leaves a task between
 * the two presses, in which the state of a request is already published: this is the
 * worst a fast hand or a trackpad can do, and what a button guarded by its painted
 * `disabled` alone does not survive.
 */
export async function pressTwiceInOneFrame(control: Locator) {
  await control.evaluate((element) => {
    (element as HTMLElement).click();
    (element as HTMLElement).click();
  });
}
