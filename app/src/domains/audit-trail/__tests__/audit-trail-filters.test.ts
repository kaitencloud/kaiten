import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { graphqlOperationHandler } from '@/e2e/msw/handler-factory';
import { TEST_ZONES, useTimeZone } from '@/test-fixtures/time-zone';
import type { AuditFilters, GlobalAuditEntry } from '../audit-trail.types';
import {
  DEFAULT_AUDIT_FILTERS,
  filterAuditEntries,
  groupEntriesByDay,
  isToday,
  isWithinRange,
} from '../audit-trail.utils';
import { featureFlagAuditTrailQueryOptions } from '../queries/global-audit-trail.query-options';

const NOW = Date.parse('2026-10-07T12:00:00.000Z');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** A moment `ms` before the fixed now. */
const ago = (ms: number) => new Date(NOW - ms).toISOString();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('isWithinRange', () => {
  it('keeps everything for all, whatever the age or the date', () => {
    expect(isWithinRange(ago(400 * DAY), 'all')).toBe(true);
    expect(isWithinRange(ago(-400 * DAY), 'all')).toBe(true);
    expect(isWithinRange('not a date', 'all')).toBe(true);
  });

  it.each([
    ['24h', DAY],
    ['7d', 7 * DAY],
    ['30d', 30 * DAY],
  ] as const)('keeps an entry of exactly %s and drops one a millisecond older', (range, span) => {
    expect(isWithinRange(ago(span), range)).toBe(true);
    expect(isWithinRange(ago(span - 1), range)).toBe(true);
    expect(isWithinRange(ago(span + 1), range)).toBe(false);
  });

  it('keeps an entry of the last minute in every range', () => {
    for (const range of ['24h', '7d', '30d'] as const) {
      expect(isWithinRange(ago(60_000), range)).toBe(true);
    }
  });

  it('keeps an entry of the present or of the future, a clock a little ahead of the API', () => {
    expect(isWithinRange(ago(0), '24h')).toBe(true);
    expect(isWithinRange(ago(-HOUR), '24h')).toBe(true);
  });

  it('keeps no entry whose date it cannot read, in any range but all', () => {
    expect(isWithinRange('not a date', '24h')).toBe(false);
    expect(isWithinRange('not a date', '30d')).toBe(false);
  });

  it('takes the ranges one inside the other: 7 d is not 24 h, nor 30 d', () => {
    const threeDays = ago(3 * DAY);
    expect(isWithinRange(threeDays, '24h')).toBe(false);
    expect(isWithinRange(threeDays, '7d')).toBe(true);
    const tenDays = ago(10 * DAY);
    expect(isWithinRange(tenDays, '7d')).toBe(false);
    expect(isWithinRange(tenDays, '30d')).toBe(true);
  });

  it('measures from the clock when it is given no now, and from the now it is given', () => {
    expect(isWithinRange(ago(DAY), '24h')).toBe(true);
    vi.setSystemTime(NOW + 1);
    expect(isWithinRange(ago(DAY), '24h')).toBe(false);
    expect(isWithinRange(ago(DAY), '24h', NOW)).toBe(true);
  });
});

const entry = (
  id: string,
  patch: Partial<GlobalAuditEntry> = {},
): GlobalAuditEntry => ({
  eventName: 'CUSTOMER_CREATED',
  eventType: 'com.kaiten.customer.v1.created',
  id,
  timestamp: ago(HOUR),
  ...patch,
});

const FEED: GlobalAuditEntry[] = [
  // Inside every range.
  entry('recent-accepted-acme', {
    customerName: 'Acme',
    eventName: 'CUSTOMER_CREATED',
    instanceName: 'Acme production',
    instanceSlug: 'acme-prod',
    timestamp: ago(HOUR),
  }),
  entry('recent-rejected-acme', {
    customerName: 'Acme',
    eventName: 'ENTITLEMENT_USAGE_REPORT_REJECTED',
    instanceName: 'Acme production',
    instanceSlug: 'acme-prod',
    timestamp: ago(2 * HOUR),
  }),
  entry('recent-rejected-globex', {
    customerName: 'Globex',
    eventName: 'ENTITLEMENT_USAGE_REPORT_REJECTED',
    instanceName: 'Globex production',
    instanceSlug: 'globex-prod',
    timestamp: ago(3 * HOUR),
  }),
  // A few days old.
  entry('week-rejected-acme', {
    customerName: 'Acme',
    eventName: 'ENTITLEMENT_USAGE_REPORT_REJECTED',
    instanceName: 'Acme production',
    instanceSlug: 'acme-prod',
    timestamp: ago(3 * DAY),
  }),
  // Weeks old.
  entry('month-rejected-acme', {
    customerName: 'Acme',
    eventName: 'ENTITLEMENT_USAGE_REPORT_REJECTED',
    instanceName: 'Acme production',
    instanceSlug: 'acme-prod',
    timestamp: ago(20 * DAY),
  }),
  entry('old-warning', {
    customerName: 'Acme',
    eventName: 'INSTANCE_ENTITLEMENT_CAP_EXCEEDED',
    instanceName: 'Acme production',
    instanceSlug: 'acme-prod',
    timestamp: ago(60 * DAY),
  }),
];

