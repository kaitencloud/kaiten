# Instance signals

What the console says of an instance beyond what the instance is: when its license term ends, when a trial ends and what a subscription does next, how it is consuming, and when it last did something. The list of instances shows them in columns, with counts over them and filters, and a customer's page shows the figures of its instances. They are read from what the console already reads, so this domain asks for nothing of its own: the instance itself (`endLicenseDate`), its subscription (`useInstancesBilling`, `@/domains/billing`) and its standing (`useInstanceStandings`, `@/domains/instance-standing`). It never owns a page or a route.

## Structure

```txt
app/src/domains/instance-signals/
├── components/
│   ├── standing-period-control.tsx # 7, 30 or 90 days (a `SegmentedControl`); each period's tooltip and description say its window
│   ├── term-end-cell.tsx         # a term and its distance
│   ├── headline-meter.tsx        # "Seats: 45 of 50"
│   ├── signal-badges.tsx         # the signals of a customer to watch, or of one instance, as badges
│   ├── last-activity-text.tsx    # the last report or read, or what the window leaves unsaid
│   └── empty-cell.tsx            # a dash for the eye, words for a screen reader
├── hooks/
│   ├── use-instance-signals.ts   # the three reads joined, and which columns and counts they allow
│   └── use-distance-text.ts      # "in 12 days", "expired 6 days ago"
├── logic/
│   ├── days.ts                   # calendar days in UTC
│   ├── term.ts                   # open, expired, future (soon at 30 days or fewer)
│   ├── subscription-dates.ts     # the running trial, the next due date
│   ├── signals.ts                # one row per instance, and one predicate per count
│   ├── customer-figures.ts       # a customer's figures out of its instances' rows
│   ├── customer-watch.ts         # the signals of a customer, its level, the order of the customers
│   └── format.ts                 # a day, a moment, in UTC
└── index.ts
```

## Rules

- **Days are UTC calendar days**, whatever the zone of the machine: from today to a date, 0 for any moment of the same UTC day, negative once it is on a day gone by (`calendarDaysBetween`). Today is read once, when the page opens (`Date.now()`, which the tests fix with `useFixedDate`). The stories do not read it: they build the signals from fixtures at a fixed date, so what they show does not move with the day. Whether a date is behind us is decided from the instant, never from the day count (`termOf`, `useDistanceFrom`, `runningTrialOf`): a moment earlier today is "expired today", one later today is "today".
- **A term** (`termOf`) has three cases kept apart: no end date (`open`), over (`expired`, from the instant the end names: it is exclusive) and still to run (`future`, `soon` when it ends in `SOON_DAYS` (30) days or fewer, 30 included). The API always sends an end today, so `open` is the answer for one that is absent or does not read as a date.
- **The next due date** (`nextDueOf`) is a renewal or, when the subscription is set to cancel at the end of its period, its end (both the end of the period of an active subscription), or the date a subscription went past due. A trial, an ended subscription and an instance nobody subscribed have none. **A running trial** (`runningTrialOf`) is a subscription in `TRIAL`.
- **One predicate per count** (`matchesSignal`): it counts the instances (`countSignal`) and it narrows the list (the `signal` of the address and the filters of the columns, through `termFacetOf`), so a count and the rows it filters to are the same set. The counts are `expired`, `soon`, `trial`, `pastDue`, `atLimit`, `watch` and `silent`, and a count is only offered once its read is in (`availableSignals`).

## The customers to watch

`watchCustomers(instances, rowOf, reads)` (`logic/customer-watch.ts`) groups the signals of the instances by customer: one row per customer with an instance, with its signals (each with the instances that raise it), its level (`act`, `look` or `calm`), its worst status, worst standing, nearest term and last activity, ordered by level, then by what calls for an action, then for a look, then by name. The seven signals of an instance (`matchesSignal`) are raised by the same predicates as the counts of the list; an incident, a degraded status, an archived license version and an instance with no zone are read from the instance. `complete` says whether every read a signal comes from is in: when not, a customer with no signal has "no known signal", not "nothing to report".

Three things are product choices and are in one named place each, with a comment saying so: which facts are signals and their tone (`WATCH_SIGNAL_TONE`), the order of the statuses (`STATUS_SEVERITY`, a maintenance being shown and never counted as a signal) and the level a customer's signals give (`levelOf`). The lifecycle stage is not a signal: it is free text.

## The hook

`useInstanceSignals({ billing, range })` takes the billing read the page already holds and the period of the standing (30 days by default, so that the dashboard summary is read from its own cache entry), and answers:

- `billing` and `standing`, each with `columns` (its columns exist) and `isPending` (they hold a placeholder): the columns are there while the read is under way and are dropped, without a word, as soon as it is known that it cannot be had. The standing's token is read before the summary is asked for, so a session that may not read it never sees its columns come and go.
- `standing.canChoosePeriod` (the session may read the summary, which does not depend on a period having been read, so the period control is drawn from it and from the address, and never unmounts when a period loads or its read fails) and `standing.isRefreshing` (another period is being read and the readings, the window, the counts and the narrowing are the previous period's, kept in place). `standing.window` is the window of the readings in hand, and is null when there are none.
- `reads` (which reads are in) and `keys` (the counts that can be shown), `rowOf(instance)` (the signals of one instance, kept until the list gives the instance again) and `now`.

## Public API

`app/src/domains/instance-signals/index.ts`: the components above (`StandingPeriodControl`, `TermEndCell`, `HeadlineMeter`, `LastActivityText`, `SignalBadges`, `EmptyCell`), `useInstanceSignals`, `useDistanceText`, `useDistanceFrom`, `termOf`, `termSortKey`, `nextDueOf`, `runningTrialOf`, `dateSortKey`, `buildSignalRow`, `matchesSignal`, `countSignal`, `availableSignals`, `termFacetOf`, `SIGNAL_KEYS`, `customerFigures`, `watchCustomers`, `instanceWatchSignals`, `WATCH_SIGNAL_KINDS`, `WATCH_SIGNAL_TONE`, `STATUS_SEVERITY`, `CUSTOMER_LEVELS`, `calendarDaysBetween`, `formatUtcDay`, `formatUtcMoment` and their types. Its text is under `Features.InstanceSignals`, and that of `SignalBadges` under `Pages.Customers.Watch`, with the words of the view it was made for.

## Tests

`__tests__/`: `term-end-cell.test.tsx` and `standing-period-control.test.tsx` (the control in each case: the pressed state, and the tooltip and description of the selected period, of a cached one and of one not loaded, with the retention variants), `term.test.ts` (the three cases, the boundary days, UTC against the clock), `subscription-dates.test.ts` (the three forms of the next due date, the trial), `signals.test.ts` (each count equal to the rows its predicate filters to, and which counts drop without which read), `customer-figures.test.ts`, `signal-badges.test.tsx` (the groups, the instances named, no signal and no known signal), `customer-watch.test.ts` (each signal alone and the level it gives, the order of the statuses, a maintenance shown and not counted, the order of the customers, every missing read, an instance the summary does not list, a customer with no instance) and `use-instance-signals.test.tsx` (the reads joined, the columns and counts that drop without billing and without the standing, a refused summary, a session without a scope).
