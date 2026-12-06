/**
 * Tells whether the generated API client (`src/api-client/`, git-ignored) still
 * matches what it is generated from.
 *
 * `pnpm run generate` ends by writing `src/api-client/.generated-from.json`: a
 * SHA-256 over the generation's inputs. `check` recomputes it, and a client that
 * is missing, unstamped or stamped with another hash is stale. After a pull that
 * moved `openapi.yaml` the old client still imports, so nothing else says so:
 * hundreds of tests fail with "x is not a function". The Vitest global setup
 * (`vitest-api-client-setup.ts`) runs this check once per run.
 *
 * Inputs, which are the ones `generate` reads:
 *   - `app/openapi.yaml`, the REST contract;
 *   - the `.graphqls` schemas under `api/internal`, the GraphQL contract;
 *   - the source files of `app/src` that hold a GraphQL operation, written as
 *     `graphql(` followed by a document (the client preset turns each into a typed
 *     document);
 *   - the problem codes the console accepts (`app/error-codes.json` and the
 *     `error-codes.*.json` files beside it), which `generate-error-codes.js` turns
 *     into `src/api-client/error-codes.gen.ts`, and that generator itself; a file of
 *     these that is not there counts as an input too, by its absence;
 *   - the generators' own configuration (`codegen.ts`, `openapi-ts.config.js`)
 *     and installed versions (@hey-api/openapi-ts, @graphql-codegen/cli, client-preset
 *     and schema-ast).
 * Content only, never a modification time: a checkout rewrites those.
 *
 * Usage, from `app/`: `tsx scripts/api-client-freshness.ts check|write`.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const STAMP_PATH = 'src/api-client/.generated-from.json';
export const STALE_MESSAGE =
  'The generated API client is stale: run `pnpm run generate` in app/.';

const defaultAppDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Both contracts and the sources of GraphQL operations, as the generators read them.
const GRAPHQL_DOCUMENT = /\bgraphql\(\s*[`'"]\s*(query|mutation|subscription|fragment)\b/;

/** The generator packages whose version changes the output, with where each is installed. */
const GENERATORS: Array<{ name: string; from: string }> = [
  { name: '@hey-api/openapi-ts', from: '../packages/api-codegen' },
  { name: '@graphql-codegen/cli', from: '.' },
  { name: '@graphql-codegen/client-preset', from: '.' },
  { name: '@graphql-codegen/schema-ast', from: '.' },
];

const GENERATOR_FILES = ['codegen.ts', '../packages/api-codegen/openapi-ts.config.js'];
// Read when present: a file of these that goes away changes the hash as surely as
// one that changes.
const ERROR_CODE_FILES = [
  'error-codes.json',
  'error-codes.exceptions.json',
  'error-codes.saas-api.json',
  '../packages/api-codegen/generate-error-codes.js',
];

function walk(dir: string, accept: (file: string) => boolean, skip: (dir: string) => boolean): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!skip(full)) found.push(...walk(full, accept, skip));
    } else if (accept(full)) {
      found.push(full);
    }
  }
  return found;
}

function installedVersion(appDir: string, name: string, from: string): string {
  const manifest = join(appDir, from, 'node_modules', name, 'package.json');
  return existsSync(manifest)
    ? (JSON.parse(readFileSync(manifest, 'utf8')) as { version: string }).version
    : 'not installed';
}

/** Every input as `[label, content]`, in a fixed order, so the hash does not depend on the file system. */
export function collectInputs(appDir: string = defaultAppDir): Array<[string, string | Buffer]> {
  const label = (file: string) => relative(resolve(appDir, '..'), file).split(sep).join('/');
  const inputs: Array<[string, string | Buffer]> = [];

  inputs.push([label(join(appDir, 'openapi.yaml')), readFileSync(join(appDir, 'openapi.yaml'))]);

  const apiDir = resolve(appDir, '../api/internal');
  for (const file of walk(apiDir, (f) => f.endsWith('.graphqls'), () => false)) {
    inputs.push([label(file), readFileSync(file)]);
  }

  const srcDir = join(appDir, 'src');
  const apiClientDir = join(srcDir, 'api-client');
  const isSource = (f: string) => f.endsWith('.ts') || f.endsWith('.tsx');
  for (const file of walk(srcDir, isSource, (d) => d === apiClientDir)) {
    const content = readFileSync(file, 'utf8');
    if (GRAPHQL_DOCUMENT.test(content)) inputs.push([label(file), content]);
  }

  for (const file of GENERATOR_FILES) {
    inputs.push([label(resolve(appDir, file)), readFileSync(resolve(appDir, file))]);
  }
  for (const file of ERROR_CODE_FILES) {
    const path = resolve(appDir, file);
    if (existsSync(path)) inputs.push([label(path), readFileSync(path)]);
  }
  for (const { name, from } of GENERATORS) {
    inputs.push([`generator ${name}`, installedVersion(appDir, name, from)]);
  }

  return inputs.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

export function computeInputsHash(appDir: string = defaultAppDir): string {
  const hash = createHash('sha256');
  for (const [name, content] of collectInputs(appDir)) {
    // Lengths frame each field, so that two inputs cannot trade bytes unnoticed.
    const body = Buffer.from(content);
    hash.update(`${name}\0${body.length}\0`);
    hash.update(body);
  }
  return hash.digest('hex');
}

/** Records the hash of the inputs next to the generated client. Called last by `pnpm run generate`. */
export function writeStamp(appDir: string = defaultAppDir): string {
  const hash = computeInputsHash(appDir);
  writeFileSync(join(appDir, STAMP_PATH), `${JSON.stringify({ inputsHash: hash }, null, 2)}\n`);
  return hash;
}

/** `null` when the client matches its inputs, else the one-line reason it does not. */
export function staleReason(appDir: string = defaultAppDir): string | null {
  const stampFile = join(appDir, STAMP_PATH);
  if (!existsSync(stampFile)) return STALE_MESSAGE;
  let recorded: unknown;
  try {
    recorded = (JSON.parse(readFileSync(stampFile, 'utf8')) as { inputsHash?: unknown }).inputsHash;
  } catch {
    return STALE_MESSAGE;
  }
  return recorded === computeInputsHash(appDir) ? null : STALE_MESSAGE;
}

function main(argv: string[]): number {
  const command = argv[0];
  if (command === 'write') {
    writeStamp();
    return 0;
  }
  if (command === 'check') {
    const reason = staleReason();
    if (reason) console.error(reason);
    return reason ? 1 : 0;
  }
  console.error('Usage: tsx scripts/api-client-freshness.ts check|write');
  return 2;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
