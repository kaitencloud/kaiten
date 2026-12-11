import type { AuditActor, PageAuditTrail, Webhooks } from '@/api-client';
import type {
  GetEventAuditTrailQuery,
  GetGlobalAuditTrailQuery,
} from '@/api-client/graphql/graphql';
import { zPageAuditTrail } from '@/api-client/zod.gen';
import { parseAuditEventContract } from '../contracts/audit-event-contract';
import { parseContract } from '../contracts/openapi-contract';

type AuditTrailRow =
  GetGlobalAuditTrailQuery['organizationAuditTrails']['items'][number];

/**
 * An event the API records. `eventName` is typed against the events the OpenAPI
 * document declares, so a seed cannot name one the API never emits, and
 * `payload` is what that event carries: the model checks the name, the
 * versioned type and the payload against the event's schema. Whatever else the
 * event leaves out, such as an instance for an organization-level event, the
 * API answers as null. `actor` is who the event is recorded under, typed as the
 * REST contract declares it so that both reads can serve it; null, as for an
 * entry recorded before the API kept actors, when the seed names none.
 */
export type AuditTrailSeedEntry = Pick<
  AuditTrailRow,
  'eventType' | 'id' | 'timestamp'
> &
  Partial<Omit<AuditTrailRow, 'actor' | 'eventName' | 'payload'>> & {
    actor?: AuditActor | null;
    eventName: Webhooks['body']['name'];
    payload: Record<string, unknown>;
  };

export type SerializedAuditTrailAppModel = {
  entries: AuditTrailSeedEntry[];
};

// What `changesOnly` leaves out, as ListOrganizationChanges does in the API.
const SDK_BULK_EVENTS = new Set<string>([
  'ENTITLEMENT_VALUE_GET',
  'ENTITLEMENT_USAGE_REPORT_ACCEPTED',
  'ENTITLEMENT_USAGE_REPORT_REJECTED',
  'FEATURE_FLAG_EVALUATED',
  'INSTANCE_ENTITLEMENT_USAGE_PERIOD_ROLLED_OVER',
  'INSTANCE_ENTITLEMENT_USAGE_WARNING_THRESHOLD_REACHED',
  'INSTANCE_ENTITLEMENT_USAGE_REACHED',
  'INSTANCE_ENTITLEMENT_CAP_EXCEEDED',
]);

// The limit the API applies when the query names none.
const DEFAULT_LIMIT = 500;

// The page `organizationAuditTrails` serves when it names no limit, and the
// most it serves for an event.
const EVENT_PAGE_DEFAULT_LIMIT = 200;
const EVENT_PAGE_MAX_LIMIT = 1000;

const toRow = (entry: AuditTrailSeedEntry): AuditTrailRow => ({
  actor: null,
  customerName: null,
  instanceId: null,
  instanceName: null,
  instanceSlug: null,
  ...entry,
});

/** The organization's audit trail, read-only: the console has no write on it. */
export class AuditTrailAppModel {
  private readonly entries: AuditTrailSeedEntry[];

  constructor(entries: AuditTrailSeedEntry[]) {
    for (const entry of entries) {
      parseAuditEventContract(
        { data: entry.payload, name: entry.eventName, type: entry.eventType },
        `Audit trail entry ${entry.id} (${entry.eventName})`,
      );
    }
    this.entries = entries;
  }

  static fromSerialized(state: SerializedAuditTrailAppModel) {
    return new AuditTrailAppModel(state.entries);
  }

  serializeForMsw(): SerializedAuditTrailAppModel {
    return { entries: this.entries };
  }

  /**
   * Answers `organizationAuditTrails(limit)`, newest first like the API. Takes
   * the variables of the request as the two mock layers receive them.
   */
  getGlobalAuditTrail(
    variables?: Record<string, unknown>,
  ): GetGlobalAuditTrailQuery {
    const limit =
      typeof variables?.limit === 'number' ? variables.limit : DEFAULT_LIMIT;
    const changesOnly = variables?.changesOnly === true;

    return {
      organizationAuditTrails: {
        items: this.newestFirst()
          .filter(
            (entry) => !changesOnly || !SDK_BULK_EVENTS.has(entry.eventName),
          )
          .slice(0, limit)
          .map(toRow),
      },
    };
  }

  /**
   * Answers `organizationAuditTrails(eventName, limit, cursor)`: the entries of
   * one event name, newest first, a page at a time as the API serves them (200
   * unless the query says, 1000 at most). The cursor is opaque to the console;
   * here it is the position of the next entry.
   */
  getEventAuditTrail(
    variables?: Record<string, unknown>,
  ): GetEventAuditTrailQuery {
    const asked = Number(variables?.limit);
    const limit =
      Number.isInteger(asked) && asked > 0
        ? Math.min(asked, EVENT_PAGE_MAX_LIMIT)
        : EVENT_PAGE_DEFAULT_LIMIT;
    const offset = Number.parseInt(String(variables?.cursor ?? '0'), 10) || 0;
    const entries = this.newestFirst().filter(
      (entry) => entry.eventName === variables?.eventName,
    );
    const hasMore = offset + limit < entries.length;

    return {
      organizationAuditTrails: {
        hasMore,
        items: entries.slice(offset, offset + limit).map(toRow),
        nextCursor: hasMore ? String(offset + limit) : null,
      },
    };
  }

  /**
   * Answers `GET /instances/{instanceSlug}/audit-trails`, the tab of an
   * instance: the events of that instance, newest first, and only those of one
   * event name when the query names one.
   */
  getInstanceAuditTrail(
    instanceSlug: string,
    {
      eventName,
      limit = DEFAULT_LIMIT,
    }: { eventName?: string; limit?: number } = {},
  ): PageAuditTrail {
    const events = this.newestFirst().filter(
      (entry) =>
        entry.instanceSlug === instanceSlug &&
        (eventName === undefined || entry.eventName === eventName),
    );

    return parseContract(
      zPageAuditTrail,
      {
        hasMore: events.length > limit,
        items: events.slice(0, limit).map((entry) => ({
          actor: entry.actor ?? null,
          eventName: entry.eventName,
          eventType: entry.eventType,
          id: entry.id,
          ...(entry.instanceId ? { instanceId: entry.instanceId } : {}),
          instanceSlug,
          payload: entry.payload,
          timestamp: entry.timestamp,
        })),
      },
      'AuditTrailAppModel.getInstanceAuditTrail result',
    );
  }

  private newestFirst() {
    return [...this.entries].sort(
      (left, right) => Date.parse(right.timestamp) - Date.parse(left.timestamp),
    );
  }
}
