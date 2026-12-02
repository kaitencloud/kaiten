// Unselected Cloud cutover transport. Never installed against a keyless
// server. The authenticated tenant client must bind the credential to its scope
// and cancel at an actor/organization change. No fetch or SDK fallback here.
type Scope = { actorId: string; organizationId: string };
type Target = { webhookId: string; messageId: string };

type PostResend = (request: {
  url: string;
  headers: { 'Idempotency-Key': string };
  cache: 'no-store';
  redirect: 'error';
  signal: AbortSignal;
}) => Promise<{ status: number; body: unknown }>;

type Result =
  | { kind: 'queued' | 'update-required' | 'uncertain' | 'scope-changed' }
  | { kind: 'declined'; code: string };

const prefix = 'ResendWebhookMessage.';
const knownDeclines = new Map<string, number>([
  [prefix + 'WebhookNotFound', 404],
  [prefix + 'MessageNotFound', 404],
  [prefix + 'NotDelivered', 404],
  [prefix + 'PayloadUnavailable', 409],
  [prefix + 'Refused', 409],
  [prefix + 'NotAuthorized', 403],
  ['Webhooks.NotEntitled', 403],
]);

// Call once per explicit operator action after the split transition is
// certified. Repeated submit calls observe the same attempt, never make a
// second POST. Nothing persists beyond the attempt, and creating a fresh
// attempt after an uncertain result must not be offered by the UI.
export function prepareResendAttempt(
  post: PostResend,
  currentScope: () => Scope | undefined,
  target: Target,
  newKey: () => string = () => globalThis.crypto.randomUUID(),
) {
  const current = currentScope();
  const { webhookId, messageId } = target;
  if (!current?.actorId || !current.organizationId) throw new Error('No active tenant session');
  if (!identifier(webhookId) || !identifier(messageId) || !messageId.startsWith('msg_')) {
    throw new Error('Invalid webhook delivery');
  }
  const { actorId, organizationId } = current;
  const key = newKey();
  if (key.length !== 36 || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(key) ||
    key === '00000000-0000-0000-0000-000000000000') throw new Error('Invalid resend request key');

  function active(signal: AbortSignal) {
    const scope = currentScope();
    return !signal.aborted && scope?.actorId === actorId && scope.organizationId === organizationId;
  }

  async function submit(signal: AbortSignal): Promise<Result> {
    if (!active(signal)) return { kind: 'scope-changed' };
    try {
      const { status, body } = await post({
        // The validated identifiers consist only of path-segment characters.
        url: '/webhooks/' + webhookId + '/messages/' + messageId + '/resend',
        headers: { 'Idempotency-Key': key },
        signal,
        cache: 'no-store',
        redirect: 'error',
      });
      if (!active(signal)) return { kind: 'uncertain' };
      if (record(body)) {
        if (status === 202 && body.webhookId === webhookId && body.messageId === messageId) {
          return { kind: 'queued' };
        }
        if (typeof body.code === 'string') {
          if (status === 409 && body.code === prefix + 'UpdateRequired') return { kind: 'update-required' };
          if (knownDeclines.get(body.code) === status) return { kind: 'declined', code: body.code };
        }
      }
    } catch {
      // Lost reply or cancel after dispatch: the provider may have accepted.
    }
    return { kind: 'uncertain' };
  }

  let sent: Promise<Result> | undefined;
  return async (signal: AbortSignal): Promise<Result> => {
    if (!active(signal)) return { kind: 'scope-changed' };
    sent ??= Promise.resolve().then(() => submit(signal));
    const result = await sent;
    return active(signal) ? result : { kind: 'scope-changed' };
  };
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function identifier(value: string) {
  return value.length <= 128 && /^[A-Za-z0-9]/.test(value) && !/[^A-Za-z0-9_.:-]/.test(value);
}
