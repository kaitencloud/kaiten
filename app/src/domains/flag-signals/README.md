# Flag signals

What the console says of a feature flag beyond what the flag is: what it serves at an instant, the signals that ask for a look and the rank they give it, the dated rollouts of a set of flags, and the beta stage its metadata names. The feature flags pages and the dashboard read it, and so does the page of a Feature, which shows the stage of each flag it is linked to. Everything here reads the configuration and what the caller brings (the evaluations of a dashboard summary, the vouchers): no CEL is evaluated, and no request is sent.

## Structure

```txt
app/src/domains/flag-signals/
├── components/
│   ├── beta-stage-label.tsx    # the stage a flag's metadata names, as its label
│   ├── flag-link.tsx           # the name of a flag, as a link to its page
│   └── flag-signal-badges.tsx  # the named signals and their explanations
├── logic/
│   ├── beta-stage.ts           # the beta stage, a convention over a flag's metadata: reading it, setting it, the copy shown to customers
│   ├── flag-serving.ts         # what a rule or a default serves at an instant
│   ├── flag-evaluations.ts     # the evaluations per flag of a summary
│   ├── flag-signals.ts         # one predicate per signal, its weight, the rank and the counts
│   ├── rollout-calendar.ts     # the dated rollouts of a set of flags, in order, and the next thirty days
│   └── rollout-text.ts         # a rollout in words
└── index.ts
```

## Rules

- **An instant is given, never read.** Each function takes a `Date`; a page captures one when it opens.
- **A signal has one predicate and one weight** (`SIGNALS`). The count of a filter and the rows it keeps come from the same predicate. [Feature flags](../../features/feature-flags/README.md) says what each reading means.
- **A select of stages has one "not a beta" choice, `NOT_A_BETA`.** The flag's form and its Overview card import it from here, and no feature declares a copy of it.
- **A missing read is not a zero.** Without the evaluations no flag is "never evaluated"; without the vouchers none is granted by one, and a variant only a voucher serves then reads as unused: say so beside the signal, or leave it out, where the vouchers could not be read.

## Public API

`app/src/domains/flag-signals/index.ts`. Its texts are under `Pages.FeatureFlags.Attention` and `Pages.FeatureFlags.Calendar`.

## Tests

`__tests__/`: `beta-stage.test.ts` and `beta-stage-label.test.tsx` (the stages the convention names, what is not a stage, the label in both languages), `flag-serving.test.ts` and `dated-rollout.test.ts` (boundary instants, weights, defaults, disabled rules), `flag-signals.test.ts` (the policy, counts equal to the rows they filter to, rank ties), `rollout-calendar.test.ts` (the order of the rollouts, the days, the next thirty). The fixtures are `@/test-fixtures/rollout-fixtures`, which the calendar's view shares.
