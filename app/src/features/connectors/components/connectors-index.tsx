import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { type ProviderStanding, useBillingProvider } from '@/domains/billing';
import { ArrowRight } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { AI_ASSISTANTS, CONNECTORS } from '../constants';
import { getStripeStatus } from '../stripe/utils/stripe-status';
import type { AiAssistantMeta, ConnectorMeta, ConnectorStatus } from '../types';
import { AiAssistantAction } from './ai-assistant-action';
import { ConnectorTile, StatusBadge } from './connector-tile';

type ConnectorsIndexProps = {
  isAttioConnected: boolean;
  onConnectAttio: () => void;
  onOpenAttio: () => void;
  onOpenMcpServer: () => void;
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
  onOpenMcpServer,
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
    const onPrimary = primaryHandler(connector);
    return (
      <ConnectorCard
        key={connector.id}
        id={connector.id}
        connector={connector}
        description={t(connector.note ?? connector.tagline)}
        name={connector.name}
        status={connector.status}
      >
        <Button
          variant={connector.status === 'connected' ? 'outline' : 'default'}
          size="sm"
          className="w-full"
          disabled={!onPrimary}
          onClick={onPrimary}
        >
          {primaryLabel(connector)}
          {onPrimary && <ArrowRight />}
        </Button>
      </ConnectorCard>
    );
  }

  function renderAssistant(assistant: AiAssistantMeta) {
    const name = t(assistant.nameKey);
    return (
      <ConnectorCard
        key={assistant.id}
        id={assistant.id}
        connector={assistant}
        description={t(assistant.tagline)}
        name={name}
      >
        <AiAssistantAction
          assistant={assistant}
          name={name}
          onOpenMcpServer={onOpenMcpServer}
        />
      </ConnectorCard>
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

      <ConnectorSection
        title={t('Pages.Integrations.Connectors.Sections.aiAssistants')}
      >
        <ConnectorGrid>{AI_ASSISTANTS.map(renderAssistant)}</ConnectorGrid>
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
  // Named by its heading, the section is a region a reader can jump to.
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 className="text-sm font-medium text-muted-foreground" id={headingId}>
        {title}
      </h2>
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
  /** The stable id of the entry: what a guided tour finds its tile by. */
  id: string;
  /** What the tile draws: the logo, or the initial on its tone. */
  connector: Pick<ConnectorMeta, 'initial' | 'logo' | 'tile'>;
  name: string;
  description: string;
  /** Left out for an entry Kaiten keeps no state of, which shows no badge. */
  status?: ConnectorStatus;
  /** The action of the card, at its foot. */
  children: ReactNode;
};

function ConnectorCard({
  id,
  connector,
  name,
  description,
  status,
  children,
}: ConnectorCardProps) {
  return (
    <Card className="h-full gap-3 py-4" data-tour={`connector-${id}`}>
      <div className="flex items-start gap-3 px-4">
        <ConnectorTile connector={connector} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-sm font-semibold leading-none">
            {name}
          </span>
          <span className="line-clamp-2 min-h-8 text-xs text-muted-foreground">
            {description}
          </span>
        </div>
        {status ? <StatusBadge status={status} /> : null}
      </div>
      <CardContent className="mt-auto px-4">{children}</CardContent>
    </Card>
  );
}
