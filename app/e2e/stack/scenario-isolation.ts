import { createHash } from 'node:crypto';
import type { Scenario } from '../app/_support/shared-scenarios/format';

// The stack builds the world of every scenario over REST, in one database that
// nothing resets between scenarios, or between two runs against a stack that
// lives on. The scenarios, written for a database that is reset, create a
// customer "acme", an entitlement "tokens" and a voucher code in more than one
// file, and the API refuses a second of each. So that every scenario finds the
// namespace empty, what it creates is renamed for the run, in the call, the
// body and the expectation alike: the scenario asserts what it asserted.
//
// Names and slugs get a suffix, which a slug and a name may carry whatever
// their length. A code is different: the API refuses a code that is not 8 to 64
// characters of A-Z, a-z, 0-9, _ and -, and one shorter than 12 letters and
// digits with no bound on its redemptions, and a scenario pins both, so a code
// keeps its length, its separators and the case of each character, and only its
// last letters and digits change. The change reads the code as the API does
// (upper case, without separators), so two spellings of one code stay the same
// code and a conflict between them stays one.

/** What creates a thing whose name and slug are the scenario's to rename. */
const NAMED = /^\/(customers|licenses|entitlements|addons|instances)$/;
const CODED = /^\/vouchers$/;
/** The letters and digits of a code that change: enough for a free namespace. */
const CODE_TAIL = 8;
const SUFFIX_LENGTH = 8;

const digest = (...parts: string[]) =>
  createHash('sha256').update(parts.join('\u0000')).digest();

const normalizedCode = (code: string) =>
  code.replace(/[^A-Za-z0-9]/g, '').toUpperCase();

/** The suffix of one scenario in one run: it changes with either. */
export function suffixOf(run: string, scenario: string): string {
  return digest(run, scenario).toString('hex').slice(0, SUFFIX_LENGTH);
}

/**
 * The code the stack creates in place of `code`: same length, same separators,
 * same case of each letter, and the last letters and digits drawn from the run
 * and the scenario.
 */
export function isolatedCode(run: string, scenario: string, code: string) {
  const bytes = digest(run, scenario, normalizedCode(code));
  const positions = [...code.matchAll(/[A-Za-z0-9]/g)]
    .map((match) => match.index)
    .slice(-CODE_TAIL);
  const chars = code.split('');
  positions.forEach((position, i) => {
    const original = chars[position];
    const byte = bytes[i];
    if (/[0-9]/.test(original)) {
      chars[position] = String(byte % 10);
    } else {
      const letter = String.fromCharCode(65 + (byte % 26));
      chars[position] =
        original === original.toLowerCase() ? letter.toLowerCase() : letter;
    }
  });
  return chars.join('');
}

type Json = unknown;
type Call = { body?: Json; call: string };

const isRecord = (value: Json): value is Record<string, Json> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const field = (value: Json, key: string): Json =>
  isRecord(value) ? value[key] : undefined;

/** The names, slugs and codes the scenario creates, as written in the file. */
function created(scenario: Scenario) {
  const slugs = new Set<string>();
  const codes = new Set<string>();
  for (const step of [...scenario.setup, ...scenario.steps]) {
    const [method, path] = step.call.split(' ');
    if (method !== 'POST' || !isRecord(step.body)) continue;
    const { code, slug } = step.body;
    if (NAMED.test(path) && typeof slug === 'string' && !slug.includes('{')) {
      slugs.add(slug);
    }
    if (CODED.test(path) && typeof code === 'string') codes.add(code);
  }
  return { codes: new Set([...codes].map(normalizedCode)), slugs };
}

/** `scenario`, renamed so that it creates nothing that exists in the stack. */
export function isolateScenario(scenario: Scenario, run: string): Scenario {
  const suffix = suffixOf(run, scenario.name);
  const { codes, slugs } = created(scenario);
  const slug = (value: string) =>
    slugs.has(value) ? `${value}-${suffix}` : value;
  const code = (value: string) =>
    codes.has(normalizedCode(value))
      ? isolatedCode(run, scenario.name, value)
      : value;

  // A slug in a string, whole or as a segment of an address.
  const inString = (value: string) =>
    slugs.size === 0
      ? value
      : value.replace(/[^/?&=]+/g, (segment) => slug(segment));
  const inValue = (value: Json): Json => {
    if (typeof value === 'string') return inString(value);
    if (Array.isArray(value)) return value.map(inValue);
    if (isRecord(value)) {
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, inValue(item)]),
      );
    }
    return value;
  };
  // The code of a voucher is read from the body, where a request names it.
  const inBody = (value: Json): Json => {
    if (isRecord(value)) {
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          key,
          key === 'code' && typeof item === 'string'
            ? code(inString(item))
            : inBody(item),
        ]),
      );
    }
    return Array.isArray(value) ? value.map(inBody) : inValue(value);
  };

  const rename = <T extends Call>(step: T): T => {
    const [method, path] = step.call.split(' ');
    let body = step.body === undefined ? undefined : inBody(step.body);
    // The name of what is created is the one thing that is not a slug, and the
    // one thing that is renamed from what the file says, never from a slug.
    const name = field(step.body, 'name');
    if (
      method === 'POST' &&
      NAMED.test(path) &&
      isRecord(body) &&
      typeof name === 'string' &&
      name !== ''
    ) {
      body = { ...body, name: `${name} ${suffix}` };
    }
    return { ...step, body, call: inString(step.call) };
  };
  const expectation = <T extends { errors?: unknown[]; body?: unknown }>(
    want: T,
  ): T => ({
    ...want,
    ...(want.body === undefined ? {} : { body: inValue(want.body) }),
    ...(want.errors === undefined ? {} : { errors: inValue(want.errors) }),
  });

  return {
    ...scenario,
    setup: scenario.setup.map(rename),
    steps: scenario.steps.map((step) => ({
      ...rename(step),
      deviations: step.deviations?.map((d) => ({
        ...d,
        expect: expectation(d.expect),
      })),
      expect: expectation(step.expect),
    })),
  };
}
