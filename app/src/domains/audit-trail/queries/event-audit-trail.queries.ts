import { graphql } from '@/api-client/graphql';

// The organization's trail for one event name, a page at a time. `eventName`
// is matched exactly and the API takes one: `organizationAuditTrails` has no
// list of names, so a reader of several events sends one request per name.
// `limit` is at most 1000 (200 when absent) and `cursor` is the `nextCursor` of
// the page before, which is null once `hasMore` is false.
export const GET_EVENT_AUDIT_TRAIL = graphql(`
  query GetEventAuditTrail($eventName: String!, $limit: Int, $cursor: String) {
    organizationAuditTrails(
      eventName: $eventName
      limit: $limit
      cursor: $cursor
    ) {
      items {
        id
        eventName
        eventType
        instanceId
        instanceSlug
        instanceName
        customerName
        payload
        timestamp
        actor {
          id
          name
          kind
        }
      }
      nextCursor
      hasMore
    }
  }
`);
