import Papa from 'papaparse';
import { describe, expect, it } from 'vite-plus/test';

import { buildAuditTrailCsv } from '../audit-trail-export';
import { AUDIT_EVENT_LABEL_KEYS } from '../audit-trail-events';
import type { AuditFilters, GlobalAuditEntry } from '../audit-trail.types';
import {
  DEFAULT_AUDIT_FILTERS,
  filterAuditEntries,
  getEventCategory,
} from '../audit-trail.utils';

// The status of every event of the contract. Each list is a decision: adding
// an event to one, or to `KNOWN_CATEGORIES`, is a product call, and an event
// that moves between lists changes the stat cards, the status filter, the badge
// and the CSV export. Every event not listed reads as a plain read.

// An entitlement's usage is approaching, at or past its limit, while the API
// still accepts the usage; an invoice is held, neither issued nor handed off,
// until someone releases or recomposes it; its amounts differ at the payment
// provider; or a customer's payment method is about to expire.
const WARNING_EVENTS = [
  'CUSTOMER_PAYMENT_METHOD_EXPIRING',
  'INSTANCE_ENTITLEMENT_CAP_EXCEEDED',
  'INSTANCE_ENTITLEMENT_USAGE_REACHED',
  'INSTANCE_ENTITLEMENT_USAGE_WARNING_THRESHOLD_REACHED',
  'INSTANCE_INVOICE_HELD',
  'INSTANCE_INVOICE_RECONCILIATION_MISMATCH',
];

// Something was taken, created or put in place.
const ACCEPTED_EVENTS = [
  'ADDON_CREATED',
  'ADDON_ENTITLEMENT_ASSIGNED',
  'ADDON_PRICE_CREATED',
  'CHECKOUT_SESSION_COMPLETED',
  'COMPONENT_CREATED',
  'CUSTOMER_CREATED',
  'DEPLOYMENT_ZONE_CREATED',
  'ENTITLEMENT_CREATED',
  'ENTITLEMENT_GROUP_CREATED',
  'ENTITLEMENT_USAGE_REPORT_ACCEPTED',
  'FEATURE_CREATED',
  'FEATURE_FLAG_CREATED',
  'INSTANCE_CREATED',
  'INSTANCE_DEPLOYED',
  'INSTANCE_ENTITLEMENT_EXCEPTION_CREATED',
  'LICENSE_CONVERSION_RULE_CREATED',
  'LICENSE_CREATED',
  'LICENSE_ENTITLEMENT_ASSIGNED',
  'LICENSE_FAMILY_CREATED',
  'LICENSE_PRICE_CREATED',
  'METADATA_FIELD_CREATED',
  'MODEL_CREATED',
  'PUBLISHABLE_KEY_CREATED',
  'RELEASE_CREATED',
  'RELEASE_DEPLOYED',
  'VOUCHER_CREATED',
];

// The API refused, or the payment provider failed what was asked of it.
const REJECTED_EVENTS = [
  'BILLING_PROVIDER_CONNECTION_LOST',
  'BILLING_PROVIDER_SYNC_FAILED',
  'CUSTOMER_CREATION_REJECTED',
  'ENTITLEMENT_USAGE_REPORT_REJECTED',
  'INSTANCE_INVOICE_PAYMENT_FAILED',
  'INSTANCE_INVOICE_PUSH_FAILED',
];

const eventsWithStatus = (category: string) =>
  Object.keys(AUDIT_EVENT_LABEL_KEYS)
    .filter((eventName) => getEventCategory(eventName) === category)
    .sort();

const entry = (id: string, eventName: string): GlobalAuditEntry => ({
  id,
  eventName,
  eventType: `com.kaiten.test.v1.${eventName.toLowerCase()}`,
  timestamp: '2026-09-30T10:00:00.000Z',
});

const withStatus = (status: string): AuditFilters => ({
  ...DEFAULT_AUDIT_FILTERS,
  status,
});

const label = (eventName: string) => eventName;

