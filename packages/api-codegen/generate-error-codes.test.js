import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const generator = fileURLToPath(new URL("./generate-error-codes.js", import.meta.url));

const CORE = {
  codes: [
    { code: "CreateCustomer.SlugConflict", status: 409 },
    { code: "Auth.InvalidToken", status: 401 },
  ],
  generic: [{ code: "NOT_FOUND", status: 404 }],
};
const SAAS_API = { codes: [{ code: "Auth.InvalidToken", status: 401 }, { code: "CreateWebhook.InvalidBody", status: 400 }] };
const EXCEPTIONS = { codes: [{ code: "NETWORK", reason: "Made up by the console." }] };

// Runs the generator on the three inputs and returns its result and the output.
function generate({ core = CORE, saasApi = SAAS_API, exceptions = EXCEPTIONS } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "kaiten-error-codes-"));
  try {
    const paths = ["core.json", "saas-api.json", "exceptions.json", "error-codes.gen.ts"].map((name) => join(dir, name));
    writeFileSync(paths[0], JSON.stringify(core));
    writeFileSync(paths[1], JSON.stringify(saasApi));
    writeFileSync(paths[2], JSON.stringify(exceptions));
    const result = spawnSync(process.execPath, [generator, ...paths], { encoding: "utf8" });
    return { result, output: existsSync(paths[3]) ? readFileSync(paths[3], "utf8") : undefined };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("writes each source as a table and as a type", () => {
  const { result, output } = generate();
  assert.equal(result.status, 0, result.stderr);
  assert.match(output, /CORE_PROBLEM_CODES = \{\n {2}'Auth.InvalidToken': 401,\n {2}'CreateCustomer.SlugConflict': 409,\n\} as const;/);
  assert.match(output, /GENERIC_PROBLEM_CODES = \{\n {2}'NOT_FOUND': 404,\n\} as const;/);
  assert.match(output, /SAAS_API_PROBLEM_CODES = \{\n {2}'Auth.InvalidToken': 401,\n {2}'CreateWebhook.InvalidBody': 400,\n\} as const;/);
  assert.match(output, /EXCEPTION_PROBLEM_CODES = \{\n {2}'NETWORK': \{ reason: 'Made up by the console.' \},\n\}/);
  assert.match(output, /export type ProblemReason = /);
});

for (const [name, inputs, error] of [
  ["a code listed twice", { core: { ...CORE, codes: [...CORE.codes, CORE.codes[0]] } }, /CreateCustomer.SlugConflict is listed twice/],
  ["a code with two statuses in one list", { saasApi: { codes: [{ code: "A.B", status: 400 }, { code: "A.B", status: 404 }] } }, /A.B is listed twice/],
  ["a status that is not an error status", { core: { ...CORE, codes: [{ code: "A.B", status: 200 }] } }, /A.B has no HTTP error status/],
  ["an exception with no reason", { exceptions: { codes: [{ code: "NETWORK" }] } }, /NETWORK gives no reason/],
  ["an exception for a code the API answers", { exceptions: { codes: [{ code: "NOT_FOUND", reason: "x" }] } }, /NOT_FOUND is already in error-codes.json \(generic\)/],
  ["an exception under the test prefix", { exceptions: { codes: [{ code: "Test.Thing", reason: "x" }] } }, /reserved prefix "Test\."/],
  ["a missing list", { core: { codes: CORE.codes } }, /no "generic" array/],
]) {
  test(`fails on ${name}`, () => {
    const { result, output } = generate(inputs);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, error);
    assert.equal(output, undefined);
  });
}
