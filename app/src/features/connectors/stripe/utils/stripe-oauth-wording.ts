import { edition, type StripeOAuthWording } from '@/lib/edition';

/**
 * What the page says of a connection made through OAuth, in words that name no
 * edition: an edition that offers such a connection says it in its own
 * (`edition.stripeConnector.oauthWording`).
 */
const SHARED_OAUTH_WORDING = {
  settingsDescription:
    'Pages.Integrations.Connectors.Stripe.Settings.descriptionOAuth',
  keyPlaceholder:
    'Pages.Integrations.Connectors.Stripe.Settings.oauthPlaceholder',
  keyReplaced: 'Pages.Integrations.Connectors.Stripe.Toast.oauthReplaced',
  disconnectDescription:
    'Pages.Integrations.Connectors.Stripe.Disconnect.descriptionOAuth',
  lostDescription: 'Pages.Integrations.Connectors.Stripe.Lost.description',
} as const satisfies Required<StripeOAuthWording>;

/** The key of one text about an OAuth connection: the edition's, or the shared one. */
export function stripeOAuthWordingKey(text: keyof StripeOAuthWording): string {
  return (
    edition.stripeConnector.oauthWording[text] ?? SHARED_OAUTH_WORDING[text]
  );
}
