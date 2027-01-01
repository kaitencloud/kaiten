import { client } from '@/api-client/client.gen';

// The two operations of a customer's demo organization are Cloud edition routes
// (api/ee/internal/saas/modules/demo/demoactivation): the public OpenAPI does
// not describe them, so the generated client has no function for them. They go
// through the shared client all the same, for its base URL, its bearer token and
// its ApiError.

const url = '/demo/activation';

export type DemoActivation = {
  /**
   * `unavailable`: this organization cannot ask for one, being a demo itself.
   * `creating`: it was asked for, and is not there yet.
   */
  state: 'unavailable' | 'none' | 'creating' | 'ready';
  /** The demo organization's name, once it was asked for. */
  name?: string;
  /** It is on another Kaiten deployment, out of this console's reach. */
  elsewhere?: boolean;
};

export async function getDemoActivation(signal?: AbortSignal) {
  const response = await client.get<{ 200: DemoActivation }, unknown, true>({
    url,
    signal,
    throwOnError: true,
  });

  return response.data;
}

/** Asks for it, once per customer: asking again answers the one there is. */
export async function createDemoActivation() {
  const response = await client.post<{ 202: DemoActivation }, unknown, true>({
    url,
    throwOnError: true,
  });

  return response.data;
}
