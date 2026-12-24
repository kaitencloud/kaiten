import type { ComponentType } from 'react';

/**
 * An edition's own words for a connection to Stripe made through OAuth, in the
 * places of the shared Stripe page that speak of one. Each value is a key of the
 * edition's locales (`@edition-locales`); a place it leaves out keeps the shared
 * wording, which names no edition.
 */
export type StripeOAuthWording = Partial<
  Record<
    | 'settingsDescription'
    | 'keyPlaceholder'
    | 'keyReplaced'
    | 'disconnectDescription'
    | 'lostDescription',
    string
  >
>;

/**
 * What an edition of the console adds to the screens both editions share, in
 * the places those screens leave for it. A shared screen renders the place
 * whatever the edition: the Community edition fills each with nothing, the
 * Cloud edition (`app/ee`) with its own.
 *
 * A place is a component, or text: the key of a text of the edition's own,
 * which replaces the shared screen's where the edition gives one, the screen
 * otherwise saying it in its own, edition-neutral words.
 *
 * Props are plain values: a component of an edition reads what else it needs
 * where any screen would, so that the shared code never depends on it.
 */
export type ConsoleEdition = {
  /** The Settings page (`features/settings`). */
  settings: {
    /**
     * At the end of the organization's own settings: more cards. It renders
     * nothing where it has nothing to offer.
     */
    OrganizationCards: ComponentType;
  };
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
    /**
     * The edition's own words for a connection made through OAuth: its
     * description, the key's placeholder, the toast once a key replaces it,
     * the disconnect dialog and the notice once it is lost.
     */
    oauthWording: StripeOAuthWording;
  };
};
