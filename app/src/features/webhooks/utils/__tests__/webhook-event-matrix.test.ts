import { describe, expect, it } from 'vite-plus/test';
import i18n from '@/lib/i18n/config';
import type { Webhook } from '../../types';
import { readWebhooksPageSearch } from '../../schemas/webhook-matrix-search.schema';
import { mapApiWebhookToWebhook } from '../mappers';
import { WEBHOOK_EVENTS } from '../webhook-event-catalogue';
import { buildWebhookEventMatrix, filterWebhookMatrixGroups, webhookMatrixDestination, WEBHOOK_LIST_PAGE_LIMIT } from '../webhook-event-matrix';
import { buildEventSearchIndex, parseEventSearchQuery } from '../webhook-event-search';
import { SUBSCRIBABLE_WEBHOOK_EVENTS } from '../webhook-events';

const offered = SUBSCRIBABLE_WEBHOOK_EVENTS.flatMap((group) => group.events);
const hook = (overrides: Partial<Webhook> = {}): Webhook => ({
  id: 'ep_one', url: 'https://example.com/first?token=private',
  createdAt: '2026-01-01T00:00:00Z', eventTypes: [offered[0].type], ...overrides,
});

function search(matrix: ReturnType<typeof buildWebhookEventMatrix>, q: string, unheard = false) {
  const index = buildEventSearchIndex(matrix.groups.flatMap((group) => group.rows.map((row) => row.type)), i18n.t);
  return filterWebhookMatrixGroups(matrix, index, parseEventSearchQuery(q), unheard);
}

