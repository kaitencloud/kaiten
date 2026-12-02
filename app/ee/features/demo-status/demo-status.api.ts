import { client } from '@/api-client/client.gen';
import { decodeDemoStatus } from './demo-status';

export async function readDemoStatus(signal: AbortSignal) {
  // The shared client attaches the current tenant session; the server picks
  // the organization and checks sandbox admission. No tenant ID is sent.
  const { data } = await client.get<{ 200: unknown }, unknown, true>({
    url: '/demo/status',
    cache: 'no-store',
    signal,
    throwOnError: true,
  });
  return decodeDemoStatus(data);
}
