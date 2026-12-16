import { describe, expect, it } from 'vite-plus/test';
import type { GlobalAuditEntry } from '@/domains/audit-trail';
import type { DashboardView } from '../../search';
import { selectRecentChanges } from '../recent-changes-card';

const viewsOf = (eventName: string) =>
  (['customers', 'integration', 'billing'] satisfies DashboardView[]).filter(
    (view) =>
      selectRecentChanges([{ eventName } as GlobalAuditEntry], view).length > 0,
  );

describe('the recent changes of a view', () => {
  it.each([
    ['CUSTOMER_CREATED', ['customers']],
    ['LICENSE_PUBLISHED', ['customers']],
    ['VOUCHER_CREATED', ['customers']],
    ['INSTANCE_INVOICE_ISSUED', ['billing']],
    ['INSTANCE_INVOICE_PAYMENT_FAILED', ['billing']],
    ['INSTANCE_BILLING_STARTED', ['customers', 'billing']],
    ['CUSTOMER_PAYMENT_METHOD_EXPIRING', ['customers', 'billing']],
    ['BILLING_PROVIDER_SYNC_FAILED', ['customers', 'billing']],
    ['FEATURE_FLAG_UPDATED', ['integration']],
    ['RELEASE_DEPLOYED', ['integration']],
    // Newer than this build: the technical trail, where nothing is lost.
    ['SOMETHING_NEW', ['integration']],
  ])('shows %s on %j', (eventName, views) => {
    expect(viewsOf(eventName)).toEqual(views);
  });
});