describe('webhook event matrix', () => {
  it('derives group order, rows and unheard totals from the catalogue', () => {
    const matrix = buildWebhookEventMatrix([hook()]);
    expect(matrix.groups.slice(0, -1).map((group) => [group.id, group.rows.map((row) => row.type)])).toEqual(
      SUBSCRIBABLE_WEBHOOK_EVENTS.map(({ group, events }) => [group, events.map((event) => event.type)]),
    );
    expect(matrix.offeredCount).toBe(offered.length);
    expect(matrix.unheardCount).toBe(offered.length - 1);
    expect(matrix.groups[0].receivedCounts.get('ep_one')).toBe(1);
    expect(matrix.groups[0].unheard).toBe(matrix.groups[0].rows.length - 1);
  });

  it.each([{ eventTypes: [] }, { eventTypes: null }])('receives every event with an empty or null API filter: $eventTypes', ({ eventTypes }) => {
    const mapped = mapApiWebhookToWebhook({ ...hook(), eventTypes });
    const matrix = buildWebhookEventMatrix([mapped, hook({ id: 'ep_unknown', eventTypes: ['future.event'] })]);
    expect(matrix.columns[0].everyEvent).toBe(true);
    expect(matrix.unheardCount).toBe(0);
    for (const row of matrix.groups.flatMap((group) => group.rows)) {
      expect(row.receivedBy.has(mapped.id)).toBe(true);
    }
    expect(search(matrix, '', true)).toEqual([]);
  });

  it('keeps known unoffered and unknown types in Other, never unheard', () => {
    const matrix = buildWebhookEventMatrix([hook({ eventTypes: ['future.event', 'future.event'] })]);
    const other = matrix.groups.at(-1)!;
    const unoffered = Object.values(WEBHOOK_EVENTS).filter((event) => event.group === null);
    expect(other.id).toBe('other');
    expect(other.rows.map((row) => row.type)).toEqual([...unoffered.map((event) => event.type), 'future.event']);
    expect(other.rows.every((row) => !row.offered)).toBe(true);
    expect(other.rows.at(-1)).toMatchObject({ known: false, name: 'future.event' });
    expect(other.unheard).toBe(0);
    expect(matrix.unheardCount).toBe(offered.length);
  });

  it('sorts newest first and distinguishes repeated hosts without queries', () => {
    const matrix = buildWebhookEventMatrix([hook(), hook({ id: 'ep_two', url: 'https://example.com/second?secret=hidden', createdAt: '2026-02-01T00:00:00Z' })]);
    expect(matrix.columns.map((column) => column.id)).toEqual(['ep_two', 'ep_one']);
    expect(matrix.columns.map((column) => column.destination)).toEqual(['/second', '/first']);
    expect(matrix.columns[0].eventCount).toBe(1);
    expect(JSON.stringify(matrix)).not.toMatch(/private|hidden|https:/);
  });

  it.each(['https://hooks.slack.com/services/T000/B000/secret1234', 'https://chat.googleapis.com/v1/spaces/space/messages?token=credential1234'])('masks chat destinations: %s', (url) => {
    const matrix = buildWebhookEventMatrix([hook({ url }), hook({ id: 'ep_two', url: url.replace('1234', '5678') })]);
    expect(matrix.columns.map((column) => column.destination)).toEqual(['…1234', '…5678']);
    expect(JSON.stringify(matrix)).not.toMatch(/secret|credential|\/services\/|\/spaces\//);
  });

  it.each([[49, false], [50, true]])('marks a possibly incomplete list at %i', (count, incomplete) => {
    const matrix = buildWebhookEventMatrix(Array.from({ length: count as number }, (_, i) => hook({ id: `ep_${i}` })));
    expect(WEBHOOK_LIST_PAGE_LIMIT).toBe(50);
    expect(matrix.incomplete).toBe(incomplete);
  });

  it('intersects search and unheard, without changing global totals', () => {
    const matrix = buildWebhookEventMatrix([hook({ eventTypes: [WEBHOOK_EVENTS.CUSTOMER_CREATED.type] })]);
    const matches = search(matrix, 'customer created', true);
    expect(matches).toEqual([]);
    const updated = search(matrix, 'CUSTOMER_UPDATED', true);
    expect(updated).toHaveLength(1);
    expect(updated[0].rows.map((row) => row.name)).toEqual(['CUSTOMER_UPDATED']);
    const whole = matrix.groups.find((group) => group.id === 'customer')!;
    expect(updated[0].total).toBe(whole.total);
    expect(updated[0].unheard).toBe(whole.unheard);
    expect(updated[0].receivedCounts).toBe(whole.receivedCounts);
    expect(updated[0].receivedCounts.get('ep_one')).toBe(1);
    expect(search(matrix, '', true).some((group) => group.id === 'other')).toBe(false);
    expect(search(matrix, 'future', true)).toEqual([]);
    expect(matrix.unheardCount).toBe(offered.length - 1);
  });
});

describe('safe matrix destination hints', () => {
  it.each([
    ['https://HOOKS.SLACK.COM/workflows/team/credential1234/?token=credential5678', '…1234'],
    ['https://hooks.slack.com/', '…'],
    ['https://CHAT.GOOGLEAPIS.COM/anything/messages?token=abcd1234%3D%3D', '…1234'],
    ['https://chat.googleapis.com/v1/spaces/space1234/messages/?key=credential5678', '…ages'],
    ['https://example.com/events/abcdefghijklmnopqrst', '/events/…qrst'],
    ['https://example.com/events/token1234/short', '/events/…1234/short'],
    ['https://example.com/events/abcdefgh/short12', '/events/abcdefgh/short12'],
    ['https://example.com/events/abcd%31%32%33%34?token=credential5678', '/events/…1234'],
    ['not a URL', '…'],
  ])('masks the parsed destination %s', (url, expected) => {
    expect(webhookMatrixDestination(url)).toBe(expected);
  });
  it('never adds a destination line on a unique host', () => {
    expect(buildWebhookEventMatrix([hook()]).columns[0].destination).toBeNull();
  });
});

describe('webhook views in the address', () => {
  it.each([{}, { view: 'table', unheard: true }, { view: 'unknown', unheard: true }, { unheard: true }])('defaults to table and drops unheard: %s', (input) => {
    expect(readWebhooksPageSearch(input)).toEqual({});
  });
  it('keeps only a true unheard flag beside the matrix', () => {
    expect(readWebhooksPageSearch({ view: 'matrix', unheard: 'true' })).toEqual({ view: 'matrix', unheard: true });
    expect(readWebhooksPageSearch({ view: 'matrix', unheard: false })).toEqual({ view: 'matrix' });
  });
});
