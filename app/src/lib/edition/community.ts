import type { ConsoleEdition } from './types';

const nothing = () => null;

/** The Community edition adds nothing: every place left for an edition stays empty. */
export const edition: ConsoleEdition = {
  stripeConnector: {
    Connect: nothing,
    Reconnect: nothing,
  },
};
