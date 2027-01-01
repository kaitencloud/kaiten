import type { ConsoleEdition } from '@/lib/edition';
import { DemoActivationCard } from './features/demo-activation';
import { StripeAppConnect, StripeAppReconnect } from './features/stripe-app';

/**
 * The Cloud edition: what it adds in the places the shared screens leave for an
 * edition (`src/lib/edition`). `@edition` resolves here when the console is built
 * as the Cloud edition.
 */
export const edition = {
  settings: { OrganizationCards: DemoActivationCard },
  stripeConnector: {
    Connect: StripeAppConnect,
    Reconnect: StripeAppReconnect,
    // A connection made through OAuth is the Stripe App's: the page says so.
    oauthWording: {
      settingsDescription: 'Cloud.StripeApp.Connection.settingsDescription',
      keyPlaceholder: 'Cloud.StripeApp.Connection.keyPlaceholder',
      keyReplaced: 'Cloud.StripeApp.Connection.keyReplaced',
      disconnectDescription: 'Cloud.StripeApp.Connection.disconnectDescription',
      lostDescription: 'Cloud.StripeApp.Connection.lostDescription',
    },
  },
} satisfies ConsoleEdition;