const ids = (filters: Partial<AuditFilters>) =>
  filterAuditEntries(
    FEED,
    { ...DEFAULT_AUDIT_FILTERS, ...filters },
    (eventName) => eventName.toLowerCase().replaceAll('_', ' '),
  ).map((item) => item.id);

describe('filterAuditEntries', () => {
  it('keeps the whole feed, in its order, when no filter is on', () => {
    expect(ids({})).toEqual(FEED.map((item) => item.id));
  });

  it('keeps the entries of the period', () => {
    expect(ids({ range: '24h' })).toEqual([
      'recent-accepted-acme',
      'recent-rejected-acme',
      'recent-rejected-globex',
    ]);
    expect(ids({ range: '7d' })).toEqual([
      'recent-accepted-acme',
      'recent-rejected-acme',
      'recent-rejected-globex',
      'week-rejected-acme',
    ]);
    expect(ids({ range: '30d' })).toEqual([
      'recent-accepted-acme',
      'recent-rejected-acme',
      'recent-rejected-globex',
      'week-rejected-acme',
      'month-rejected-acme',
    ]);
  });

  it('keeps the entries of a status', () => {
    expect(ids({ status: 'warning' })).toEqual(['old-warning']);
    expect(ids({ status: 'accepted' })).toEqual(['recent-accepted-acme']);
  });

  it('combines the period, the status and the search: an entry must pass all three', () => {
    // Rejected, in the week, on a search that matches Acme and not Globex.
    expect(ids({ range: '7d', search: 'acme', status: 'rejected' })).toEqual([
      'recent-rejected-acme',
      'week-rejected-acme',
    ]);
    // The same search and status, a shorter period.
    expect(ids({ range: '24h', search: 'acme', status: 'rejected' })).toEqual([
      'recent-rejected-acme',
    ]);
    // The same period and search, another status.
    expect(ids({ range: '7d', search: 'acme', status: 'accepted' })).toEqual([
      'recent-accepted-acme',
    ]);
    // The same period and status, another search.
    expect(ids({ range: '7d', search: 'globex', status: 'rejected' })).toEqual([
      'recent-rejected-globex',
    ]);
  });

  it('finds nothing when the three filters have nothing in common', () => {
    expect(ids({ range: '24h', search: 'globex', status: 'warning' })).toEqual([]);
    expect(ids({ range: '24h', status: 'warning' })).toEqual([]);
  });

  it('searches the event name, its label, the instance and the customer, in any case', () => {
    expect(ids({ search: 'CAP_EXCEEDED' })).toEqual(['old-warning']);
    expect(ids({ search: 'cap exceeded' })).toEqual(['old-warning']);
    expect(ids({ search: 'GLOBEX-PROD' })).toEqual(['recent-rejected-globex']);
    expect(ids({ search: 'Globex production' })).toEqual(['recent-rejected-globex']);
  });

  it('adds the instance and the customer to the same combination', () => {
    expect(
      ids({ customer: 'Acme', instance: 'acme-prod', range: '7d', status: 'rejected' }),
    ).toEqual(['recent-rejected-acme', 'week-rejected-acme']);
    expect(ids({ customer: 'Globex', instance: 'acme-prod' })).toEqual([]);
    expect(ids({ eventType: 'CUSTOMER_CREATED', range: '24h' })).toEqual([
      'recent-accepted-acme',
    ]);
  });
});

describe('the Today of the global audit trail', () => {
  describe.each(TEST_ZONES)('in $zone', ({ zone, utcMoment }) => {
    useTimeZone(zone, utcMoment);

    it('is the local day of now, which is not the UTC day', () => {
      const noon = new Date(2026, 9, 7, 12).getTime();
      vi.setSystemTime(noon);

      expect(isToday(new Date(2026, 9, 7, 0, 1).toISOString())).toBe(true);
      expect(isToday(new Date(2026, 9, 7, 23, 59).toISOString())).toBe(true);
      expect(isToday(new Date(2026, 9, 6, 23, 59).toISOString())).toBe(false);
      expect(isToday(new Date(2026, 9, 8, 0, 1).toISOString())).toBe(false);
    });
  });
});