describe('event status', () => {
  it('reads as a warning exactly the events that ask for attention', () => {
    expect(eventsWithStatus('warning')).toEqual(WARNING_EVENTS);
  });

  it('reads as accepted exactly the events that took or created something', () => {
    expect(eventsWithStatus('accepted')).toEqual(ACCEPTED_EVENTS);
  });

  it('reads as rejected exactly the events where the API or the provider failed', () => {
    expect(eventsWithStatus('rejected')).toEqual(REJECTED_EVENTS);
  });

  it.each([
    // A refusal is not a warning: the usage was not taken.
    ['ENTITLEMENT_USAGE_REPORT_REJECTED', 'rejected'],
    ['CUSTOMER_CREATION_REJECTED', 'rejected'],
    // The report that sits next to a soft-limit overage is still accepted.
    ['ENTITLEMENT_USAGE_REPORT_ACCEPTED', 'accepted'],
    // Whether a status change is bad news depends on the new status, which
    // the name does not carry.
    ['INSTANCE_STATUS_CHANGED', 'read'],
    ['INSTANCE_ENTITLEMENT_USAGE_PERIOD_ROLLED_OVER', 'read'],
    ['ENTITLEMENT_VALUE_GET', 'read'],
    // An unassignment is a removal like a deletion, not the opposite of an
    // assignment: `unassigned` is not the word `assigned`.
    ['LICENSE_ENTITLEMENT_UNASSIGNED', 'read'],
    ['LICENSE_ENTITLEMENT_ASSIGNED', 'accepted'],
    // A revoked redemption was taken back by a person, not refused by the
    // API: it reads like a removal, not from its last word.
    ['INSTANCE_VOUCHER_REVOKED', 'read'],
    // A revoked key was retired by a person, not refused by the API.
    ['PUBLISHABLE_KEY_REVOKED', 'read'],
    // So was a revoked exception.
    ['INSTANCE_ENTITLEMENT_EXCEPTION_REVOKED', 'read'],
    // A resource the vendor forgot is a removal like any deletion, not an alert.
    ['INSTANCE_ENTITLEMENT_RESOURCE_DELETED', 'read'],
    // A visitor bought, and the customer exists now; one who started or left did
    // nothing the API refused.
    ['CHECKOUT_SESSION_COMPLETED', 'accepted'],
    ['CHECKOUT_SESSION_STARTED', 'read'],
    ['CHECKOUT_SESSION_ABANDONED', 'read'],
  ])('reads %s as %s', (eventName, category) => {
    expect(getEventCategory(eventName)).toBe(category);
  });

  // An event newer than the build is coloured from its last word, and is never
  // guessed to be a warning.
  it.each([
    ['WIDGET_REJECTED', 'rejected'],
    ['WIDGET_FAILED', 'rejected'],
    ['WIDGET_REVOKED', 'rejected'],
    ['WIDGET_SUSPENDED', 'rejected'],
    ['WIDGET_DENIED', 'rejected'],
    ['WIDGET_ERROR', 'rejected'],
    ['WIDGET_ACCEPTED', 'accepted'],
    ['WIDGET_SUCCEEDED', 'accepted'],
    ['WIDGET_ASSIGNED', 'accepted'],
    ['WIDGET_CREATED', 'accepted'],
    ['WIDGET_INVITED', 'accepted'],
    ['WIDGET_DEPLOYED', 'accepted'],
    ['WIDGET_FROBNICATED', 'read'],
    ['WIDGET_WARNING', 'read'],
    ['WIDGET_THRESHOLD_REACHED', 'read'],
    ['WIDGET_DEGRADED', 'read'],
  ])('reads the unknown event %s as %s', (eventName, category) => {
    expect(getEventCategory(eventName)).toBe(category);
  });

  // A hint is a whole word: the undoing of a hinted action does not share the
  // colour of the action.
  it.each([
    'WIDGET_UNASSIGNED',
    'WIDGET_UNCREATED',
    'WIDGET_UNDEPLOYED',
  ])('does not read %s from the tail of its last word', (eventName) => {
    expect(getEventCategory(eventName)).toBe('read');
  });

  it('does not take an Object.prototype member for a mapped event', () => {
    expect(getEventCategory('constructor')).toBe('read');
    expect(getEventCategory('toString')).toBe('read');
  });
});

describe('status shown across the audit trail', () => {
  const entries = [
    entry('1', 'INSTANCE_ENTITLEMENT_USAGE_WARNING_THRESHOLD_REACHED'),
    entry('2', 'INSTANCE_ENTITLEMENT_CAP_EXCEEDED'),
    entry('3', 'INSTANCE_ENTITLEMENT_USAGE_REACHED'),
    entry('4', 'ENTITLEMENT_USAGE_REPORT_REJECTED'),
    entry('5', 'ENTITLEMENT_USAGE_REPORT_ACCEPTED'),
    entry('6', 'FEATURE_FLAG_UPDATED'),
  ];

  it('filters the warning status down to the warning events', () => {
    const ids = filterAuditEntries(entries, withStatus('warning'), label).map(
      ({ id }) => id,
    );

    expect(ids).toEqual(['1', '2', '3']);
  });

  it('keeps the warning events out of the other statuses', () => {
    for (const status of ['accepted', 'rejected', 'read']) {
      const names = filterAuditEntries(entries, withStatus(status), label).map(
        ({ eventName }) => eventName,
      );

      expect(names.filter((name) => WARNING_EVENTS.includes(name))).toEqual([]);
    }
  });

  it('exports the same status the filter uses', () => {
    const rows = Papa.parse<Record<string, string>>(
      buildAuditTrailCsv(entries, label),
      { header: true },
    ).data;

    expect(
      rows.filter((row) => row.status === 'warning').map((row) => row.id),
    ).toEqual(['1', '2', '3']);
  });
});
