import type { TFunction } from 'i18next';
import type { BillingHealth, BillingProvider } from '@/api-client';
import {
  getHealthItems,
  getHoldReasonLabelKey,
  getProviderKindLabelKey,
  getProviderStanding,
  getProviderSyncStanding,
  type HealthItem,
  type HealthItemId,
  isKnownHoldReason,
  STRIPE_CONNECTOR_ROUTE_ID,
} from '@/domains/billing';
import { formatRelativeTimeToNow } from '@/lib/feed-time';
import type {
  AttentionAction,
  AttentionLine,
  AttentionTone,
} from './attention-shared';

const LINES = 'Pages.Dashboard.attention.lines.billing';

// Money that is late or cannot be collected reads as a failure, what waits for a
// hand as a warning, and the queue of the accounting system as news.
const TONES: Record<HealthItemId, AttentionTone> = {
  pastDue: 'destructive',
  overdue: 'destructive',
  pushFailures: 'destructive',
  held: 'warning',
  mismatches: 'warning',
  closeBacklog: 'warning',
  handoff: 'info',
};

const TONE_ORDER: AttentionTone[] = ['destructive', 'warning', 'info', 'muted'];

/**
 * Where a count leads: the invoices it counts, or the instances behind it. Nothing in
 * the console lists the periods not closed and the amounts that differ.
 */
function healthAction(
  item: HealthItem,
  t: TFunction,
): AttentionAction | undefined {
  if (item.link) {
    return {
      label: t(`${LINES}.actions.invoices`),
      search: item.link.search,
      to: item.link.to,
    };
  }
  return item.id === 'pastDue'
    ? {
        label: t(`${LINES}.actions.instances`),
        search: { signal: 'pastDue' },
        to: '/customers/instances',
      }
    : undefined;
}

/** Why the invoices are held, how long the oldest has waited, or what the count means. */
function healthDetail(item: HealthItem, t: TFunction, locale: string): string {
  if (item.reasons && item.reasons.length > 0) {
    return item.reasons
      .map(({ reason }) =>
        isKnownHoldReason(reason) ? t(getHoldReasonLabelKey(reason)) : reason,
      )
      .join(' · ');
  }
  return item.oldestAt
    ? t(`${LINES}.oldest.${item.id}`, {
        ago: formatRelativeTimeToNow(item.oldestAt, locale),
      })
    : t(`${LINES}.details.${item.id}`);
}

/** One thing the health of billing counts, as a line. */
export function healthLine(
  item: HealthItem,
  t: TFunction,
  locale: string,
): AttentionLine {
  return {
    id: `billing-${item.id}`,
    tone: TONES[item.id],
    count: item.count,
    title: t(`${LINES}.${item.id}`, { count: item.count }),
    detail: healthDetail(item, t, locale),
    action: healthAction(item, t),
  };
}

/** The providers whose last pass failed or left invoices behind. */
function syncLines(
  health: BillingHealth,
  t: TFunction,
  locale: string,
): AttentionLine[] {
  return health.providerSync.flatMap(({ providerKind }) => {
    const standing = getProviderSyncStanding(health, providerKind);
    if (standing.kind !== 'failing' && standing.kind !== 'partial') {
      return [];
    }
    return [
      {
        id: `billing-sync-${providerKind}`,
        tone: standing.kind === 'failing' ? 'destructive' : 'warning',
        count: 1,
        title: t(`${LINES}.sync.${standing.kind}`, {
          provider: t(getProviderKindLabelKey(providerKind)),
        }),
        detail: standing.lastSuccess
          ? t(`${LINES}.sync.lastSuccess`, {
              ago: formatRelativeTimeToNow(standing.lastSuccess, locale),
            })
          : t(`${LINES}.sync.neverSucceeded`),
        action: {
          label: t(`${LINES}.actions.settings`),
          to: '/settings/billing',
        },
      } satisfies AttentionLine,
    ];
  });
}

/** What the Billing view knows of the payment providers' connections. */
export type BillingConnections = {
  /** The providers of the billing capabilities, which say whether a connection was lost. */
  providers?: readonly BillingProvider[];
  /** Whether the session may open the page of a connector, where a lost one is connected again. */
  mayOpenConnector?: boolean;
};

/**
 * The providers whose connection was lost: nothing reaches them until they are
 * connected again, and their invoices wait. Only Stripe has a page to connect it
 * again on, for a session that may open it.
 */
function lostConnectionLines(
  t: TFunction,
  { mayOpenConnector = false, providers = [] }: BillingConnections,
): AttentionLine[] {
  return providers.flatMap((provider) => {
    if (getProviderStanding(provider).state !== 'lost') {
      return [];
    }
    const { kind } = provider;
    const name = t(getProviderKindLabelKey(kind));
    return [
      {
        id: `billing-lost-${kind}`,
        tone: 'destructive',
        count: 1,
        title: t(`${LINES}.connection.lost`, { provider: name }),
        detail: t(`${LINES}.connection.lostDetail`, { provider: name }),
        action:
          kind === 'STRIPE' && mayOpenConnector
            ? {
                label: t(`${LINES}.actions.connector`),
                to: `/integrations/connectors/${STRIPE_CONNECTOR_ROUTE_ID}`,
              }
            : undefined,
      } satisfies AttentionLine,
    ];
  });
}

/**
 * The attention lines of the Billing view: a payment provider whose connection was
 * lost, what the health of billing counts, one line each, and the providers out of
 * step. The most serious first.
 */
export function buildBillingAttention(
  health: BillingHealth,
  t: TFunction,
  locale: string,
  connections: BillingConnections = {},
): AttentionLine[] {
  return [
    ...lostConnectionLines(t, connections),
    ...syncLines(health, t, locale),
    ...getHealthItems(health)
      .filter((item) => item.count > 0)
      .map((item) => healthLine(item, t, locale)),
  ].sort((a, b) => TONE_ORDER.indexOf(a.tone) - TONE_ORDER.indexOf(b.tone));
}

/** The labels of what the health counted and found at zero. */
export const billingQuietChecks = (
  health: BillingHealth,
  t: TFunction,
): string[] =>
  getHealthItems(health)
    .filter((item) => item.count === 0)
    .map((item) => t(`Pages.Dashboard.attention.checks.${item.id}`));
