import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareResendAttempt } from './resend.api.ts';

const scope = { actorId: 'actor-fixture', organizationId: 'org-fixture' };
const target = { webhookId: 'owned:uid', messageId: 'msg_fixture' };
const key = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const freshSignal = () => new AbortController().signal;

test('one scoped POST and one stable key for repeated/concurrent submit', async () => {
  let calls = 0, keys = 0;
  const signal = freshSignal();
  const send = prepareResendAttempt(async (req) => {
    calls++;
    assert.deepEqual(req, {
      url: '/webhooks/owned:uid/messages/msg_fixture/resend',
      headers: { 'Idempotency-Key': key },
      signal,
      cache: 'no-store',
      redirect: 'error',
    });
    return { status: 202, body: target };
  }, () => scope, target, () => { keys++; return key; });
  assert.deepEqual(await Promise.all([send(signal), send(signal)]), [{ kind: 'queued' }, { kind: 'queued' }]);
  assert.deepEqual(await send(signal), { kind: 'queued' });
  assert.equal(calls, 1);
  assert.equal(keys, 1);
});

test('transport loss and unverifiable replies do not allow another POST', async () => {
  for (const answer of [
    new Error('private response data'),
    { status: 202, body: { ...target, messageId: 'msg_other' } },
    { status: 409, body: { code: 'ResendWebhookMessage.Indeterminate' } },
    { status: 503, body: { code: 'ResendWebhookMessage.Unavailable' } },
    { status: 404, body: { code: 'Generic.NotFound' } },
  ]) {
    let calls = 0;
    const send = prepareResendAttempt(async () => {
      calls++;
      if (answer instanceof Error) throw answer;
      return answer;
    }, () => scope, target, () => key);
    assert.deepEqual(await send(freshSignal()), { kind: 'uncertain' });
    assert.deepEqual(await send(freshSignal()), { kind: 'uncertain' });
    assert.equal(calls, 1);
  }
});

test('scope changes never expose or repeat the old outcome', async () => {
  let current = scope;
  let calls = 0;
  const send = prepareResendAttempt(async () => {
    calls++;
    current = { ...scope, organizationId: 'org-other' };
    return { status: 202, body: target };
  }, () => current, target, () => key);
  current = { ...scope, actorId: 'new-actor' };
  assert.deepEqual(await send(freshSignal()), { kind: 'scope-changed' });
  assert.equal(calls, 0);
  current = scope;
  assert.deepEqual(await send(freshSignal()), { kind: 'scope-changed' });
  assert.deepEqual(await send(freshSignal()), { kind: 'scope-changed' });
  assert.equal(calls, 1);
});

test('canceling after dispatch preserves uncertainty without another POST', async () => {
  const controller = new AbortController();
  let calls = 0;
  const send = prepareResendAttempt(async () => {
    calls++;
    controller.abort();
    return { status: 202, body: target };
  }, () => scope, target, () => key);
  assert.deepEqual(await send(controller.signal), { kind: 'scope-changed' });
  assert.deepEqual(await send(freshSignal()), { kind: 'uncertain' });
  assert.equal(calls, 1);
});

test('separates explicit update-required and endpoint refusal; rejects non-delivery targets', async () => {
  const update = prepareResendAttempt(async () => ({ status: 409, body: { code: 'ResendWebhookMessage.UpdateRequired' } }),
    () => scope, target, () => key);
  assert.deepEqual(await update(freshSignal()), { kind: 'update-required' });
  const noDelivery = prepareResendAttempt(async () => ({ status: 404, body: { code: 'ResendWebhookMessage.NotDelivered' } }),
    () => scope, target, () => key);
  assert.deepEqual(await noDelivery(freshSignal()), { kind: 'declined', code: 'ResendWebhookMessage.NotDelivered' });
  assert.throws(() => prepareResendAttempt(async () => { throw Error('must not post'); }, () => scope,
    { ...target, messageId: 'evt_fixture' }, () => key), /Invalid webhook delivery/);
});
