import type { AuditEventName } from './audit-trail-events';
import { getAuditDisplayName } from '@/lib/detail';
import { groupItemsByDay } from '@/lib/feed-time';
import type {
  AuditDayGroup,
  AuditEventCategory,
  AuditFilters,
  AuditTimeRange,
  AuditTrailOption,
  GlobalAuditEntry,
} from './audit-trail.types';

// Events whose status is decided by what they mean, not by how they end.
// Labels come from audit-trail-events.
//
// A `warning` tells a user that an entitlement's usage is approaching, at or
// past its limit, while the API still accepts the usage. Three events say so:
//
// - INSTANCE_ENTITLEMENT_USAGE_WARNING_THRESHOLD_REACHED: usage crossed the
//   entitlement's early-warning percentage, below the cap;
// - INSTANCE_ENTITLEMENT_USAGE_REACHED: usage equals the cap exactly, so the
//   next report is refused (hard limit) or starts an overage (soft limit);
// - INSTANCE_ENTITLEMENT_CAP_EXCEEDED: a soft limit took a report above the
//   cap and kept it, the overage included.
//
// Three billing events warn too, each for a reason of its own:
//
// - INSTANCE_INVOICE_HELD: a period closed into an invoice held as a draft,
//   because the usage journal it was measured from failed a consistency
//   check. It is neither issued nor handed off until someone releases or
//   recomposes it;
// - INSTANCE_INVOICE_RECONCILIATION_MISMATCH: the payment provider holds
//   amounts that differ from Kaiten's, and Kaiten never corrects itself:
//   someone voids and recomposes the invoice;
// - CUSTOMER_PAYMENT_METHOD_EXPIRING: a customer's card ends within 30 days,
//   and automatic collection fails once it has, unless it is replaced.
//
// A refusal is not a warning: ENTITLEMENT_USAGE_REPORT_REJECTED and
// CUSTOMER_CREATION_REJECTED read as rejected. So does a payment provider
// connection that was lost, BILLING_PROVIDER_CONNECTION_LOST: nothing reaches the
// provider until the organization connects it again, and `lost` is no hint.
//
// A completed checkout is named too, since `completed` is not one of the last words that
// read as accepted: a visitor with no account bought something, and the customer and the
// instance exist now. Its siblings read as a plain read: a checkout started is a
// request, and one abandoned is a visitor who left, which no one refused.
//
// Nor is a revocation a refusal: INSTANCE_VOUCHER_REVOKED is a person taking a
// redemption back, PUBLISHABLE_KEY_REVOKED a person retiring a key, and
// INSTANCE_ENTITLEMENT_EXCEPTION_REVOKED a person ending an exception, removals
// like a deletion, so they read as a plain read rather than as rejected from
// their last word.
const KNOWN_CATEGORIES = {
  CHECKOUT_SESSION_COMPLETED: 'accepted',
  ENTITLEMENT_VALUE_GET: 'read',
  ENTITLEMENT_USAGE_REPORT_ACCEPTED: 'accepted',
  ENTITLEMENT_USAGE_REPORT_REJECTED: 'rejected',
  BILLING_PROVIDER_CONNECTION_LOST: 'rejected',
  INSTANCE_ENTITLEMENT_USAGE_WARNING_THRESHOLD_REACHED: 'warning',
  INSTANCE_ENTITLEMENT_USAGE_REACHED: 'warning',
  INSTANCE_ENTITLEMENT_CAP_EXCEEDED: 'warning',
  INSTANCE_INVOICE_HELD: 'warning',
  INSTANCE_INVOICE_RECONCILIATION_MISMATCH: 'warning',
  CUSTOMER_PAYMENT_METHOD_EXPIRING: 'warning',
  INSTANCE_VOUCHER_REVOKED: 'read',
  PUBLISHABLE_KEY_REVOKED: 'read',
  INSTANCE_ENTITLEMENT_EXCEPTION_REVOKED: 'read',
} as const satisfies Partial<Record<AuditEventName, AuditEventCategory>>;

// Any other event is coloured from its last word, so that failures read red and
// completions read green, and defaults to the neutral "read" tone. Among the
// events of the contract, only the `_CREATED`, `_DEPLOYED`, `_ASSIGNED` and
// `_FAILED` ones and `CUSTOMER_CREATION_REJECTED` reach a hint (a payment
// provider that failed a sync, a push or a payment reads red); the rest are
// there for an event newer than this build, which the API can emit before the
// console has its label (see humanizeEventName). There is no hint for `warning`: no event ends
// the way a warning would, and a guessed ending would be as likely to mislabel
// an event as to catch one. A warning is named in KNOWN_CATEGORIES.
const REJECTED_HINTS = [
  'rejected',
  'failed',
  'revoked',
  'suspended',
  'denied',
  'error',
];
const ACCEPTED_HINTS = [
  'accepted',
  'succeeded',
  'assigned',
  'created',
  'invited',
  'deployed',
];

