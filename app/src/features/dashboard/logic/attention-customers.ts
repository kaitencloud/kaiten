import type { TFunction } from 'i18next';
import type { BillingHealth, DashboardSummary } from '@/api-client';
import { getHealthItems } from '@/domains/billing';
import { activityWindows, silenceDetail, windowPhrase } from './activity';
import { healthLine } from './attention-billing';
import {
  type AttentionLine,
  billingStatusLabel,
  CUSTOMERS_CHECKS,
  CUSTOMERS_HEALTH_CHECKS,
  instanceEntitlementsPath,
  instancePath,
  meterMax,
  pushMore,
  pushNotHealthy,
  quietChecks,
  TOP,
  whenDays,
} from './attention-shared';
import { formatQuantity, percentOf } from './format';

/**
 * The attention lines of the Customers view: one plain sentence per customer
 * situation, the lever beside it. The first few of each check are spelled out;
 * the rest is one line with the count. Of the health of billing it keeps what a
 * customer owes; the rest is the Billing view's.
 */
export function buildCustomersAttention(
  summary: DashboardSummary,
  t: TFunction,
  locale: string,
  health?: BillingHealth | null,
): AttentionLine[] {
  const lines: AttentionLine[] = [];
  const a = summary.attention;

  a.limitsReached.items.slice(0, TOP).forEach((meter) => {
    lines.push({
      id: `limit-${meter.instanceSlug}-${meter.entitlementSlug}`,
      tone: 'destructive',
      count: 1,
      title: t('Pages.Dashboard.attention.lines.limitReached.title', {
        customer: meter.customerName,
        entitlement: meter.entitlementName,
        license: meter.licenseName,
      }),
      detail: meter.hardLimit
        ? t('Pages.Dashboard.attention.lines.limitReached.detailHard', {
            used: formatQuantity(meter.used),
            max: meterMax(meter),
            instance: meter.instanceName,
          })
        : t('Pages.Dashboard.attention.lines.limitReached.detailSoft', {
            used: formatQuantity(meter.used),
            max: meterMax(meter),
            allowance: meter.allowancePercent,
            instance: meter.instanceName,
          }),
      action: {
        label: t('Pages.Dashboard.attention.lines.limitReached.action'),
        to: instanceEntitlementsPath(meter.instanceSlug),
      },
    });
  });
  pushMore(
    lines,
    'limit-more',
    'destructive',
    a.limitsReached.count - TOP,
    t,
    '/customers/instances',
  );

  if (health) {
    const items = getHealthItems(health);
    CUSTOMERS_HEALTH_CHECKS.forEach((id) => {
      const item = items.find((entry) => entry.id === id);
      if (item && item.count > 0) {
        lines.push(healthLine(item, t, locale));
      }
    });
    if (health.paymentMethodsExpiring30d > 0) {
      lines.push({
        id: 'cardsExpiring',
        tone: 'warning',
        count: health.paymentMethodsExpiring30d,
        title: t('Pages.Dashboard.attention.lines.cardsExpiring.title', {
          count: health.paymentMethodsExpiring30d,
        }),
        detail: t('Pages.Dashboard.attention.lines.cardsExpiring.detail'),
        action: {
          label: t('Pages.Dashboard.attention.lines.cardsExpiring.action'),
          to: '/audit-trail',
        },
      });
    }
  }

  a.archivedVersions.items.slice(0, TOP).forEach((item) => {
    lines.push({
      id: `archived-${item.instanceSlug}`,
      tone: 'warning',
      count: 1,
      title: t('Pages.Dashboard.attention.lines.archived.title', {
        customer: item.customerName,
        license: item.licenseName,
      }),
      detail: t('Pages.Dashboard.attention.lines.archived.detail', {
        version: item.version,
        default: item.defaultLicenseName
          ? t('Pages.Dashboard.attention.lines.archived.defaultIs', {
              name: item.defaultLicenseName,
            })
          : t('Pages.Dashboard.attention.lines.archived.noDefault'),
        instance: item.instanceName,
      }),
      action: {
        label: t('Pages.Dashboard.attention.lines.archived.action'),
        to: instancePath(item.instanceSlug),
      },
    });
  });
  pushMore(
    lines,
    'archived-more',
    'warning',
    a.archivedVersions.count - TOP,
    t,
    '/customers/instances',
  );

  a.licensesEnding30d.items.slice(0, TOP).forEach((item) => {
    lines.push({
      id: `ending-${item.instanceSlug}`,
      tone: 'warning',
      count: 1,
      title: t('Pages.Dashboard.attention.lines.licenseEnding.title', {
        customer: item.customerName,
        when: whenDays(item.endsAt, t),
      }),
      detail:
        summary.billing === undefined
          ? t('Pages.Dashboard.attention.lines.licenseEnding.detailNoBilling', {
              license: item.licenseName,
              instance: item.instanceName,
            })
          : t('Pages.Dashboard.attention.lines.licenseEnding.detail', {
              license: item.licenseName,
              instance: item.instanceName,
              billing: billingStatusLabel(
                t,
                item.billingStatus,
                item.cancelAtPeriodEnd,
              ),
            }),
      action: {
        label: t('Pages.Dashboard.attention.lines.licenseEnding.action'),
        to: instancePath(item.instanceSlug),
      },
    });
  });
  pushMore(
    lines,
    'ending-more',
    'warning',
    a.licensesEnding30d.count - TOP,
    t,
    '/customers/instances',
  );

  a.nearThreshold.items.slice(0, TOP).forEach((meter) => {
    lines.push({
      id: `near-${meter.instanceSlug}-${meter.entitlementSlug}`,
      tone: 'info',
      count: 1,
      title: t('Pages.Dashboard.attention.lines.nearThreshold.title', {
        customer: meter.customerName,
        entitlement: meter.entitlementName,
      }),
      detail: t('Pages.Dashboard.attention.lines.nearThreshold.detail', {
        used: formatQuantity(meter.used),
        max: meterMax(meter),
        percent: percentOf(meter.ratio) ?? 0,
        license: meter.licenseName,
        instance: meter.instanceName,
      }),
      action: {
        label: t('Pages.Dashboard.attention.lines.nearThreshold.action'),
        to: instanceEntitlementsPath(meter.instanceSlug),
      },
    });
  });
  pushMore(
    lines,
    'near-more',
    'info',
    a.nearThreshold.count - TOP,
    t,
    '/customers/instances',
  );

  a.silentInstances.items.slice(0, TOP).forEach((item) => {
    const windows = activityWindows(summary);
    lines.push({
      id: `silent-${item.instanceSlug}`,
      tone: 'muted',
      count: 1,
      title: t('Pages.Dashboard.attention.lines.silent.title', {
        customer: item.customerName,
        instance: item.instanceName,
        window: windowPhrase(t, windows.both, windows.period),
      }),
      detail: silenceDetail(t, windows),
      action: {
        label: t('Pages.Dashboard.attention.lines.silent.action'),
        to: instancePath(item.instanceSlug),
      },
    });
  });
  pushMore(
    lines,
    'silent-more',
    'muted',
    a.silentInstances.count - TOP,
    t,
    '/customers/instances',
  );

  pushNotHealthy(lines, summary, t);
  return lines;
}

/** The labels of what was looked at and found nothing, what a customer owes included once the health is read. */
export function customersQuietChecks(
  summary: DashboardSummary,
  t: TFunction,
  health?: BillingHealth | null,
): string[] {
  const labels = quietChecks(summary, CUSTOMERS_CHECKS, t);
  if (health && health.pastDueSubscriptions + health.overdueInvoices === 0) {
    labels.push(t('Pages.Dashboard.attention.checks.latePayments'));
  }
  if (health?.paymentMethodsExpiring30d === 0) {
    labels.push(t('Pages.Dashboard.attention.checks.cardsExpiring'));
  }
  return labels;
}
