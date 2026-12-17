import { ATTIO_LOGO_ASSETS } from '@/domains/crm-sync';
import { MCP_DOCS_URL } from './mcp-server/constants';
import { STRIPE_CONNECTOR } from './stripe/constants';
import type { AiAssistantMeta, ConnectorMeta } from './types';

export { STRIPE_CONNECTOR };

/** Curated connector catalog. Attio and Stripe are wired; HubSpot is announced. */
export const ATTIO_CONNECTOR: ConnectorMeta = {
  id: 'attio',
  name: 'Attio',
  tagline: 'Pages.Integrations.Connectors.Taglines.attio',
  group: 'CRM',
  status: 'available',
  tile: 'primary',
  initial: 'A',
  logo: ATTIO_LOGO_ASSETS,
};

export const CONNECTORS: ConnectorMeta[] = [
  ATTIO_CONNECTOR,
  {
    id: 'hubspot',
    name: 'HubSpot',
    tagline: 'Pages.Integrations.Connectors.Taglines.hubspot',
    group: 'CRM',
    status: 'coming-soon',
    tile: 'warning',
    initial: 'H',
  },
  STRIPE_CONNECTOR,
];

export const MCP_SERVER_ASSISTANT: AiAssistantMeta = {
  id: 'mcp-server',
  name: 'Pages.Integrations.Connectors.Assistants.mcpServer.name',
  tagline: 'Pages.Integrations.Connectors.Assistants.mcpServer.tagline',
  tile: 'muted',
  initial: 'M',
  logo: {
    light: '/images/connectors/mcp-server/logo-black.svg',
    dark: '/images/connectors/mcp-server/logo-white.svg',
  },
};

/** The assistants of the AI assistants section, in its order. Claude and Gemini keep their colours in both themes. */
export const AI_ASSISTANTS: AiAssistantMeta[] = [
  {
    id: 'claude',
    name: 'Pages.Integrations.Connectors.Assistants.claude.name',
    tagline: 'Pages.Integrations.Connectors.Assistants.claude.tagline',
    tile: 'muted',
    initial: 'C',
    logo: {
      light: '/images/connectors/claude/logo.svg',
      dark: '/images/connectors/claude/logo.svg',
    },
  },
  {
    id: 'chatgpt',
    name: 'Pages.Integrations.Connectors.Assistants.chatgpt.name',
    tagline: 'Pages.Integrations.Connectors.Assistants.chatgpt.tagline',
    tile: 'muted',
    initial: 'C',
    logo: {
      light: '/images/connectors/chatgpt/logo-black.svg',
      dark: '/images/connectors/chatgpt/logo-white.svg',
    },
  },
  {
    id: 'gemini',
    name: 'Pages.Integrations.Connectors.Assistants.gemini.name',
    tagline: 'Pages.Integrations.Connectors.Assistants.gemini.tagline',
    tile: 'muted',
    initial: 'G',
    logo: {
      light: '/images/connectors/gemini/logo.svg',
      dark: '/images/connectors/gemini/logo.svg',
    },
  },
  MCP_SERVER_ASSISTANT,
];

/** Where each assistant's documentation says how to add the Kaiten MCP server to it. */
export const AI_ASSISTANT_DOCS_URLS = {
  claude: `${MCP_DOCS_URL}/claude`,
  chatgpt: `${MCP_DOCS_URL}/chatgpt`,
  gemini: `${MCP_DOCS_URL}/gemini`,
} as const;

/**
 * Claude's own dialog that adds a custom connector, filled with the name and the
 * URL of this deployment's MCP server. The person still confirms it in Claude.
 */
export function claudeAddConnectorUrl(mcpUrl: string): string {
  const params = new URLSearchParams({
    modal: 'add-custom-connector',
    connectorName: 'Kaiten',
    connectorUrl: mcpUrl,
  });

  return `https://claude.ai/customize/connectors?${params.toString()}`;
}