// A hint matches the whole last word of the name, not its last letters:
// `LICENSE_ENTITLEMENT_UNASSIGNED` ends in `unassigned`, which is not
// `assigned`, so it reads like the other removals (`_DELETED`, `_ARCHIVED`).
const matchesHint = (eventName: string, hints: string[]): boolean =>
  hints.includes(eventName.toLowerCase().split(/[_.]/).pop() ?? '');

const isKnownEvent = (
  eventName: string,
): eventName is keyof typeof KNOWN_CATEGORIES =>
  Object.hasOwn(KNOWN_CATEGORIES, eventName);

export const getEventCategory = (eventName: string): AuditEventCategory => {
  if (isKnownEvent(eventName)) {
    return KNOWN_CATEGORIES[eventName];
  }
  if (matchesHint(eventName, REJECTED_HINTS)) {
    return 'rejected';
  }
  if (matchesHint(eventName, ACCEPTED_HINTS)) {
    return 'accepted';
  }
  return 'read';
};

export const isToday = (timestamp: string): boolean => {
  const date = new Date(timestamp);
  const now = new Date();

  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
};

const RANGE_MS: Record<Exclude<AuditTimeRange, 'all'>, number> = {
  '24h': 86_400_000,
  '7d': 7 * 86_400_000,
  '30d': 30 * 86_400_000,
};

export const isWithinRange = (
  timestamp: string,
  range: AuditTimeRange,
  now: number = Date.now(),
): boolean => {
  if (range === 'all') {
    return true;
  }
  return now - new Date(timestamp).getTime() <= RANGE_MS[range];
};

export const buildEventOptions = (
  entries: GlobalAuditEntry[],
  getEventLabel: (eventName: string) => string,
): AuditTrailOption[] =>
  [...new Set(entries.map((entry) => entry.eventName))]
    .map((value) => ({ label: getEventLabel(value), value }))
    .sort((left, right) => left.label.localeCompare(right.label));

export const buildInstanceOptions = (
  entries: GlobalAuditEntry[],
): AuditTrailOption[] => {
  const labelBySlug = new Map<string, string>();
  for (const entry of entries) {
    if (entry.instanceSlug != null) {
      labelBySlug.set(
        entry.instanceSlug,
        entry.instanceName ?? entry.instanceSlug,
      );
    }
  }
  return [...labelBySlug.entries()]
    .map(([value, label]) => ({ label, value }))
    .sort((left, right) => left.label.localeCompare(right.label));
};

export const buildCustomerOptions = (
  entries: GlobalAuditEntry[],
): AuditTrailOption[] =>
  [
    ...new Set(
      entries
        .map((entry) => entry.customerName)
        .filter((name): name is string => name != null),
    ),
  ]
    .map((value) => ({ label: value, value }))
    .sort((left, right) => left.label.localeCompare(right.label));

export const DEFAULT_AUDIT_FILTERS: AuditFilters = {
  search: '',
  status: 'all',
  eventType: 'all',
  instance: 'all',
  customer: 'all',
  range: 'all',
};

export const hasActiveAuditFilters = (filters: AuditFilters): boolean =>
  filters.search.length > 0 ||
  filters.status !== 'all' ||
  filters.eventType !== 'all' ||
  filters.instance !== 'all' ||
  filters.customer !== 'all' ||
  filters.range !== 'all';

export const filterAuditEntries = (
  entries: GlobalAuditEntry[],
  filters: AuditFilters,
  getEventLabel: (eventName: string) => string,
): GlobalAuditEntry[] =>
  entries.filter((entry) => {
    if (!isWithinRange(entry.timestamp, filters.range)) {
      return false;
    }
    if (
      filters.status !== 'all' &&
      getEventCategory(entry.eventName) !== filters.status
    ) {
      return false;
    }
    if (filters.eventType !== 'all' && entry.eventName !== filters.eventType) {
      return false;
    }
    if (filters.instance !== 'all' && entry.instanceSlug !== filters.instance) {
      return false;
    }
    if (filters.customer !== 'all' && entry.customerName !== filters.customer) {
      return false;
    }
    if (!filters.search) {
      return true;
    }

    const normalizedQuery = filters.search.toLowerCase();
    const haystack = [
      entry.eventName,
      getEventLabel(entry.eventName),
      entry.instanceName,
      entry.instanceSlug,
      entry.customerName,
      getAuditDisplayName({ actor: entry.actor }),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    return haystack.includes(normalizedQuery);
  });

export const groupEntriesByDay = (
  entries: GlobalAuditEntry[],
  makeHeading: (timestamp: string) => string,
): AuditDayGroup[] =>
  groupItemsByDay(entries, (entry) => entry.timestamp, makeHeading);
