import type { ComponentType } from 'react';

/**
 * What an edition of the console adds to the screens both editions share, in
 * the places those screens leave for it. A shared screen renders the place
 * whatever the edition: the Community edition fills each with nothing, the
 * Cloud edition (`app/ee`) with its own components.
 *
 * Props are plain values: a component of an edition reads what else it needs
 * where any screen would, so that the shared code never depends on it.
 */
export type ConsoleEdition = {
  /** The page of the Stripe connector (`features/connectors/stripe`). */
  stripeConnector: {
    /**
     * Above the connection by key: another way to connect Stripe. It reads
     * where Stripe stands, and renders nothing where it has nothing to offer.
     */
    Connect: ComponentType;
    /**
     * In the notice of a lost connection: how to connect it again, to an
     * account in the mode the lost connection reached, when that is known.
     */
    Reconnect: ComponentType<{ livemode: boolean | undefined }>;
  };
};
