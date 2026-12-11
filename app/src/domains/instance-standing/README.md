# Instance standing

The standing of an instance, as the dashboard summary computes it: _at limit_ when a meter refuses the next usage report, _watch_ when one is above its warning threshold, _silent_ when the instance neither reported usage nor read an entitlement, _healthy_ otherwise. The API ranks every meter of the instance, so the word and the meter behind it (the headline) come as they are; this domain never recomputes them. The dashboard's fleet, the lists of instances and the customer pages show it, which is why it is a domain: a feature may not import another feature. The domain never owns a page or a route.

## Structure

```txt
app/src/domains/instance-standing/
├── components/standing-badge.tsx        # the standing as a tinted badge
├── hooks/
│   ├── use-dashboard-summary-access.ts  # may the session read the summary?
│   └── use-instance-standings.ts        # the readings, or "not yet", or "unavailable"
├── logic/
│   ├── standing.ts                      # Standing, the order of attention, the fleet, the counts
│   └── readings.ts                      # the summary → one reading per instance, and its window
├── queries/dashboard-summary.ts         # dashboardSummaryQueryOptions(range)
└── index.ts
```

## Data

**One request, shared.** `dashboardSummaryQueryOptions(range)` (`GET /dashboard/summary?range=7d|30d|90d`) spreads the options the generated client builds, so its key is the generated one with the period in it. Every reader of a period shares one cache entry: a page that reads the standing for itself costs nothing when the dashboard has read the same period a minute ago, and the entry stays fresh for a minute. Nothing invalidates it.

**A period that is not in use.** `useCachedStandingWindow(range)` gives the window of a period whose summary is already in the cache, and null otherwise; it never asks for it (`enabled: false`), and follows the cache once the period is read. The period control uses it to say what each period covers.

**The reading of an instance.** `readInstanceStandings(summary)` turns `usageReports.byInstance` into an `InstanceReading` per instance (standing, headline meter, `lastReportAt`, `lastReadAt`, `silent`, and the counts of accepted and refused reports), found by slug with `readingOf`, and the `StandingWindow` it was computed over: the period, the dates from which the accepted usage reports (`usageHistoryFrom`) and the refused reports and entitlement reads (`auditTrailFrom`) were read, and the calendar days each record covers. An organization keeps each record for its own retention, so a window can be shorter than the period.

`lastReportAt` and `lastReadAt` are null when the last event is older than that window, not when there never was one. A screen says "nothing since" the start of the window (`StandingWindow.coveredFrom`, the later of the two starts, so it holds whichever record is meant), never "never". `lastActivityAt(reading)` is the later of the two events, or null for that case.

**The gate.** The summary needs `read:customers`, `read:instances` and `read:licenses` together (`OPERATION_SCOPES.getDashboardSummary`); the API answers 403 otherwise. A session that may list instances with `read:instances` alone must not see an error or a broken page, so a page that adds the standing to something else reads it through `useInstanceStandings(range)`, never with a query of its own:

- It sends nothing until the token has been read and holds the three scopes (`useDashboardSummaryAccess`). A token that does not say which scopes it carries is given the benefit of the doubt, and the refusal of the API is the answer.
- It does not retry a refusal or a failure.
- It answers `{ status: 'pending' }`, `{ status: 'unavailable' }` or `{ status: 'ready', isRefreshing, window, readings, readingOf }`. `unavailable` is one state for the missing scope, the refusal and the failure: the page draws without the standing and shows no error, as the Billing column does for a session that cannot read billing (`useInstancesBilling`, `@/domains/billing`). A read that fails after one has succeeded keeps the last readings. Changing the period keeps the previous period's readings in place while the next one is read (`placeholderData: keepPreviousData`, `isRefreshing: true`, and `window.range` says which period they are of), so that nothing a page drew from them goes away and comes back; a period whose read is refused or fails is `unavailable`, and the page keeps the control that chooses the period, so another can be asked for.

The dashboard itself reads the summary with `useSuspenseQuery`, a loader and its route error component: its behaviour is its own.

## Public API

`app/src/domains/instance-standing/index.ts`:

- `dashboardSummaryQueryOptions(range)`, `DASHBOARD_SUMMARY_RANGES`, `DEFAULT_DASHBOARD_SUMMARY_RANGE`, `DashboardSummaryRange`.
- `useInstanceStandings(range?)`, `useDashboardSummaryAccess()` and their types.
- `readInstanceStandings(summary)`, `lastActivityAt(reading)` and the types `InstanceReading`, `InstanceReadings` and `StandingWindow`.
- `StandingBadge`.
- `buildFleet`, `countStandings`, `STANDING_ORDER` and the types `Standing` and `FleetRow`: the dashboard's rows, ordered by what needs attention first.

Its text is under `Features.InstanceStanding` (`standing.atLimit`, `watch`, `healthy`, `silent`).

## Tests

`__tests__/`: `standing.test.ts` (the order of the fleet and the counts), `readings.test.ts` (the reading by slug, the window and the later of two events) and `use-instance-standings.test.tsx` (the gate for each missing scope, the unavailable state for a refusal and for a failure, no retry, the shared cache entry).
