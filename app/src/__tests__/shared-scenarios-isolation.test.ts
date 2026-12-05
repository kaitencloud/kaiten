import { resolve } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import {
  compareAnswer,
  parseDocument,
  saveVariables,
  type Answer,
} from '../../e2e/app/_support/shared-scenarios/answer';
import {
  loadScenarios,
  parseScenario,
  scenarioUsesStartAtSoon,
  type Scenario,
} from '../../e2e/app/_support/shared-scenarios/format';
import {
  isolatedCode,
  isolateScenario,
  suffixOf,
} from '../../e2e/stack/scenario-isolation';

// What the stack player does to a scenario before it plays it against a database
// that is never reset, and the answer it reads: the parts of the player that no
// run of the unit suite exercises, because it plays against the mock.

const DIRECTORY =
  process.env.SCENARIOS_DIR ??
  resolve(__dirname, '../../../api/tests/scenarios');

const scenarios = loadScenarios(DIRECTORY);
const bySlug = (name: string) => scenarios.find((s) => s.name === name)!;

const normalized = (code: string) =>
  code.replace(/[^A-Za-z0-9]/g, '').toUpperCase();

type Call = { body?: unknown; call: string };
const creations = (scenario: Scenario, path: RegExp): Call[] =>
  [...scenario.setup, ...scenario.steps].filter((step) => {
    const [method, target] = step.call.split(' ');
    return method === 'POST' && path.test(target);
  });
const field = (step: Call, key: string) =>
  (step.body as Record<string, unknown> | undefined)?.[key];

describe('a scenario renamed for the stack', () => {
  it('is still a scenario the format accepts, and asserts what it asserted', () => {
    for (const scenario of scenarios) {
      const isolated = isolateScenario(scenario, 'run-1');
      const reread = parseScenario(
        JSON.stringify(isolated),
        `${scenario.name}.json`,
      );
      expect(reread.steps.map((s) => s.expect.status)).toEqual(
        scenario.steps.map((s) => s.expect.status),
      );
      expect(reread.steps.map((s) => s.expect.code)).toEqual(
        scenario.steps.map((s) => s.expect.code),
      );
      expect(reread.steps.map((s) => s.expect.headers)).toEqual(
        scenario.steps.map((s) => s.expect.headers),
      );
      expect(reread.steps.map((s) => s.wait)).toEqual(
        scenario.steps.map((s) => s.wait),
      );
      expect(scenarioUsesStartAtSoon(reread)).toBe(
        scenarioUsesStartAtSoon(scenario),
      );
    }
  });

  it('leaves the scenario it was given as it was', () => {
    const before = JSON.stringify(scenarios);
    for (const scenario of scenarios) isolateScenario(scenario, 'run-1');
    expect(JSON.stringify(scenarios)).toBe(before);
  });

  it('shares no name, slug or code with another scenario, or with another run', () => {
    const seen = (run: string) => {
      const into: Record<'codes' | 'names' | 'slugs', string[]> = {
        codes: [],
        names: [],
        slugs: [],
      };
      for (const scenario of scenarios) {
        const isolated = isolateScenario(scenario, run);
        const named = creations(
          isolated,
          /^\/(customers|licenses|entitlements|addons|instances)$/,
        );
        into.names.push(
          ...new Set(named.map((s) => field(s, 'name') as string)),
        );
        into.slugs.push(
          ...new Set(
            named
              .map((s) => field(s, 'slug') as string | undefined)
              .filter((slug): slug is string => slug !== undefined),
          ),
        );
        into.codes.push(
          ...new Set(
            creations(isolated, /^\/vouchers$/)
              .map((s) => field(s, 'code') as string | undefined)
              .filter((code): code is string => code !== undefined)
              .map(normalized),
          ),
        );
      }
      return into;
    };
    const first = seen('run-1');
    const second = seen('run-2');
    for (const kind of ['codes', 'names', 'slugs'] as const) {
      expect(first[kind].length, kind).toBeGreaterThan(0);
      expect(new Set(first[kind]).size, kind).toBe(first[kind].length);
      expect(
        first[kind].filter((value) => second[kind].includes(value)),
        kind,
      ).toEqual([]);
    }
  });

  it('follows a renamed slug into the addresses, the bodies and the expectations', () => {
    const scenario = bySlug('addon-attach-refusals');
    const isolated = isolateScenario(scenario, 'run-1');
    const suffix = suffixOf('run-1', scenario.name);
    const calls = isolated.steps.map((s) => s.call);
    expect(
      calls.some((call) => call.includes(`/addons/extra-seats-${suffix}`)),
    ).toBe(true);
    expect(calls.filter((call) => /extra-seats(?!-)/.test(call))).toEqual([]);
    const licenses = bySlug('license-price-refusals');
    const entitlement = isolateScenario(licenses, 'run-1');
    const grant = JSON.stringify(entitlement);
    expect(grant).not.toMatch(/"entitlementSlug":"(tokens|calls|storage)"/);
  });

  it('keeps a variable and an unknown slug as they are', () => {
    const isolated = isolateScenario(bySlug('addon-attach-refusals'), 'run-1');
    expect(JSON.stringify(isolated)).toContain('{prod.slug}');
    const nope = isolateScenario(bySlug('subscribe-refusals'), 'run-1');
    expect(nope.steps.map((s) => s.call)).toContain(
      'POST /instances/nope/billing',
    );
  });
});

