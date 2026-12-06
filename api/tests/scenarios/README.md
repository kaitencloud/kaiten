# Shared scenarios

A scenario is a JSON file that says what the API answers to a sequence of calls. It is written once and played three times:

- by the Go test in [`../integrations/scenarios`](../integrations/scenarios), against the real handlers and Postgres;
- by the console's unit suite, `app/src/__tests__/shared-scenarios.test.ts`, against the mock that answers in place of the API in the console's tests (`app/e2e/app/_support/model`, served by Mock Service Worker);
- by the authenticated stack, `app/e2e/stack/shared-scenarios.stack.spec.ts`, against the real API behind the gateway (Envoy), with the configuration of the stack and a real token, and no browser.

The mock is hand-written and could drift from the API without any test noticing. A scenario ties them together on what the console depends on: the order in which an operation refuses, the HTTP status and problem code of each refusal, and the few fields of a success that the console recomputes.

**The API wins.** When its behaviour changes, the Go side of a scenario fails and the scenario is updated to say what the API now does. The console side then fails until the mock follows. Only the mock's side can declare a deviation (below), never the API's: the Go test and the stack play the API's answers, and the stack fails when the gateway or the configuration makes the API answer otherwise than the Go test saw.

## What a scenario anchors

Anchor:

- the HTTP status, and the problem `code` of a refusal;
- `errors[]` entries (`location`, `value`) when the console reads them;
- selected fields of the body: the amounts of an invoice, the status of a voucher, a verdict;
- headers, such as `Retry-After`.

Never anchor `detail`, `title`, messages, labels, ids, slugs or timestamps: they differ between the API and the mock by design, and a scenario that compared them would fail for no reason. Ids and slugs travel between steps in variables (below).

A scenario earns its place by pinning a decision that is easy to get wrong in a second implementation: the order in which two faults of one request are refused, which state wins over another, a rounding mode. Do not add one for a refusal that a single unit test of the mock already covers.

## The file

One file per scenario in this folder, named after it: `subscribe-refusals.json` has `"name": "subscribe-refusals"`. One step per line, so that a change reads as a one-line diff.

```json
{
  "name": "subscribe-refusals",
  "doc": "What the scenario anchors, in a sentence or two.",
  "setup": [
    {"call": "POST /customers", "body": {"name": "acme", "billingEmail": "billing@acme.test"}, "save": {"acme.id": "id"}}
  ],
  "steps": [
    {"call": "POST /instances/nope/billing", "body": {"basePriceId": "{price.id}"}, "expect": {"status": 404, "code": "SubscribeInstance.InstanceNotFound"}}
  ]
}
```

| Field | Where | Meaning |
| --- | --- | --- |
| `name` | scenario | The file name without `.json`. |
| `doc` | scenario | Required. Says what the scenario anchors. |
| `skip` | scenario | `{"side": "mock", "reason": "..."}`: the console does not play the scenario. See below. The Go test and the stack always play it. |
| `setup` | scenario | Steps that build the world. They are not compared: any 2xx passes, anything else fails the scenario. They take no `expect`. |
| `steps` | scenario | The steps that are compared. At least one. |
| `call` | step | `"METHOD /path"`, the path relative to `/api`, as the console calls it. The path may carry a query string and `{variables}`. |
| `body` | step | The JSON request body. Strings may carry `{variables}`. |
| `save` | step | `{"variable": "dotted.path"}`: after the call, the variable takes the value at that path of the response body (`id`, `activationInvoice.id`, `lines.0.type`). A variable's name is flat: it may contain dots (`acme.slug`) but is not a path. A step may save from a refusal too. |
| `expect` | step | Required on a step. See below. |
| `wait` | step | A whole number of seconds, 0 to 30, that pass before the call. See below. |
| `note` | step | Free text, printed when the step fails. Use it to say what the step proves. |
| `deviations` | step | See below. |

`{variable}` is replaced in `call`, in every string of `body`, and in every string of `expect`. A variable must have been saved by an earlier step: the file is refused otherwise. A step cannot read a variable it saves itself.

