import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { AuditTrail } from '@/api-client/types.gen';
import { TEST_ZONES, useTimeZone } from '@/test-fixtures/time-zone';
import { AuditTrailStatsCards } from '../audit-trail-stats-cards';

// The tab names its days by their UTC day (the activity timeline counts events
// per UTC day), so its "Today" card counts the events of the UTC day of now,
// whatever the zone of the browser.

const NOW = '2026-10-07T23:45:00.000Z';

const entry = (
  id: string,
  eventName: string,
  timestamp: string,
): AuditTrail => ({
  actor: null,
  eventName,
  eventType: `com.kaiten.test.${eventName.toLowerCase()}`,
  id,
  instanceId: 'instance-1',
  instanceSlug: 'acme-prod',
  payload: {},
  timestamp,
});

const valueOf = (labelKey: string) =>
  screen
    .getByText(`Pages.Customers.Instances.Detail.auditTrail.stats.${labelKey}`)
    .closest('[data-slot="stat-card"]')
    ?.querySelector('[data-slot="stat-card-value"]')?.textContent;

describe.each(TEST_ZONES)('the Today card, in $zone', ({ zone, utcMoment }) => {
  useTimeZone(zone, utcMoment);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(NOW));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('counts the events of the UTC day of now, one today, one yesterday, one warning', () => {
    render(
      <AuditTrailStatsCards
        entries={[
          // The UTC day of now, early: another local day in both zones.
          entry('today', 'ENTITLEMENT_VALUE_GET', '2026-10-07T00:10:00.000Z'),
          // Yesterday in UTC, by a millisecond.
          entry('yesterday', 'ENTITLEMENT_VALUE_GET', '2026-10-06T23:59:59.999Z'),
          // A warning at 23:30 UTC, fifteen minutes before now.
          entry(
            'warning',
            'INSTANCE_ENTITLEMENT_CAP_EXCEEDED',
            '2026-10-07T23:30:00.000Z',
          ),
        ]}
      />,
    );

    expect(valueOf('today')).toBe('2');
    expect(valueOf('totalEvents')).toBe('3');
    expect(valueOf('warnings')).toBe('1');
    expect(valueOf('read')).toBe('2');
  });

  it('starts the day at midnight UTC, to the millisecond', () => {
    render(
      <AuditTrailStatsCards
        entries={[
          entry('midnight', 'ENTITLEMENT_VALUE_GET', '2026-10-07T00:00:00.000Z'),
          entry('before', 'ENTITLEMENT_VALUE_GET', '2026-10-06T23:59:59.999Z'),
        ]}
      />,
    );

    expect(valueOf('today')).toBe('1');
  });

  it('counts the event seen at the local moment of the zone as the UTC day it was recorded in', () => {
    render(
      <AuditTrailStatsCards
        entries={[entry('moment', 'ENTITLEMENT_VALUE_GET', utcMoment)]}
      />,
    );

    // `utcMoment` is on the 7th in UTC, as is now.
    expect(valueOf('today')).toBe('1');
  });

  it('counts nothing for no entry', () => {
    render(<AuditTrailStatsCards entries={[]} />);

    expect(valueOf('today')).toBe('0');
  });
});
