export type ConnectorId = 'attio' | 'hubspot' | 'stripe';

export type ConnectorStatus =
  | 'connected'
  /** Still on, and reaching nothing: its connection must be made again. */
  | 'lost'
  | 'available'
  /** Shipped, and not usable here: the organization cannot connect it. */
  | 'unavailable'
  /** Announced, not shipped yet: drawn in the catalog and never opened. */
  | 'coming-soon';

export type ConnectorTileTone =
  | 'primary'
  | 'accent'
  | 'muted'
  | 'success'
  | 'warning';

export type ConnectorLogo = {
  light: string;
  dark: string;
};

export type ConnectorMeta = {
  id: ConnectorId;
  name: string;
  /** What the connector does, in a few words, under its name: a translation key. */
  tagline: string;
  group: 'CRM' | 'Billing';
  status: ConnectorStatus;
  tile: ConnectorTileTone;
  initial: string;
  logo?: ConnectorLogo;
  /** Why an `unavailable` or a `lost` connector is, written under its tagline: a translation key. */
  note?: string;
};

export type AiAssistantId = 'claude' | 'chatgpt' | 'gemini' | 'mcp-server';

/**
 * An AI assistant that works on the organization through the Kaiten MCP server.
 * Kaiten holds no credential and no state for it: its tile is a link, and never
 * has a status.
 */
export type AiAssistantMeta = Pick<
  ConnectorMeta,
  'initial' | 'logo' | 'tile'
> & {
  id: AiAssistantId;
  /**
   * The name, as a translation key ("MCP server" is translated), where a
   * connector's `name` is the text itself.
   */
  nameKey: string;
  /** What the assistant is for, in a few words, under its name: a translation key. */
  tagline: string;
};
