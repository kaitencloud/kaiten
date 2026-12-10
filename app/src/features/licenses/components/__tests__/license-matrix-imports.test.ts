import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vite-plus/test';

const MATRIX = join(dirname(fileURLToPath(import.meta.url)), '../matrix');

const specifiers = (source: string) =>
  [...source.matchAll(/from '([^']+)'/g)].map((match) => match[1]!);

describe('the matrix group', () => {
  // What the matrix shares with another group of components (the words of a
  // combined total, which the computed entitlements card says too) lives in
  // the feature's hooks/ or utils/, never in that other group.
  it('imports nothing from another group of components', () => {
    const reaching = readdirSync(MATRIX)
      .filter((file) => /\.tsx?$/.test(file))
      .flatMap((file) =>
        specifiers(readFileSync(join(MATRIX, file), 'utf8'))
          // `../<group>/…`: a folder of components beside the matrix's own;
          // the shared ones at the root of components/ (`../license-…`) are not one.
          .filter((specifier) => /^\.\.\/(?!\.\.\/)[^/]+\//.test(specifier))
          .map((specifier) => `${file}: ${specifier}`),
      );

    expect(reaching).toEqual([]);
  });
});
