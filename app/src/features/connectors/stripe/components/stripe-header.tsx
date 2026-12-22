import { ExternalLink, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { ProviderStanding } from '@/domains/billing';
import { Page, PageActionsMenu, type PageMenuAction } from '@/functionals/page';
import { cn } from '@/lib/utils';
import { ConnectorTile, StatusBadge } from '../../components/connector-tile';
import { STRIPE_CONNECTOR, stripeDashboardUrl } from '../constants';
import { getStripeStatus } from '../utils/stripe-status';
import { StripeDisconnectDialog } from './stripe-disconnect-dialog';

type StripeHeaderProps = {
  /** The account an OAuth connection reaches, which the link to the dashboard opens. */
  accountId?: string;
  /** Whether the session may disconnect it, once it is connected. */
  mayDisconnect?: boolean;
  /** Where Stripe stands; none while that is not known yet. */
  standing: ProviderStanding | undefined;
  /** Connected through OAuth rather than with a key. */
  throughOAuth?: boolean;
};

/** Which account the connection reaches, in words, beside the badge that says it is connected. */
function ModeBadge({ livemode }: { livemode: boolean | undefined }) {
  const { t } = useTranslation();

  if (livemode === undefined) {
    return null;
  }

  return (
    <Badge
      className={cn(
        'font-normal',
        livemode &&
          'border-warning-subtle-foreground/30 bg-warning-subtle text-warning-subtle-foreground',
      )}
      data-mode={livemode ? 'live' : 'test'}
      variant="outline"
    >
      {t(
        livemode
          ? 'Pages.Integrations.Connectors.Stripe.Mode.live'
          : 'Pages.Integrations.Connectors.Stripe.Mode.test',
      )}
    </Badge>
  );
}

/**
 * The title of the Stripe page: the tile, whether it is connected and to which
 * account, what Kaiten and Stripe each do, and the actions of the session (a
 * link to the dashboard of that account, and the button that disconnects). A lost
 * connection is still on: it can be disconnected, and reaches no account to open.
 */
export function StripeHeader({
  accountId,
  mayDisconnect,
  standing,
  throughOAuth = false,
}: StripeHeaderProps) {
  const { t } = useTranslation();
  const connected = standing?.state === 'connected';
  const on = connected || standing?.state === 'lost';
  const livemode =
    standing?.state === 'connected' ? standing.livemode : undefined;
  const dashboardUrl = stripeDashboardUrl(livemode, accountId);
  const [disconnecting, setDisconnecting] = useState(false);
  // On a phone the actions sit in the top bar's menu instead of a line of
  // buttons of their own under the title.
  const menuActions: PageMenuAction[] = [
    ...(connected
      ? [
          {
            id: 'open-in-stripe',
            label: t('Pages.Integrations.Connectors.Stripe.openInStripe'),
            icon: ExternalLink,
            onSelect: () => {
              window.open(dashboardUrl, '_blank', 'noopener,noreferrer');
            },
          },
        ]
      : []),
    ...(on && mayDisconnect
      ? [
          {
            id: 'disconnect',
            label: t('Pages.Integrations.Connectors.Stripe.disconnect'),
            icon: Trash2,
            destructive: true,
            onSelect: () => setDisconnecting(true),
          },
        ]
      : []),
  ];

  return (
    <Page.Header>
      <Page.Leading>
        <Page.Icon>
          <ConnectorTile connector={STRIPE_CONNECTOR} />
        </Page.Icon>
        <Page.Heading>
          <Page.TitleRow>
            <Page.Title>{STRIPE_CONNECTOR.name}</Page.Title>
            {standing ? (
              <StatusBadge status={getStripeStatus(standing).status} />
            ) : null}
            {connected ? <ModeBadge livemode={livemode} /> : null}
            <PageActionsMenu actions={menuActions} />
          </Page.TitleRow>
          <Page.Subtitle>
            {t('Pages.Integrations.Connectors.Stripe.subtitle')}
          </Page.Subtitle>
        </Page.Heading>
      </Page.Leading>
      {connected || (on && mayDisconnect) ? (
        <Page.Actions className="max-md:hidden">
          <div className="flex items-center gap-2">
            {connected ? (
              <Button
                nativeButton={false}
                render={
                  <a
                    href={dashboardUrl}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    <ExternalLink />
                    {t('Pages.Integrations.Connectors.Stripe.openInStripe')}
                  </a>
                }
                role="link"
                size="sm"
                variant="outline"
              />
            ) : null}
            {mayDisconnect ? (
              <StripeDisconnectDialog throughOAuth={throughOAuth} />
            ) : null}
          </div>
        </Page.Actions>
      ) : null}
      {on && mayDisconnect ? (
        <StripeDisconnectDialog
          open={disconnecting}
          onOpenChange={setDisconnecting}
          throughOAuth={throughOAuth}
        />
      ) : null}
    </Page.Header>
  );
}