describe.each(TEST_ZONES)('groupEntriesByDay, in $zone', ({ zone, utcMoment }) => {
  useTimeZone(zone, utcMoment);

  const at = (id: string, day: number, hour: number, minute: number) =>
    entry(id, { timestamp: new Date(2026, 9, day, hour, minute).toISOString() });

  it('splits the feed at local midnight, newest first, as the feed comes', () => {
    const feed = [
      at('d8-early', 8, 0, 1),
      at('d7-late', 7, 23, 59),
      at('d7-early', 7, 0, 1),
      at('d6-late', 6, 23, 59),
    ];

    const groups = groupEntriesByDay(feed, (timestamp) => `day of ${timestamp}`);

    expect(groups.map((group) => group.entries.map((item) => item.id))).toEqual([
      ['d8-early'],
      ['d7-late', 'd7-early'],
      ['d6-late'],
    ]);
    expect(groups.map((group) => group.key)).toEqual(['2026-9-8', '2026-9-7', '2026-9-6']);
    expect(groups[1].heading).toBe(`day of ${feed[1].timestamp}`);
  });

  it('groups by the local day, not the UTC day, of the moment of the zone', () => {
    const groups = groupEntriesByDay(
      [entry('moment', { timestamp: utcMoment }), at('noon-7', 7, 12, 0)],
      (timestamp) => timestamp,
    );

    expect(groups).toHaveLength(2);
    expect(groups.map((group) => group.entries[0].id)).toEqual(['moment', 'noon-7']);
  });

  it('has no group for an empty feed', () => {
    expect(groupEntriesByDay([], (timestamp) => timestamp)).toEqual([]);
  });
});

describe('the feature flag events of the global feed', () => {
  const raw = (id: string, eventName: string, eventType: string) => ({
    actor: null,
    customerName: null,
    eventName,
    eventType,
    id,
    instanceId: null,
    instanceName: null,
    instanceSlug: null,
    payload: null,
    timestamp: ago(HOUR),
  });

  const read = async (items: ReturnType<typeof raw>[]) => {
    server.use(
      graphqlOperationHandler({
        GetGlobalAuditTrail: () => ({ organizationAuditTrails: { items } }),
      }),
    );
    const entries = await featureFlagAuditTrailQueryOptions().queryFn?.({
      signal: new AbortController().signal,
    } as never);
    return entries?.map((item) => item.id);
  };

  it('keeps an event of either shape of event type, and drops the others', async () => {
    expect(
      await read([
        raw('versioned-first', 'FEATURE_FLAG_UPDATED', 'kaiten.v1.feature_flag.updated'),
        raw('reverse-domain', 'FEATURE_FLAG_CREATED', 'com.kaiten.feature_flag.v1.created'),
        raw('customer', 'CUSTOMER_CREATED', 'com.kaiten.customer.v1.created'),
        raw('instance', 'INSTANCE_CREATED', 'kaiten.v1.instance.created'),
      ]),
    ).toEqual(['versioned-first', 'reverse-domain']);
  });

  it('matches on the event type alone, and on the event name alone', async () => {
    expect(
      await read([
        raw('type-only', 'SOMETHING_ELSE', 'com.kaiten.feature_flag.v1.evaluated'),
        raw('name-only', 'FEATURE_FLAG_EVALUATED', 'com.kaiten.other.v1.thing'),
        raw('neither', 'FLAG_THING', 'com.kaiten.flag.v1.thing'),
      ]),
    ).toEqual(['type-only', 'name-only']);
  });

  it('matches a name without its underscore, in any case', async () => {
    expect(
      await read([
        raw('camel', 'FeatureFlagEvaluated', 'com.kaiten.other.v1.thing'),
        raw('upper', 'FEATUREFLAG_DELETED', 'COM.KAITEN.OTHER.V1.DELETED'),
        raw('type-upper', 'OTHER', 'KAITEN.V1.FEATURE_FLAG.UPDATED'),
      ]),
    ).toEqual(['camel', 'upper', 'type-upper']);
  });

  it('keeps the newest first, and has none for a feed without a flag event', async () => {
    const older = { ...raw('older', 'FEATURE_FLAG_UPDATED', 'kaiten.v1.feature_flag.updated'), timestamp: ago(DAY) };
    const newer = raw('newer', 'FEATURE_FLAG_UPDATED', 'kaiten.v1.feature_flag.updated');
    expect(await read([older, newer])).toEqual(['newer', 'older']);
    expect(await read([raw('customer', 'CUSTOMER_CREATED', 'com.kaiten.customer.v1.created')])).toEqual([]);
  });
});
