import type { ConsoleEdition } from './types';

const nothing = () => null;

/**
 * The Community edition adds nothing: every place left for an edition stays
 * empty, and the shared screens say everything in their own words.
 */
export const edition: ConsoleEdition = {
  settings: { OrganizationCards: nothing },
  stripeConnector: {
    Connect: nothing,
    Reconnect: nothing,
    oauthWording: {},
  },
};
