import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { z } from 'zod';

// The shared scenarios are read here and by the Go test
// (api/tests/integrations/scenarios). Both refuse a key the format does not
// define, so a misspelled "expect" cannot quietly disarm a check, and both
// refuse the same faults when the file is read. The format is in
// api/tests/scenarios/README.md.

/** The one variable the runner provides: see `startAtSoon`. */
export const START_AT_SOON = 'startAtSoon';
/** How long after the step a {startAtSoon} period ends: see `startAtSoon`. */
export const START_AT_SOON_SECONDS = 8;
export const MAX_WAIT_SECONDS = 30;

const CALL_PATTERN = /^(GET|POST|PUT|PATCH|DELETE) (\/\S*)$/;
const PLACEHOLDER = /\{([A-Za-z0-9_.-]+)\}/g;

const expectSchema = z.strictObject({
  body: z.record(z.string(), z.unknown()).optional(),
  code: z.string().optional(),
  errors: z.array(z.record(z.string(), z.unknown())).optional(),
  headers: z.record(z.string().min(1), z.string()).optional(),
  status: z.number().int(),
});

const callSchema = z
  .string()
  .regex(CALL_PATTERN, 'call must be "METHOD /path"');

const saveSchema = z.record(z.string(), z.string());

const setupStepSchema = z.strictObject({
  body: z.unknown().optional(),
  call: callSchema,
  note: z.string().optional(),
  save: saveSchema.optional(),
});

const sideSchema = z.literal('mock');

const stepSchema = z.strictObject({
  body: z.unknown().optional(),
  call: callSchema,
  deviations: z
    .array(
      z.strictObject({
        expect: expectSchema,
        reason: z.string(),
        side: sideSchema,
      }),
    )
    .optional(),
  expect: expectSchema,
  note: z.string().optional(),
  save: saveSchema.optional(),
  wait: z.number().int().min(0).max(MAX_WAIT_SECONDS).optional(),
});

const scenarioSchema = z.strictObject({
  doc: z.string(),
  name: z.string(),
  setup: z.array(setupStepSchema).nullish(),
  skip: z.strictObject({ reason: z.string(), side: sideSchema }).optional(),
  steps: z.array(stepSchema),
});

export type Expect = z.infer<typeof expectSchema>;
export type Step = z.infer<typeof stepSchema>;
export type SetupStep = z.infer<typeof setupStepSchema>;
export type Scenario = Omit<z.infer<typeof scenarioSchema>, 'setup'> & {
  setup: SetupStep[];
};

/** The names of the {variables} found in the strings of `value`. */
export function placeholders(value: unknown, into: string[] = []): string[] {
  if (typeof value === 'string') {
    for (const match of value.matchAll(PLACEHOLDER)) into.push(match[1]);
  } else if (Array.isArray(value)) {
    for (const item of value) placeholders(item, into);
  } else if (value && typeof value === 'object') {
    for (const item of Object.values(value)) placeholders(item, into);
  }
  return into;
}

/** Whether the step reads {startAtSoon}, in its call, body or what it expects. */
export function stepUsesStartAtSoon(step: SetupStep | Step): boolean {
  const used = placeholders(step.call);
  placeholders(step.body, used);
  if ('expect' in step) {
    for (const e of step.expect.errors ?? []) placeholders(e, used);
    placeholders(step.expect.body, used);
  }
  return used.includes(START_AT_SOON);
}

/** Whether any step of the scenario, its setup included, reads {startAtSoon}. */
export function scenarioUsesStartAtSoon(scenario: Scenario): boolean {
  return [...scenario.setup, ...scenario.steps].some(stepUsesStartAtSoon);
}

function expectFaults(want: Expect): string[] {
  const faults: string[] = [];
  if (want.status < 100 || want.status > 599) {
    faults.push(`status ${want.status} is not an HTTP status`);
  }
  if (want.status >= 400 && !want.code) {
    faults.push(`a refusal (${want.status}) names its problem code`);
  }
  if (want.status < 400 && (want.code || (want.errors?.length ?? 0) > 0)) {
    faults.push(`code and errors belong to a refusal, not to a ${want.status}`);
  }
  return faults;
}

/**
 * What a scenario may not say, beyond the shape the schema checks: every rule
 * here is also checked by the Go test.
 */
export function scenarioFaults(scenario: Scenario, file: string): string[] {
  const faults: string[] = [];
  const fail = (where: string, text: string) =>
    faults.push(`${file}: ${where}: ${text}`);

  if (scenario.name !== basename(file, '.json')) {
    fail('name', `"${scenario.name}" must be the file name`);
  }
  if (scenario.doc.trim() === '') {
    fail('doc', 'is empty: say what the scenario anchors');
  }
  if (scenario.skip && scenario.skip.reason.trim() === '') {
    fail('skip', 'reason is empty');
  }
  if (scenario.steps.length === 0) fail('steps', 'no step');

  const known = new Set<string>([START_AT_SOON]);
  const read = (where: string, step: SetupStep | Step) => {
    const used = placeholders(step.call);
    placeholders(step.body, used);
    if ('expect' in step) {
      for (const e of step.expect.errors ?? []) placeholders(e, used);
      placeholders(step.expect.body, used);
      for (const d of step.deviations ?? []) {
        for (const e of d.expect.errors ?? []) placeholders(e, used);
        placeholders(d.expect.body, used);
      }
    }
    for (const name of new Set(used)) {
      if (!known.has(name)) {
        fail(where, `{${name}} is read before any step saves it`);
      }
    }
    for (const [name, path] of Object.entries(step.save ?? {})) {
      if (name === START_AT_SOON) {
        fail(where, `save: ${name} is the runner's own variable`);
      }
      if (path.trim() === '') fail(where, `save: ${name} has no path`);
      known.add(name);
    }
  };

  scenario.setup.forEach((step, i) => read(`setup ${i + 1}`, step));
  scenario.steps.forEach((step, i) => {
    const where = `step ${i + 1}`;
    for (const fault of expectFaults(step.expect)) fail(where, fault);
    if ((step.deviations?.length ?? 0) > 1) {
      fail(where, 'one deviation at most, for the mock');
    }
    for (const deviation of step.deviations ?? []) {
      if (deviation.reason.trim() === '') {
        fail(where, 'a deviation needs a reason');
      }
      for (const fault of expectFaults(deviation.expect)) {
        fail(where, `deviation: ${fault}`);
      }
    }
    read(where, step);
  });
  return faults;
}

/** Parses and checks one scenario file; throws naming the file on any fault. */
export function parseScenario(raw: string, file: string): Scenario {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (error) {
    throw new Error(`${file}: ${(error as Error).message}`);
  }
  const parsed = scenarioSchema.safeParse(json);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new Error(`${file}: ${issues}`);
  }
  const scenario: Scenario = {
    ...parsed.data,
    setup: parsed.data.setup ?? [],
  };
  const faults = scenarioFaults(scenario, file);
  if (faults.length > 0) throw new Error(faults.join('\n'));
  return scenario;
}

/** Reads and checks every scenario file of `dir`, in name order. */
export function loadScenarios(dir: string): Scenario[] {
  const files = readdirSync(dir)
    .filter((entry) => entry.endsWith('.json'))
    .sort();
  if (files.length === 0) throw new Error(`no scenario file in ${dir}`);
  return files.map((file) =>
    parseScenario(readFileSync(join(dir, file), 'utf8'), file),
  );
}
