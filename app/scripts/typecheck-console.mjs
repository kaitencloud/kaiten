import { spawnSync } from 'node:child_process';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { consoleInputs } from '../console-edition.mts';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const { tsconfig } = consoleInputs(cwd);
const result = spawnSync('tsc', ['--noEmit', '--project', relative(cwd, tsconfig)], {
  cwd,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