### `expect`

```json
{"status": 422, "code": "SubscribeInstance.StartAtInFuture", "errors": [{"value": {"rule": "ANNUAL_ONLY"}}], "body": {"lines.1.amount": -1499}, "headers": {"Retry-After": "60"}}
```

- `status` is required, always: a 200 where a 201 is expected must show. No "any 2xx" on a step.
- `code` is required when `status` is 400 or more, and only then. It is the `code` of the problem body. `errors` is reserved for refusals too.
- `errors` is a list matched by position: the first entry is compared with `errors[0]` of the response, and so on. Each entry is a subset of the response's. The response may carry more errors than the list names.
- `body` maps a dotted path of the response body to what it holds. A path walks object keys and array indexes (`lines.1.type`).
- `headers` maps a header name to its exact value. Names are case-insensitive.

How values are compared, the same way on both sides:

- an object holds at least the keys the scenario names, each compared the same way;
- an array has exactly the length the scenario gives, and each element is compared in place (that is how `[]` proves a list is empty);
- numbers are compared as numbers; strings, booleans and `null` exactly;
- the string `"$present"` matches any value that is there and is not `null`: use it when the value varies but its absence would be a bug.

When the status is not the expected one, nothing else is compared.

Every field of `expect` is compared, on both sides. A key the format does not define is refused when the file is read, on both sides: a misspelled `"expcet"` would otherwise quietly disarm a check.

### `wait`

`"wait": 9` on a step means that nine seconds pass before its call. The Go side and the stack sleep for real. The console's runner advances the mock's clock, and nothing else: the mock reads the time only through `Date`. It is how a period that has ended is reached without touching the database. Every second of `wait` is a second of the Go suite and of the stack's, so use it only where time is the point of the scenario.

### `{startAtSoon}`

The runner provides one variable of its own. `{startAtSoon}` is a `startAt` for a MONTHLY subscription whose first period ends about eight seconds after the call: the runner's clock minus one calendar month (same day, same time of day), plus eight seconds, in UTC, as an RFC 3339 timestamp with whole seconds, read once at the moment the step runs (a step that holds it twice holds the same instant). The step after the subscription has about six seconds to run before the period ends, and a `"wait": 9` takes it past the end. The Go runner reads the database's clock, the one the server judges a `startAt` by; the stack's runner reads the clock of the machine it runs on, with the same formula; the console's runner reads its fixed clock.

A period ends one month after its start, clamped to the end of that month, so on a day the previous month does not have (the 29th to the 31st of a month that follows a shorter one) no start works. The Go test and the stack then skip the scenarios that use it, and say so. The console's runner reads a fixed clock and does not skip.

A scenario cannot `save` over `startAtSoon`.

### Deviations

A scenario describes the API. When the mock deliberately answers otherwise, or the gap is too large to close in the change at hand, the step carries a deviation:

```json
{"call": "POST /x", "expect": {"status": 409, "code": "X.Conflict"},
 "deviations": [{"side": "mock", "expect": {"status": 422, "code": "X.Invalid"}, "reason": "Why the mock answers that."}]}
```

- Only `"side": "mock"` exists. The API is right by definition, and the Go side ignores deviations.
- `expect` replaces the step's `expect` in full, on the mock's side.
- `reason` is required. Name the function, not a line number, and say what closes the gap.
- A deviation that has become useless fails the console's test: when the mock answers what the API answers, the step says "delete the deviation".
- At most one deviation per step.

Prefer fixing the mock. Declare a deviation for a gap that is deliberate, or too large for the change at hand.

`skip` does the same at the scale of a scenario: the console does not play it, and its test prints the reason in its output. The Go side and the stack always play it.

## Playing the scenarios

```bash
cd api
go test ./tests/integrations/scenarios/... -count=1                    # all of them
go test ./tests/integrations/scenarios/... -count=1 -run TestScenarios/boundary-pending
SCENARIOS_DIR=/path/to/drafts go test ./tests/integrations/scenarios/... -count=1 -run TestScenarios
```

