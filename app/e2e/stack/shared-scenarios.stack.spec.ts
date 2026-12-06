import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import {
  compareAnswer,
  parseDocument,
  saveVariables,
  type Answer,
} from '../app/_support/shared-scenarios/answer';
import {
  fill,
  startAtSoon,
  type Variables,
} from '../app/_support/shared-scenarios/compare';
import {
  loadScenarios,
  scenarioUsesStartAtSoon,
} from '../app/_support/shared-scenarios/format';
import { api, headers } from './stack-api';
import { isolateScenario } from './scenario-isolation';

// The scenarios of api/tests/scenarios, played a third time: against the
// authenticated stack, through the gateway, with the configuration of the stack
// and a real token, and no browser. The Go test plays them against the handlers
// and a database it resets, the console's unit suite against the mock; what only
// this player can show is that the same answers hold behind Envoy. It builds the
// world of a scenario as the Go side does, over REST (the mock cannot), and
// compares the steps with what the API is expected to say: a deviation belongs to
// the mock, and is ignored here as the Go test ignores it. See that folder's
// README.

const DIRECTORY =
  process.env.SCENARIOS_DIR ??
  fileURLToPath(new URL('../../../api/tests/scenarios', import.meta.url));

// The database is not reset between scenarios, and a stack that lives on is
// played again: what a scenario creates is renamed for the run (see
// scenario-isolation.ts).
const run = randomBytes(4).toString('hex');

const scenarios = loadScenarios(DIRECTORY);

const sleep = (seconds: number) =>
  new Promise((done) => setTimeout(done, seconds * 1000));

test.describe('the shared scenarios, on the stack', () => {
  for (const original of scenarios) {
    test(original.name, async ({ request }) => {
      const waits = original.steps.reduce((sum, s) => sum + (s.wait ?? 0), 0);
      test.setTimeout(60_000 + waits * 1000);
      // As the Go test does: on a day no start makes a period end within
      // seconds, a scenario that needs one cannot be played.
      test.skip(
        scenarioUsesStartAtSoon(original) &&
          startAtSoon(new Date()) === undefined,
        `{startAtSoon} has no value today (no start makes a monthly period end within seconds): the scenario ${original.name} is not played`,
      );

      const scenario = isolateScenario(original, run);
      const vars: Variables = {};

      // Sends one call as the console would, to the API behind the gateway. The
      // clock is read once, so that a {startAtSoon} held twice by a step holds
      // the same instant.
      const send = async (call: string, template: unknown) => {
        const at = new Date();
        const now = () => at;
        const [method, path] = fill(call, vars, now).split(' ');
        const body = template == null ? undefined : fill(template, vars, now);
        const response = await request.fetch(`${api}/api${path}`, {
          data: body,
          headers,
          method,
        });
        const text = await response.text();
        const answer: Answer = {
          document: parseDocument(text),
          header: (name) => response.headers()[name.toLowerCase()] ?? null,
          status: response.status(),
          text,
        };
        return { answer, label: `${method} ${path}`, now };
      };

      // The setup is not compared: any 2xx passes, and anything else leaves the
      // scenario nothing to read.
      for (const [index, step] of scenario.setup.entries()) {
        const { answer, label } = await send(step.call, step.body);
        const saved = saveVariables(label, step.save, answer, vars);
        const refusal =
          answer.status < 200 || answer.status > 299
            ? [
                `${label} answered ${answer.status}, expected a 2xx: ${answer.text.slice(0, 400)}`,
              ]
            : [];
        const problems = [...refusal, ...saved];
        expect(
          problems,
          `setup ${index + 1}${step.note ? ` (${step.note})` : ''}: ${problems.join('\n')}`,
        ).toEqual([]);
      }

      const failures: string[] = [];
      for (const [index, step] of scenario.steps.entries()) {
        if (step.wait) await sleep(step.wait);
        const { answer, label, now } = await send(step.call, step.body);
        const diffs = [
          ...compareAnswer(label, step.expect, answer, vars, now),
          ...saveVariables(label, step.save, answer, vars),
        ];
        for (const diff of diffs) {
          failures.push(
            `step ${index + 1}${step.note ? ` (${step.note})` : ''}: ${diff}`,
          );
        }
      }
      expect(failures, failures.join('\n')).toEqual([]);
    });
  }
});
