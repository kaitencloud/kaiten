import type { ConsoleEdition } from '@/lib/edition';
import { StripeAppConnect, StripeAppReconnect } from './features/stripe-app';

/**
 * The Cloud edition: what it adds in the places the shared screens leave for an
 * edition (`src/lib/edition`). `@edition` resolves here when the console is built
 * as the Cloud edition.
 */
export const edition = {
  stripeConnector: {
    Connect: StripeAppConnect,
    Reconnect: StripeAppReconnect,
  },
} satisfies ConsoleEdition;
