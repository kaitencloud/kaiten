import { http, HttpResponse } from 'msw/http';
import { describe, expect, it, vi } from 'vite-plus/test';
import { server } from './msw-server';
import type { Step } from '../../e2e/app/_support/shared-scenarios/format';
import { playStep } from './shared-scenarios/play';
import { compileWorld } from './shared-scenarios/world';

// How a step is played, and what a deviation holds the mock to: the parts of the
// runner that no scenario of api/tests/scenarios exercises while it declares
// none.

const API = 'http://api.test/api';

const refusal = (status: number, code: string) =>
  HttpResponse.json({ code, errors: [] }, { status });

const clock = () => {
  let at = new Date('2026-06-15T12:00:00Z').getTime();
  return {
    advance: vi.fn((seconds: number) => {
      at += seconds * 1000;
    }),
    now: () => new Date(at),
  };
};

const step = (overrides: Partial<Step> = {}): Step => ({
  call: 'POST /x',
  expect: { code: 'Test.Conflict', status: 409 },
  ...overrides,
});

const deviation = {
  expect: { code: 'Test.Invalid', status: 422 },
  reason: 'The mock validates first.',
  side: 'mock' as const,
};

describe('playing a step against the mock', () => {
  it('is quiet when the mock answers what the step expects', async () => {
    server.use(http.post(`${API}/x`, () => refusal(409, 'Test.Conflict')));

    expect(await playStep(step(), {}, clock())).toEqual([]);
  });

  it('says how the answer differs from what the step expects', async () => {
    server.use(http.post(`${API}/x`, () => refusal(409, 'Test.Other')));

    const diffs = await playStep(step(), {}, clock());

    expect(diffs).toHaveLength(1);
    expect(diffs[0]).toContain('code is Test.Other, expected Test.Conflict');
  });

  it('holds the mock to the deviation instead of the expectation', async () => {
    server.use(http.post(`${API}/x`, () => refusal(422, 'Test.Invalid')));

    expect(
      await playStep(step({ deviations: [deviation] }), {}, clock()),
    ).toEqual([]);
  });

  it('fails when the mock answers neither the deviation nor the API', async () => {
    server.use(http.post(`${API}/x`, () => refusal(404, 'Test.Gone')));

    const diffs = await playStep(step({ deviations: [deviation] }), {}, clock());

    expect(diffs).toHaveLength(1);
    expect(diffs[0]).toContain('answered 404, expected 422');
  });

  it('tells to delete a deviation once the mock answers as the API does', async () => {
    server.use(http.post(`${API}/x`, () => refusal(409, 'Test.Conflict')));

    const diffs = await playStep(step({ deviations: [deviation] }), {}, clock());

    expect(diffs).toHaveLength(1);
    expect(diffs[0]).toContain('delete the deviation');
    expect(diffs[0]).toContain(deviation.reason);
  });

  it('advances the clock before the call, and only then', async () => {
    const time = clock();
    const seen: number[] = [];
    server.use(
      http.post(`${API}/x`, () => {
        seen.push(time.advance.mock.calls.length);
        return refusal(409, 'Test.Conflict');
      }),
    );

    await playStep(step({ wait: 5 }), {}, time);
    await playStep(step(), {}, time);

    expect(time.advance).toHaveBeenCalledTimes(1);
    expect(time.advance).toHaveBeenCalledWith(5);
    expect(seen).toEqual([1, 1]);
  });

  it('saves a variable of the answer, and reads it in the next call', async () => {
    const vars: Record<string, string> = {};
    server.use(
      http.post(`${API}/x`, () =>
        HttpResponse.json({ id: 'abc', total: 2900 }, { status: 201 }),
      ),
      http.get(`${API}/x/abc`, () => HttpResponse.json({ ok: true })),
    );

    const first = await playStep(
      step({
        expect: { status: 201 },
        save: { 'x.id': 'id', total: 'total' },
      }),
      vars,
      clock(),
    );
    const second = await playStep(
      { call: 'GET /x/{x.id}', expect: { body: { ok: true }, status: 200 } },
      vars,
      clock(),
    );

    expect(first).toEqual([]);
    expect(second).toEqual([]);
    expect(vars).toEqual({ 'x.id': 'abc', total: '2900' });
  });

  it('refuses a variable that has no value', async () => {
    await expect(
      playStep(step({ call: 'GET /x/{nobody}' }), {}, clock()),
    ).rejects.toThrow('{nobody} has no value');
  });

  it('reads an absent header as an empty one, as the API test does', async () => {
    server.use(http.post(`${API}/x`, () => refusal(409, 'Test.Conflict')));

    expect(
      await playStep(
        step({ expect: { code: 'Test.Conflict', headers: { 'X-Nope': '' }, status: 409 } }),
        {},
        clock(),
      ),
    ).toEqual([]);
  });
});

describe('building the world of a scenario', () => {
  it('names the seed to add for a setup call it does not know', () => {
    expect(() =>
      compileWorld(
        [{ call: 'POST /vouchers', body: {} }],
        () => new Date('2026-06-15T12:00:00Z'),
      ),
    ).toThrow('no seed for the setup step POST /vouchers: add it to compileWorld');
  });
});
