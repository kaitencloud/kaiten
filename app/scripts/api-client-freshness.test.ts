import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import {
  STALE_MESSAGE,
  STAMP_PATH,
  computeInputsHash,
  staleReason,
  writeStamp,
} from './api-client-freshness';

// A miniature workspace: `<root>/app` next to `<root>/api` and `<root>/packages`.
let root: string;
let app: string;

function put(file: string, content: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

const QUERY = 'export const q = graphql(`query A { a }`);\n';

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'kaiten-client-freshness-'));
  app = join(root, 'app');
  put(join(app, 'openapi.yaml'), 'openapi: 3.1.0\n');
  put(join(app, 'codegen.ts'), 'export default {}\n');
  put(join(app, 'src/queries.ts'), QUERY);
  put(join(app, 'src/plain.ts'), 'export const x = 1;\n');
  put(join(app, 'src/mock.test.ts'), "await graphql('GetThing');\n");
  put(join(app, 'src/api-client/index.ts'), 'export {};\n');
  put(join(app, 'node_modules/@graphql-codegen/cli/package.json'), '{"version":"1.0.0"}');
  put(join(root, 'api/internal/modules/a/schema/a.graphqls'), 'type A { a: Int }\n');
  put(join(root, 'packages/api-codegen/openapi-ts.config.js'), 'export default {};\n');
  writeStamp(app);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('API client freshness', () => {
  it('accepts a client stamped with the hash of its inputs', () => {
    expect(staleReason(app)).toBeNull();
  });

  it('is stale when the client was never stamped', () => {
    rmSync(join(app, STAMP_PATH));
    expect(staleReason(app)).toBe(STALE_MESSAGE);
  });

  it('is stale when the stamp is not readable', () => {
    writeFileSync(join(app, STAMP_PATH), 'not json');
    expect(staleReason(app)).toBe(STALE_MESSAGE);
  });

  it('is stale when the REST contract changes by one byte, and fresh again when it is put back', () => {
    const file = join(app, 'openapi.yaml');
    writeFileSync(file, 'openapi: 3.1.0\n\n');
    expect(staleReason(app)).toBe(STALE_MESSAGE);
    writeFileSync(file, 'openapi: 3.1.0\n');
    expect(staleReason(app)).toBeNull();
  });

  it('is stale when a GraphQL schema changes', () => {
    writeFileSync(join(root, 'api/internal/modules/a/schema/a.graphqls'), 'type A { a: Int! }\n');
    expect(staleReason(app)).toBe(STALE_MESSAGE);
  });

  it('is stale when a GraphQL schema is added', () => {
    put(join(root, 'api/internal/modules/b/schema/b.graphqls'), 'type B { b: Int }\n');
    expect(staleReason(app)).toBe(STALE_MESSAGE);
  });

  it('is stale when a GraphQL operation changes', () => {
    writeFileSync(join(app, 'src/queries.ts'), 'export const q = graphql(`query A { a b }`);\n');
    expect(staleReason(app)).toBe(STALE_MESSAGE);
  });

  it('is stale when a generator is installed at another version', () => {
    writeFileSync(join(app, 'node_modules/@graphql-codegen/cli/package.json'), '{"version":"1.0.1"}');
    expect(staleReason(app)).toBe(STALE_MESSAGE);
  });

  it('is stale when the problem codes change, or their file goes away', () => {
    put(join(app, 'error-codes.json'), '{"codes":[]}\n');
    writeStamp(app);
    expect(staleReason(app)).toBeNull();
    writeFileSync(join(app, 'error-codes.json'), '{"codes":[{"code":"A.B","status":409}]}\n');
    expect(staleReason(app)).toBe(STALE_MESSAGE);
    writeStamp(app);
    rmSync(join(app, 'error-codes.json'));
    expect(staleReason(app)).toBe(STALE_MESSAGE);
  });

  it('is stale when a generator configuration changes', () => {
    writeFileSync(join(app, 'codegen.ts'), 'export default { a: 1 }\n');
    expect(staleReason(app)).toBe(STALE_MESSAGE);
  });

  it('ignores a source file that holds no GraphQL operation, and the generated client itself', () => {
    writeFileSync(join(app, 'src/plain.ts'), 'export const x = 2;\n');
    writeFileSync(join(app, 'src/mock.test.ts'), "await graphql('GetOther');\n");
    writeFileSync(join(app, 'src/api-client/index.ts'), 'export const y = 1;\n');
    expect(staleReason(app)).toBeNull();
  });

  it('reads content, not modification times', () => {
    const before = computeInputsHash(app);
    const later = new Date(Date.now() + 3_600_000);
    for (const file of ['openapi.yaml', 'src/queries.ts', '../api/internal/modules/a/schema/a.graphqls']) {
      utimesSync(join(app, file), later, later);
    }
    expect(computeInputsHash(app)).toBe(before);
    expect(staleReason(app)).toBeNull();
  });

  it('names the cause and the remedy in one line', () => {
    expect(STALE_MESSAGE).not.toContain('\n');
    expect(STALE_MESSAGE).toContain('API client is stale');
    expect(STALE_MESSAGE).toContain('pnpm run generate');
  });
});