describe('the code of a voucher on the stack', () => {
  const code = (value: string, scenario = 'voucher-validate') =>
    isolatedCode('run-1', scenario, value);

  it('keeps its length, its separators and the case of its letters', () => {
    for (const original of [
      'SPRING-LAUNCH-2027',
      'SHORT123',
      'bad code!',
      'spring-launch-2027',
      'Mixed_Case-Code-99',
    ]) {
      const changed = code(original);
      expect(changed).toHaveLength(original.length);
      expect(changed).not.toBe(original);
      for (const [i, char] of [...original].entries()) {
        if (/[A-Z]/.test(char)) expect(changed[i]).toMatch(/[A-Z]/);
        else if (/[a-z]/.test(char)) expect(changed[i]).toMatch(/[a-z]/);
        else if (/[0-9]/.test(char)) expect(changed[i]).toMatch(/[0-9]/);
        else expect(changed[i]).toBe(char);
      }
    }
  });

  it('leaves a short code short and a bad one bad', () => {
    expect(normalized(code('SHORT123')).length).toBeLessThan(12);
    expect(code('bad code!')).toMatch(/[^A-Za-z0-9_-]/);
  });

  it('reads two spellings of one code as one code', () => {
    expect(normalized(code('spring-launch-2027'))).toBe(
      normalized(code('SPRING-LAUNCH-2027')),
    );
  });

  it('changes with the scenario and the run', () => {
    const original = 'SPRING-LAUNCH-2027';
    expect(code(original, 'voucher-validate')).not.toBe(
      code(original, 'voucher-create-order'),
    );
    expect(isolatedCode('run-2', 'voucher-validate', original)).not.toBe(
      code(original),
    );
  });
});

describe('the answer a player reads', () => {
  const answer = (status: number, body: unknown, header = 'a'): Answer => {
    const text = JSON.stringify(body);
    return {
      document: parseDocument(text),
      header: (name) => (name.toLowerCase() === 'retry-after' ? header : null),
      status,
      text,
    };
  };
  const now = () => new Date('2026-06-15T12:00:00Z');

  it('compares status, code, errors, body and headers', () => {
    const got = answer(409, { code: 'X.Conflict', errors: [{ value: 1 }] }, '60');
    expect(
      compareAnswer(
        'POST /x',
        {
          code: 'X.Conflict',
          errors: [{ value: 1 }],
          headers: { 'Retry-After': '60' },
          status: 409,
        },
        got,
        {},
        now,
      ),
    ).toEqual([]);
    expect(
      compareAnswer(
        'POST /x',
        { code: 'X.Other', headers: { 'Retry-After': '30' }, status: 409 },
        got,
        {},
        now,
      ),
    ).toHaveLength(2);
    expect(
      compareAnswer('POST /x', { status: 200 }, got, {}, now)[0],
    ).toContain('answered 409, expected 200');
  });

  it('saves what the answer holds and says what it does not', () => {
    const vars: Record<string, string> = {};
    const got = answer(201, { id: 'abc', lines: [{ amount: 5 }] });
    expect(
      saveVariables('POST /x', { a: 'id', b: 'lines.0.amount' }, got, vars),
    ).toEqual([]);
    expect(vars).toEqual({ a: 'abc', b: '5' });
    expect(
      saveVariables('POST /x', { c: 'missing' }, got, vars)[0],
    ).toContain('cannot save c');
  });

  it('reads a body that is not JSON as no document', () => {
    expect(parseDocument('<html>')).toBeUndefined();
  });
});
