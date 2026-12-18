import type { Webhook } from '../types';
import {
  WEBHOOK_EVENTS,
  type WebhookEventGroup,
} from './webhook-event-catalogue';
import { matchesEventSearch } from './webhook-event-search';
import { isOfferedType } from './webhook-event-selection';
import { getWebhookEvent, SUBSCRIBABLE_WEBHOOK_EVENTS } from './webhook-events';
import { webhookDisplayName } from './webhook-form-values';

// GET /webhooks returns one provider page, with no indication of a next page.
export const WEBHOOK_LIST_PAGE_LIMIT = 50;

export interface WebhookMatrixColumn {
  id: string;
  host: string;
  destination: string | null;
  everyEvent: boolean;
  eventCount: number;
  types: ReadonlySet<string>;
}

export interface WebhookMatrixRow {
  type: string;
  name: string;
  offered: boolean;
  known: boolean;
  receivedBy: ReadonlySet<string>;
}

export interface WebhookMatrixGroup {
  id: WebhookEventGroup | 'other';
  rows: WebhookMatrixRow[];
  total: number;
  unheard: number;
  receivedCounts: ReadonlyMap<string, number>;
}

export interface WebhookEventMatrix {
  columns: WebhookMatrixColumn[];
  groups: WebhookMatrixGroup[];
  offeredCount: number;
  unheardCount: number;
  incomplete: boolean;
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** A destination hint, never the credential-bearing path of a chat host. */
export function webhookMatrixDestination(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    const segments = url.pathname.split('/').map(decodeSegment);
    const last = segments.filter(Boolean).at(-1) ?? '';
    if (url.hostname === 'hooks.slack.com') return `…${last.slice(-4)}`;
    if (url.hostname === 'chat.googleapis.com') {
      const token = url.searchParams.get('token')?.replace(/=+$/, '');
      return `…${(token || last).slice(-4)}`;
    }
    return segments
      .map((segment) =>
        segment.length >= 20 || (segment.length >= 8 && /\d/.test(segment))
          ? `…${segment.slice(-4)}`
          : segment,
      )
      .join('/');
  } catch {
    return '…';
  }
}

/** Safe headings, in the table's default order: newest first, ties kept stable. */
export function buildWebhookMatrixColumns(
  webhooks: readonly Webhook[],
): WebhookMatrixColumn[] {
  const hosts = new Map<string, number>();
  for (const webhook of webhooks) {
    const host = webhookDisplayName(webhook);
    hosts.set(host, (hosts.get(host) ?? 0) + 1);
  }
  return [...webhooks]
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) * -1)
    .map((webhook) => {
      const host = webhookDisplayName(webhook);
      const types = new Set(webhook.eventTypes);
      return {
        id: webhook.id,
        host,
        destination:
          (hosts.get(host) ?? 0) > 1
            ? webhookMatrixDestination(webhook.url)
            : null,
        everyEvent: types.size === 0,
        eventCount: types.size,
        types,
      };
    });
}

export function receivesWebhookEvent(
  column: WebhookMatrixColumn,
  type: string,
): boolean {
  return column.everyEvent || column.types.has(type);
}

function buildRow(
  type: string,
  columns: readonly WebhookMatrixColumn[],
): WebhookMatrixRow {
  const event = getWebhookEvent(type);
  return {
    type,
    name: event?.name ?? type,
    offered: isOfferedType(type),
    known: Boolean(event),
    receivedBy: new Set(
      columns
        .filter((column) => receivesWebhookEvent(column, type))
        .map((column) => column.id),
    ),
  };
}

function buildGroup(
  id: WebhookMatrixGroup['id'],
  rows: WebhookMatrixRow[],
  columns: readonly WebhookMatrixColumn[],
): WebhookMatrixGroup {
  return {
    id,
    rows,
    total: rows.length,
    unheard: rows.filter((row) => row.offered && row.receivedBy.size === 0)
      .length,
    receivedCounts: new Map(
      columns.map((column) => [
        column.id,
        rows.filter((row) => row.receivedBy.has(column.id)).length,
      ]),
    ),
  };
}

/** Catalogue order, followed by known unoffered events and unknown subscribed types. */
export function buildWebhookEventMatrix(
  webhooks: readonly Webhook[],
): WebhookEventMatrix {
  const columns = buildWebhookMatrixColumns(webhooks);
  const groups = SUBSCRIBABLE_WEBHOOK_EVENTS.map(({ group, events }) =>
    buildGroup(
      group,
      events.map((event) => buildRow(event.type, columns)),
      columns,
    ),
  );
  const knownOther = Object.values(WEBHOOK_EVENTS)
    .filter((event) => event.group === null)
    .map((event) => event.type as string);
  const unknown = [
    ...new Set(webhooks.flatMap((webhook) => webhook.eventTypes)),
  ]
    .filter((type) => !getWebhookEvent(type))
    .sort();
  const other = [...knownOther, ...unknown].map((type) =>
    buildRow(type, columns),
  );
  if (other.length) groups.push(buildGroup('other', other, columns));
  return {
    columns,
    groups,
    offeredCount: groups.reduce(
      (sum, group) => sum + group.rows.filter((row) => row.offered).length,
      0,
    ),
    unheardCount: groups.reduce((sum, group) => sum + group.unheard, 0),
    incomplete: webhooks.length >= WEBHOOK_LIST_PAGE_LIMIT,
  };
}

/** Only rows are filtered; headings and coverage always describe the whole group. */
export function filterWebhookMatrixGroups(
  matrix: WebhookEventMatrix,
  index: ReadonlyMap<string, string>,
  terms: readonly string[],
  onlyUnheard: boolean,
): WebhookMatrixGroup[] {
  return matrix.groups.flatMap((group) => {
    const rows = group.rows.filter(
      (row) =>
        (!onlyUnheard || (row.offered && row.receivedBy.size === 0)) &&
        matchesEventSearch(index, row.type, terms),
    );
    return rows.length ? [{ ...group, rows }] : [];
  });
}