`SCENARIOS_DIR` points the test at another folder, to play a scenario being drafted. The suite starts a Postgres container, as the other integration tests do, and runs with the others in the `integration` shard of `go-ci`. Changing a file here also runs the console's suite (`app-ci`).

The console's side runs with the rest of `app/`'s unit tests: `pnpm run test` from `app/`.

The stack's side is a spec of the authenticated stack suite, which builds an isolated Docker Compose stack and needs Docker:

```bash
cd app
pnpm run test:e2e:stack                                  # the whole stack suite, scenarios included
pnpm run test:e2e:stack shared-scenarios                 # the scenarios only
pnpm run test:e2e:stack shared-scenarios -g boundary-pending
SCENARIOS_DIR=/path/to/drafts pnpm run test:e2e:stack shared-scenarios
```

It runs on the pull requests that touch the stack, and every night on `main`, where a failure files an issue (`.github/workflows/app-stack.yml`).

### On the stack

The spec uses Playwright's `request` and no page, sends the calls to `/api` behind the gateway with the token of the stack's first user, and compares each step with the API's side of the expectation, as the Go runner does: a deviation belongs to the mock and is ignored. The reading of the files and the comparison are the console runner's, written once in `app/e2e/app/_support/shared-scenarios`.

- **The world is built over REST**, `setup` as it is written, as on the Go side.
- **Nothing resets the database between scenarios**, or between two runs against a stack that lives on, and the same names recur from one file to another (a customer `acme`, an entitlement `tokens`, a voucher code). So before it plays a scenario the runner renames what the scenario creates, for the run: a name and a slug of a customer, license, entitlement, add-on or instance take a suffix, a voucher code keeps its length, its separators and the case of its letters and changes its last letters and digits (the API reads a code's length and spelling, and a scenario pins both), and the new names follow the old ones into the paths, the bodies and the expectations. What the scenario asserts is not changed: a slug a scenario never creates (`nope`, `nobody`) is left alone, so it stays unknown. See `app/e2e/stack/scenario-isolation.ts`.
- **The stack's API runs as the Go test's does**: billing on, no payment provider, and the period-close and invoice-push jobs off (`app/scripts/test-stack.mjs`), so that a period closes only when a spec closes it.

## Rules for the scenarios and their runner

- **Never `t.Parallel`.** The scenarios share one server and one database, which is reset between them.
- **Keep calls to `POST /vouchers/validate` few.** The server's rate limiter for them (60 a minute per principal) is not reset between scenarios, nor between the scenarios of the stack, which share one principal with its other specs.
- The world is built by `setup` over the same REST calls the console makes. The Go side plays them as they are; the console's runner replays a closed vocabulary of them against the mock's models, and fails naming the seed to add for a call it does not know. A scenario that needs a new setup call needs that vocabulary extended; the stack plays it as it is. The console's runner creates the entitlements first and the instances last, whatever their place in the setup, because the instances read the customers and licenses made before them: a setup step that reads a variable an instance saves must not come after it in the console's runner, so keep instances at the end of the setup.
- The API's server runs with billing on, no payment provider connected, and its background jobs off: a period is closed by nothing in a scenario, it only ends.
- **Create with names that the stack can rename.** A thing a scenario creates carries its `name`, and a `slug` or `code` when the scenario names one, in the body of the `POST` that creates it (`/customers`, `/licenses`, `/entitlements`, `/addons`, `/instances`, `/vouchers`), and is referred to afterwards by that same literal or by a saved variable. The stack renames from what the creating call says, so a slug that is never created in the file cannot be renamed. The stack renames a created `name` in the body of the call and not in an expectation: an expectation that needs a created thing's `name` reads it through a saved variable, never as a literal, or it fails on the stack and holds everywhere else.
- A scenario states what the API does, not what it should do. If the API's answer looks wrong, fix the API and the scenario together, in their own change.
