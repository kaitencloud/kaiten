import { graphql } from '@/api-client/graphql';

export const GET_RELEASE_MANAGEMENT_OVERVIEW = graphql(`
  query GetReleaseManagementOverview($limit: Int, $cursor: String) {
    releases(limit: $limit, cursor: $cursor) {
      nextCursor
      hasMore
      items {
        id
        slug
        version
        description
        createdAt
        createdBy {
          id
          name
        }
        components {
          id
          previousComponentId
          name
          version
          slug
          description
          createdAt
          createdBy {
            id
            name
          }
        }
        deploymentZones {
          id
          name
          slug
          description
          type
          releaseId
          createdAt
          updatedAt
        }
        instances {
          id
          name
          slug
          description
          deploymentZoneId
          customer {
            id
            name
          }
        }
      }
    }
  }
`);

// The deployment log of one release, newest first: when, by whom and on which
// zone it was deployed. A zone's own `updatedAt` moves with every edit of it.
export const GET_RELEASE_DEPLOYMENTS = graphql(`
  query GetReleaseDeployments($id: UUID!) {
    release(id: $id) {
      deployments {
        deploymentZoneId
        createdAt
        createdBy {
          id
          name
        }
      }
    }
  }
`);
