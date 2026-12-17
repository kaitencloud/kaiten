import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { type ProviderStanding, useBillingProvider } from '@/domains/billing';
import { ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CONNECTORS } from '../constants';
import { getStripeStatus } from '../stripe/utils/stripe-status';
import type { ConnectorMeta } from '../types';
import { ConnectorTile, StatusBadge } from './connector-tile';

type ConnectorsIndexProps = {
  isAttioConnected: boolean;
  onConnectAttio: () => void;
  onOpenAttio: () => void;
  onOpenStripe: () => void;
};

function applyStatuses(
  isAttioConnected: boolean,
  stripe: ProviderStanding | undefined,
): ConnectorMeta[] {
  return CONNECTORS.map((connector) => {
    if (connector.id === 'attio') {
      return {
        ...connector,
        status: isAttioConnected ? 'connected' : 'available',
      };
    }

    return connector.id === 'stripe'
      ? { ...connector, ...getStripeStatus(stripe) }
      : connector;
  });
}

export function ConnectorsIndex({
  isAttioConnected,
  onConnectAttio,
  onOpenAttio,
  onOpenStripe,
}: ConnectorsIndexProps) {
  const { t } = useTranslation();
  // The tile says what the API lists of Stripe, also where billing is off for it.
  const { isPending, listedStanding } = useBillingProvider('STRIPE');
  const catalog = applyStatuses(
    isAttioConnected,
    isPending ? undefined : listedStanding,
  );
  // A lost connector is still on: it stays with the connected ones.
  const isOn = (c: ConnectorMeta) =>
    c.status === 'connected' || c.status === 'lost';
  const connected = catalog.filter(isOn);
  const crm = catalog.filter((c) => c.group === 'CRM' && !isOn(c));
  const billing = catalog.filter((c) => c.group === 'Billing' && !isOn(c));

  function primaryHandler(connector: ConnectorMeta) {
    if (connector.id === 'stripe') {
      return connector.status === 'unavailable' ? undefined : onOpenStripe;
    }
    if (connector.id !== 'attio') {
      return undefined;
    }
    return connector.status === 'connected' ? onOpenAttio : onConnectAttio;
  }

  function primaryLabel(connector: ConnectorMeta) {
    switch (connector.status) {
      case 'connected':
        return t('Pages.Integrations.Connectors.Card.manage');
      case 'lost':
        return t('Pages.Integrations.Connectors.Card.reconnect');
      default:
        return t('Pages.Integrations.Connectors.Card.connect');
    }
  }

  function renderCard(connector: ConnectorMeta) {
    return (
      <ConnectorCard
        key={connector.id}
        connector={connector}
        onPrimary={primaryHandler(connector)}
        primaryLabel={primaryLabel(connector)}
      />
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <ConnectorSection
        title={t('Pages.Integrations.Connectors.Sections.connected', {
          count: connected.length,
        })}
      >
        {connected.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t('Pages.Integrations.Connectors.Sections.noConnectors')}
          </p>
        ) : (
          <ConnectorGrid>{connected.map(renderCard)}</ConnectorGrid>
        )}
      </ConnectorSection>

      <ConnectorSection title={t('Pages.Integrations.Connectors.Sections.crm')}>
        <ConnectorGrid>{crm.map(renderCard)}</ConnectorGrid>
      </ConnectorSection>

      <ConnectorSection
        title={t('Pages.Integrations.Connectors.Sections.billing')}
      >
        <ConnectorGrid>{billing.map(renderCard)}</ConnectorGrid>
      </ConnectorSection>
    </div>
  );
}

function ConnectorSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm font-medium text-muted-foreground">{title}</h2>
      {children}
    </section>
  );
}

function ConnectorGrid({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {children}
    </div>
  );
}

type ConnectorCardProps = {
  connector: ConnectorMeta;
  onPrimary?: () => void;
  primaryLabel: string;
};

function ConnectorCard({
  connector,
  onPrimary,
  primaryLabel,
}: ConnectorCardProps) {
  const { t } = useTranslation();
  const disabled = !onPrimary;
  return (
    <Card className="h-full gap-3 py-4">
      <div className="flex items-start gap-3 px-4">
        <ConnectorTile connector={connector} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-sm font-semibold leading-none">
            {connector.name}
          </span>
          <span className="line-clamp-2 min-h-8 text-xs text-muted-foreground">
            {t(connector.note ?? connector.tagline)}
          </span>
        </div>
        <StatusBadge status={connector.status} />
      </div>
      <CardContent className="mt-auto px-4">
        <Button
          variant={connector.status === 'connected' ? 'outline' : 'default'}
          size="sm"
          className="w-full"
          disabled={disabled}
          onClick={onPrimary}
        >
          {primaryLabel}
          {!disabled && <ArrowRight />}
        </Button>
      </CardContent>
    </Card>
  );
}
