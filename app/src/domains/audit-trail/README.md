# Audit trail

The audit domain owns event labels/categories, aggregated queries, filters, CSV
export and audit UI. `audit-trail-events.ts` names contract events;
`audit-trail.utils.ts` categorizes/filters audit entries. Queries and components
have their own folders. The domain never owns a route.

`resolveEventReason` gives the reason an entry states beside its label: today,
an `INSTANCE_UPDATED` whose `licenseChangeReason` is `BILLING_FALLBACK`, the move
to the family's fallback license when a subscription ended (a cancellation, or a
trial that ended without a payment method). The global feed shows it in the
detail of a row, an instance's audit tab under the label and in its detail
dialog.

Generic day grouping and localized time labels are in `lib/feed-time.ts`, shared
directly with notification feeds, and tested in `lib/__tests__/feed-time.test.ts`
(local midnight, the days a clock changes, the units of a relative time). They use
the user's local calendar, separate from UTC entitlement windows; an instance's
audit tab counts and names its days in UTC, and its Today card follows. Notifications do not import the audit domain for
time formatting. Category/status tests and audit/notification E2E cover the
consumers; query/invalidation ownership is unchanged.

## The entries of one event

`globalAuditTrailQueryOptions` reads the newest entries of every event. A screen that follows one event, such as the changes of a limit or the refusals of a report, reads that event's own entries with `eventAuditTrailPageQueryOptions(eventName, { limit, cursor })`, one page of it, or `eventAuditTrailQueryOptions(eventName)`, all of it. Both send `GetEventAuditTrail` (`queries/event-audit-trail.queries.ts`), which passes `eventName`, `limit` and `cursor` to `organizationAuditTrails`:

- `eventName` is matched exactly and the API takes a single name: reading several events takes one request per name, and one more for each page of an event that has more than a page.
- `limit` is 200 when absent and 1000 at most. A page asked for alone asks for 200 (`EVENT_AUDIT_TRAIL_PAGE_LIMIT`); the walk of every page asks for 1000 (`EVENT_AUDIT_TRAIL_WALK_PAGE_LIMIT`) and follows `nextCursor` while `hasMore` is true (`fetchAllPages`, `@/lib/api/pagination`), which fails on a page that says more follow without a cursor rather than looping.
- The trail is kept for the organization's retention only: an event that is older is not there, and an empty answer does not say it never happened.

The read needs `read:organizations`, and the API refuses the whole document to a session without it. `useAuditTrailAccess()` says whether the session holds it, and `useEventAuditTrail(eventName)` reads the event's entries only for a session that does: it answers `pending`, `unavailable` (the scope is missing, or the read was refused or failed, with no retry) or `ready`. The console's document has a verbatim copy in the API's Go tests (`legitimateQueries` in `api/internal/infrastructure/http/graphql/handler_test.go`): change one and the other.

The mocked world answers it from the same model as the global feed (`AuditTrailAppModel.getEventAuditTrail`, `auditTrailOperations`), which serves pages as the API does.
