import { describe, expect, it } from 'vite-plus/test';
import {
  dig,
  fill,
  startAtSoon,
  subsetDiff,
} from '../../e2e/app/_support/shared-scenarios/compare';
import { parseScenario } from '../../e2e/app/_support/shared-scenarios/format';

// The reading and the comparison of the shared scenarios (api/tests/scenarios),
// which the Go test does the same way: what a file may say, and how an answer is
// held to what it says.

const scenario = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    doc: 'What it anchors.',
    name: 'sample',
    setup: [{ call: 'POST /customers', body: {}, save: { 'a.id': 'id' } }],
    steps: [
      {
        call: 'GET /customers/{a.id}',
        expect: { status: 404, code: 'GetCustomer.NotFound' },
      },
    ],
    ...overrides,
  });

const read = (raw: string, file = 'sample.json') => parseScenario(raw, file);

describe('reading a scenario', () => {
  it('accepts a scenario with a setup, a deviation and a wait', () => {
    const parsed = read(
      scenario({
        steps: [
          {
            call: 'GET /customers/{a.id}',
            deviations: [
              {
                expect: { status: 200 },
                reason: 'Why the mock answers that.',
                side: 'mock',
              },
            ],
            expect: { status: 404, code: 'GetCustomer.NotFound' },
            wait: 5,
          },
        ],
      }),
    );

    expect(parsed.steps).toHaveLength(1);
  });

  it('reads a scenario with no setup', () => {
    expect(read(scenario({ setup: [] , steps: [{ call: 'GET /x', expect: { status: 200 } }] })).setup).toEqual([]);
  });

  it.each([
    ['a key the format does not define', { steps: [{ call: 'GET /x', expcet: { status: 200 } }] }],
    ['a key the format does not define in an expectation', { steps: [{ call: 'GET /x', expect: { status: 200, boddy: {} } }] }],
    ['an expectation without a status', { steps: [{ call: 'GET /x', expect: { code: 'X.Y' } }] }],
    ['a step without an expectation', { steps: [{ call: 'GET /x' }] }],
    ['no step', { steps: [] }],
    ['an empty doc', { doc: '  ' }],
    ['a name that is not the file name', { name: 'other' }],
    ['a call that is not METHOD /path', { steps: [{ call: 'fetch /x', expect: { status: 200 } }] }],
    ['a refusal without its code', { steps: [{ call: 'GET /x', expect: { status: 404 } }] }],
    ['a code on a success', { steps: [{ call: 'GET /x', expect: { status: 200, code: 'X.Y' } }] }],
    ['a wait beyond thirty seconds', { steps: [{ call: 'GET /x', expect: { status: 200 }, wait: 31 }] }],
    ['an expectation in the setup', { setup: [{ call: 'POST /x', expect: { status: 200 } }] }],
    ['a variable read before it is saved', { steps: [{ call: 'GET /x/{nobody}', expect: { status: 200 } }] }],
    ['a variable saved by the step that reads it', { steps: [{ call: 'GET /x/{y}', expect: { status: 200 }, save: { y: 'id' } }] }],
    ['a save over the runner\'s own variable', { setup: [{ call: 'POST /x', save: { startAtSoon: 'id' } }] }],
    ['a deviation of the API\'s side', { steps: [{ call: 'GET /x', expect: { status: 200 }, deviations: [{ expect: { status: 201 }, reason: 'r', side: 'api' }] }] }],
    ['a deviation without a reason', { steps: [{ call: 'GET /x', expect: { status: 200 }, deviations: [{ expect: { status: 201 }, reason: ' ', side: 'mock' }] }] }],
    ['two deviations', { steps: [{ call: 'GET /x', expect: { status: 200 }, deviations: [{ expect: { status: 201 }, reason: 'r', side: 'mock' }, { expect: { status: 202 }, reason: 'r', side: 'mock' }] }] }],
  ])('refuses %s', (_name, overrides) => {
    expect(() => read(scenario(overrides))).toThrow();
  });

  it('accepts {startAtSoon} without a step saving it', () => {
    expect(() =>
      read(
        scenario({
          steps: [
            {
              body: { startAt: '{startAtSoon}' },
              call: 'POST /x',
              expect: { status: 201 },
            },
          ],
        }),
      ),
    ).not.toThrow();
  });
});

describe('comparing an answer', () => {
  it('holds an object to the keys it names, and an array to its length', () => {
    expect(subsetDiff({ a: 1 }, { a: 1, b: 2 }, 'body')).toBe('');
    expect(subsetDiff({ a: 1, c: 3 }, { a: 1, b: 2 }, 'body')).toContain('missing');
    expect(subsetDiff([1, 2], [1, 2, 3], 'body')).toContain('3 elements');
    expect(subsetDiff([], [], 'body')).toBe('');
    expect(subsetDiff([{ a: 1 }], [{ a: 1, b: 2 }], 'body')).toBe('');
  });

  it('compares numbers as numbers and the rest exactly', () => {
    expect(subsetDiff(2900, 2900, 'body')).toBe('');
    expect(subsetDiff(2900, '2900', 'body')).not.toBe('');
    expect(subsetDiff(null, null, 'body')).toBe('');
    expect(subsetDiff(null, undefined, 'body')).not.toBe('');
    expect(subsetDiff(false, 0, 'body')).not.toBe('');
  });

  it('matches $present against any value that is there and is not null', () => {
    expect(subsetDiff('$present', 'x', 'body')).toBe('');
    expect(subsetDiff('$present', 0, 'body')).toBe('');
    expect(subsetDiff('$present', null, 'body')).not.toBe('');
    expect(subsetDiff('$present', undefined, 'body')).not.toBe('');
  });

  it('walks object keys and array indexes of a dotted path', () => {
    const document = { lines: [{ amount: -1 }, { amount: -2 }], total: 5 };

    expect(dig(document, 'lines.1.amount')).toEqual([true, -2]);
    expect(dig(document, 'total')).toEqual([true, 5]);
    expect(dig(document, 'lines.2')).toEqual([false, undefined]);
    expect(dig(document, 'lines.x')).toEqual([false, undefined]);
    expect(dig(document, 'total.deeper')).toEqual([false, undefined]);
  });

  it('replaces variables in every string, and refuses one that has no value', () => {
    const now = () => new Date('2026-06-15T12:00:00Z');

    expect(
      fill({ a: ['x/{id}'], b: 1 }, { id: '7' }, now),
    ).toEqual({ a: ['x/7'], b: 1 });
    expect(() => fill('{nobody}', {}, now)).toThrow('{nobody} has no value');
  });
});

describe('{startAtSoon}', () => {
  it('is a month and eight seconds short of now, in whole seconds', () => {
    expect(startAtSoon(new Date('2026-06-15T12:00:00Z'))).toBe(
      '2026-05-15T12:00:08Z',
    );
    expect(startAtSoon(new Date('2026-01-15T23:59:58Z'))).toBe(
      '2025-12-16T00:00:06Z',
    );
  });

  it('has no value on a day the previous month does not have', () => {
    expect(startAtSoon(new Date('2026-03-30T12:00:00Z'))).toBeUndefined();
    expect(startAtSoon(new Date('2026-03-28T12:00:00Z'))).toBe(
      '2026-02-28T12:00:08Z',
    );
  });
});
