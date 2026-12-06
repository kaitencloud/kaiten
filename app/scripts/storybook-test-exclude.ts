import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Story files the Storybook test runner never imports: their stories stay in
 * Storybook, but none of them is a test, so none runs its `play` function or the
 * blocking accessibility check of `.storybook/preview.tsx`. Paths are relative to
 * `app/`.
 *
 * Nothing is left out today. Add a file only when it cannot run in the runner at a
 * reasonable cost, with a comment on its entry that says why and which spec in
 * `e2e/app`, if any, covers the same behaviour. Being in this list says nothing about
 * E2E coverage.
 */
export const storybookTestExclude: string[] = [];

/**
 * The entries of `exclude` that name no file under `root`, or that appear twice. A
 * story file that is moved or deleted would otherwise stay in the list and keep
 * excluding nothing, and the list would stop saying what the runner skips.
 */
export function findStaleExcludeEntries(
  exclude: readonly string[],
  root: string,
): string[] {
  return exclude.filter(
    (entry, index) =>
      !existsSync(resolve(root, entry)) || exclude.indexOf(entry) !== index,
  );
}
