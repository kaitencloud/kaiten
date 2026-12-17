import type { TFunction } from 'i18next';
import { STRIPE_CONNECTOR_ROUTE_ID } from '@/domains/billing';
import {
  ATTIO_CONNECTOR,
  MCP_SERVER_ASSISTANT,
  STRIPE_CONNECTOR,
} from './constants';

/**
 * The breadcrumb title of `/integrations/connectors/$connectorId`. The vendors'
 * names are written as they are; the MCP server's is translated. Any other id is
 * Attio's page, since the route sends every other one back to the catalog.
 */
export function connectorPageTitle(connectorId: string, t: TFunction): string {
  if (connectorId === STRIPE_CONNECTOR_ROUTE_ID) {
    return STRIPE_CONNECTOR.name;
  }

  return connectorId === MCP_SERVER_ASSISTANT.id
    ? t(MCP_SERVER_ASSISTANT.nameKey)
    : ATTIO_CONNECTOR.name;
}
