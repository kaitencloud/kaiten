import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { createMockHandlers, undeclaredApiRequest } from '@/e2e/msw/handlers';
import { server } from './msw-server';
import { loadScenarios } from '../../e2e/app/_support/shared-scenarios/format';
import { playStep } from './shared-scenarios/play';
import { compileWorld } from './shared-scenarios/world';

// The scenarios of api/tests/scenarios, played against the mock that answers in
// place of the API in the console's tests. The Go test plays the same files
// against the real handlers: when the API changes, its side fails, the scenario
// follows, and this one fails until the mock does. See that folder's README.

const DIRECTORY =
  process.env.SCENARIOS_DIR ??
  resolve(__dirname, '../../../api/tests/scenarios');

// A fixed clock, in the middle of a month: every scenario plays the same way
// whatever day it runs, and {startAtSoon} always has a value.
const START = new Date('2026-06-15T12:00:00Z');

const scenarios = loadScenarios(DIRECTORY);

describe('the shared scenarios, on the mock', () => {
  beforeEach(() => {
    // Date only: the mock reads the time through nothing else, and the timers
    // of Mock Service Worker keep running.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(START);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(scenarios.map((scenario) => [scenario.name, scenario] as const))(
    '%s',
    async (_name, scenario) => {
      if (scenario.skip) {
        // eslint-disable-next-line no-console
        console.warn(`SKIPPED ${scenario.name}: ${scenario.skip.reason}`);
        return;
      }
      const clock = {
        advance: (seconds: number) =>
          vi.setSystemTime(Date.now() + seconds * 1000),
        now: () => new Date(),
      };
      const world = compileWorld(scenario.setup, clock.now);
      server.use(
        ...createMockHandlers(world.config, 'off', undefined, true),
        undeclaredApiRequest,
      );
      const failures: string[] = [];
      for (const [index, step] of scenario.steps.entries()) {
        for (const diff of await playStep(step, world.vars, clock)) {
          failures.push(
            `step ${index + 1}${step.note ? ` (${step.note})` : ''}: ${diff}`,
          );
        }
      }
      expect(failures, failures.join('\n')).toEqual([]);
    },
  );
});
