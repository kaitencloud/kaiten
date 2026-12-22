import { ExternalLink, ShieldAlert, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import type { ProviderStanding } from '@/domains/billing';
import { edition } from '@/lib/edition';
import { SELF_HOSTING_DOCS_URL } from '../constants';
import { stripeOAuthWordingKey } from '../utils/stripe-oauth-wording';

type StripeStandingNoticeProps = {
  /** The mode of the account a lost connection reached, when the connector recorded it. */
  livemode?: boolean;
  /** Where Stripe stands; none while that is not known yet. */
  standing: ProviderStanding | undefined;
};

/**
 * A connection that is on and reaches nothing any more: Stripe refused to renew
 * Kaiten's access, or the renewed access could not be saved. Nothing is pushed or
 * read meanwhile, and nothing is lost: invoices wait. The edition that made the
 * connection may say so in its own words, and how to connect it again; a key, in
 * the card below, connects it too.
 */
function LostNotice({ livemode }: { livemode: boolean | undefined }) {
  const { t } = useTranslation();
  const { Reconnect } = edition.stripeConnector;

  return (
    <Alert data-testid="stripe-lost">
      <TriangleAlert className="text-warning-subtle-foreground" />
      <AlertTitle>
        {t('Pages.Integrations.Connectors.Stripe.Lost.title')}
      </AlertTitle>
      <AlertDescription>
        <p>{t(stripeOAuthWordingKey('lostDescription'))}</p>
        <Reconnect livemode={livemode} />
      </AlertDescription>
    </Alert>
  );
}

/**
 * Why Stripe cannot be connected here, when it cannot: a self-hosted deployment
 * with no Vault to store the key in, an organization whose plan leaves the
 * connector out, or an API that does not list Stripe at all. It says what to do
 * about it, and the page leaves the form disabled. A connector that can be
 * connected, or is, has no notice, unless its connection was lost.
 */
export function StripeStandingNotice({
  livemode,
  standing,
}: StripeStandingNoticeProps) {
  const { t } = useTranslation();

  if (standing?.state === 'lost') {
    return <LostNotice livemode={livemode} />;
  }
  if (
    !standing ||
    (standing.state !== 'unavailable' && standing.state !== 'unlisted')
  ) {
    return null;
  }
  const reason = standing.state === 'unavailable' ? standing.reason : 'UNKNOWN';

  return (
    <Alert data-reason={reason} data-testid="stripe-unavailable">
      <ShieldAlert />
      <AlertTitle>
        {t(`Pages.Integrations.Connectors.Stripe.Unavailable.${reason}.title`)}
      </AlertTitle>
      <AlertDescription>
        <p>
          {t(
            `Pages.Integrations.Connectors.Stripe.Unavailable.${reason}.description`,
          )}
        </p>
        {reason === 'VAULT_NOT_CONFIGURED' ? (
          <a
            className="inline-flex items-center gap-1 underline underline-offset-4"
            href={SELF_HOSTING_DOCS_URL}
            rel="noopener noreferrer"
            target="_blank"
          >
            {t('Pages.Integrations.Connectors.Stripe.Unavailable.vaultDocs')}
            <ExternalLink className="size-3.5" />
          </a>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}
